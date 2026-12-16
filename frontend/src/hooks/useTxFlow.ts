"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  checkTransactionHash,
  pollTransactionHash,
  submitViaRelay,
} from "../lib/api-client";
import {
  classifyWalletError,
  describeRelayErrorCode,
  makeWalletError,
  type MessageLanguage,
  type WalletErrorInfo,
} from "../lib/passkey/errors";
import { getKit } from "../lib/passkey/kit";
import {
  createIdempotencyKey,
  isEnvelopeExpired,
  serializeSignedTransaction,
  signWithConnectedPasskey,
  buildUsdcTransfer,
} from "../lib/passkey/transactions";
import {
  appendHistory,
  loadHistory,
  updateHistoryEntry,
  type StoredHistoryEntry,
} from "../lib/passkey/storage";
import {
  initialTxState,
  transitionTx,
  type TxError,
  type TxEvent,
  type TxState,
  type TxStage,
} from "../lib/passkey/tx-machine";
import type { ActiveWallet } from "./useWallet";

export interface TransferInput {
  recipient: string;
  amountStroops: bigint;
}

export interface UseTxFlowOptions {
  active: ActiveWallet | null;
  language: MessageLanguage;
  onConfirmed?: () => void;
}

export interface UseTxFlowResult {
  tx: TxState;
  history: StoredHistoryEntry[];
  notice: string | null;
  formError: WalletErrorInfo | null;
  checking: boolean;
  checkedUncertain: boolean;
  isBusy: boolean;
  isLocked: boolean;
  startTransfer: (input: TransferInput) => Promise<void>;
  retryExpired: () => Promise<void>;
  checkStatus: () => Promise<void>;
  reset: (force?: boolean) => void;
  clearNotice: () => void;
  clearFormError: () => void;
}

const BUSY_STAGES: readonly TxStage[] = ["simulating", "awaiting_signature", "submitting"];
const LOCKED_STAGES: readonly TxStage[] = [
  "simulating",
  "awaiting_signature",
  "submitting",
  "submitted",
  "uncertain",
];

function toTxError(info: WalletErrorInfo): TxError {
  return {
    kind: info.kind,
    code: info.code,
    title: info.title,
    message: info.message,
    retryable: info.retryable,
  };
}

function historyStatusForStage(
  stage: TxStage,
): StoredHistoryEntry["status"] | null {
  switch (stage) {
    case "simulating":
    case "awaiting_signature":
    case "submitting":
      return "pending";
    case "submitted":
      return "submitted";
    case "confirmed":
      return "confirmed";
    case "failed":
      return "failed";
    case "rejected":
      return "rejected";
    case "uncertain":
      return "uncertain";
    case "expired":
      return "expired";
    default:
      return null;
  }
}

export function useTxFlow({
  active,
  language,
  onConfirmed,
}: UseTxFlowOptions): UseTxFlowResult {
  const [tx, setTx] = useState<TxState>(() => initialTxState());
  const [history, setHistory] = useState<StoredHistoryEntry[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<WalletErrorInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkedUncertain, setCheckedUncertain] = useState(false);

  const txRef = useRef<TxState>(tx);
  const activeRef = useRef(active);
  activeRef.current = active;
  const languageRef = useRef(language);
  languageRef.current = language;
  const onConfirmedRef = useRef(onConfirmed);
  onConfirmedRef.current = onConfirmed;
  const busyRef = useRef(false);
  const entryIdRef = useRef<string | null>(null);
  const lastInputRef = useRef<TransferInput | null>(null);

  // Read local history after mount so the server-rendered markup matches the
  // first client render (localStorage is unavailable during SSR).
  useEffect(() => {
    setHistory(loadHistory());
  }, []);

  const dispatch = useCallback((event: TxEvent): TxState => {
    const next = transitionTx(txRef.current, event);
    txRef.current = next;
    setTx(next);
    return next;
  }, []);

  const updateHistoryForState = useCallback((state: TxState, entryId: string) => {
    const status = historyStatusForStage(state.stage);
    if (!status) return;
    const entries = updateHistoryEntry(entryId, {
      status,
      ...(state.hash ? { hash: state.hash } : {}),
    });
    setHistory(entries);
  }, []);

  const startTransfer = useCallback(
    async (input: TransferInput) => {
      if (busyRef.current) return;
      const lang = languageRef.current;
      const currentStage = txRef.current.stage;
      const isRetryFromExpired = currentStage === "expired";
      if (currentStage !== "idle" && !isRetryFromExpired) return;

      const wallet = activeRef.current;
      if (!wallet) {
        setFormError(makeWalletError("not_connected", "WALLET_NOT_CONNECTED", lang));
        return;
      }

      busyRef.current = true;
      setFormError(null);
      setNotice(null);
      setCheckedUncertain(false);
      lastInputRef.current = input;

      if (!isRetryFromExpired) {
        const entryId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        const entries = appendHistory({
          id: entryId,
          kind: "usdc-transfer",
          status: "pending",
          amountUsdc: (() => {
            try {
              const value = input.amountStroops;
              return `${value / 10_000_000n}.${(value % 10_000_000n).toString().padStart(7, "0")}`;
            } catch {
              return undefined;
            }
          })(),
          recipient: input.recipient,
          createdAt: Date.now(),
          updatedAt: Date.now(),
          label: "Transfer USDC testnet",
        });
        setHistory(entries);
        entryIdRef.current = entryId;
      } else if (entryIdRef.current) {
        const entries = updateHistoryEntry(entryIdRef.current, { status: "pending" });
        setHistory(entries);
      }

      const entryId = entryIdRef.current ?? `${Date.now().toString(36)}`;
      let started = false;
      try {
        const simState = dispatch({
          type: "START_SIMULATION",
          at: Date.now(),
        });
        started = true;
        updateHistoryForState(simState, entryId);

        const assembled = await buildUsdcTransfer(
          wallet.contractId,
          input.recipient,
          input.amountStroops,
        );
        if (activeRef.current?.contractId !== wallet.contractId) {
          throw new Error("Wallet changed during simulation");
        }

        dispatch({ type: "SIMULATION_OK", at: Date.now() });

        const kit = await getKit();
        let signed;
        try {
          signed = await signWithConnectedPasskey(kit, assembled);
        } catch (signError) {
          const info = classifyWalletError(signError, languageRef.current);
          if (info.kind === "cancelled" || info.kind === "prompt_timeout") {
            const rejectedState = dispatch({
              type: "SIGN_REJECTED",
              error: toTxError(info),
              at: Date.now(),
            });
            updateHistoryForState(rejectedState, entryId);
            return;
          }
          throw signError;
        }

        if (
          activeRef.current?.contractId !== wallet.contractId ||
          kit.contractId !== wallet.contractId
        ) {
          throw new Error("Wallet changed before signing");
        }

        const expiredError: TxError = {
          kind: "validation",
          code: "ENVELOPE_EXPIRED",
          title:
            languageRef.current === "id" ? "Envelope kedaluwarsa" : "Envelope expired",
          message:
            languageRef.current === "id"
              ? "Batas waktu transaksi sudah lewat sebelum dikirim. Simulasikan ulang dan tanda tangani transaksi baru."
              : "The transaction time bound passed before submission. Re-simulate and sign a fresh transaction.",
          retryable: true,
        };

        if (isEnvelopeExpired(signed)) {
          const expiredState = dispatch({
            type: "EXPIRED",
            error: expiredError,
            at: Date.now(),
          });
          updateHistoryForState(expiredState, entryId);
          return;
        }

        const xdr = serializeSignedTransaction(signed);
        dispatch({ type: "SIGNED", at: Date.now() });

        const res = await submitViaRelay(
          {
            action: "usdc-transfer",
            xdr,
            idempotencyKey: createIdempotencyKey(),
          },
          languageRef.current,
        );

        if (!res.ok) {
          if (res.error.code === "ENVELOPE_EXPIRED") {
            const expiredState = dispatch({
              type: "EXPIRED",
              error: toTxError(res.error),
              at: Date.now(),
            });
            updateHistoryForState(expiredState, entryId);
            return;
          }
          if (res.outcome === "uncertain") {
            const state = dispatch({
              type: "UNCERTAIN",
              ...(res.hash ? { hash: res.hash } : {}),
              error: toTxError(res.error),
              at: Date.now(),
            });
            updateHistoryForState(state, entryId);
            return;
          }
          const failedState = dispatch({
            type: "FAILED",
            ...(res.hash ? { hash: res.hash } : {}),
            error: toTxError(res.error),
            at: Date.now(),
          });
          updateHistoryForState(failedState, entryId);
          return;
        }

        if (res.outcome === "confirmed") {
          const state = dispatch({
            type: "CONFIRMED",
            hash: res.hash,
            ...(res.ledger !== undefined ? { ledger: res.ledger } : {}),
            at: Date.now(),
          });
          updateHistoryForState(state, entryId);
          onConfirmedRef.current?.();
          return;
        }

        const submittedState = dispatch({
          type: "SUBMITTED",
          hash: res.hash,
          at: Date.now(),
        });
        updateHistoryForState(submittedState, entryId);

        const polled = await pollTransactionHash(res.hash, {
          attempts: 12,
          intervalMs: 1500,
        });

        if (polled.result.status === "confirmed") {
          const state = dispatch({
            type: "CONFIRMED",
            hash: res.hash,
            ...(polled.result.ledger !== undefined
              ? { ledger: polled.result.ledger }
              : {}),
            at: Date.now(),
          });
          updateHistoryForState(state, entryId);
          onConfirmedRef.current?.();
          return;
        }
        if (polled.result.status === "failed") {
          const info = describeRelayErrorCode("TX_FAILED", languageRef.current);
          const state = dispatch({
            type: "FAILED",
            hash: res.hash,
            error: toTxError(info),
            at: Date.now(),
          });
          updateHistoryForState(state, entryId);
          return;
        }

        const timeoutInfo = describeRelayErrorCode(
          polled.result.status === "pending" ? "CONFIRMATION_TIMEOUT" : "RPC_UNAVAILABLE",
          languageRef.current,
        );
        const uncertainState = dispatch({
          type: "UNCERTAIN",
          hash: res.hash,
          error: toTxError(timeoutInfo),
          at: Date.now(),
        });
        updateHistoryForState(uncertainState, entryId);
      } catch (err) {
        const info = classifyWalletError(err, languageRef.current);
        const currentStage = txRef.current.stage;
        if (!started || currentStage === "idle") {
          setFormError(info);
          return;
        }
        if (currentStage === "simulating") {
          const failedState = dispatch({
            type: "SIMULATION_FAILED",
            error: toTxError(info),
            at: Date.now(),
          });
          updateHistoryForState(failedState, entryId);
        } else if (currentStage === "awaiting_signature") {
          const failedState = dispatch({
            type: "SIGN_FAILED",
            error: toTxError(info),
            at: Date.now(),
          });
          updateHistoryForState(failedState, entryId);
        } else if (currentStage === "submitting" || currentStage === "submitted") {
          const uncertainState = dispatch({
            type: "UNCERTAIN",
            error: toTxError(info),
            at: Date.now(),
          });
          updateHistoryForState(uncertainState, entryId);
        } else if (currentStage === "uncertain") {
          // Outcome already uncertain; keep the state and do not resubmit.
        }
      } finally {
        busyRef.current = false;
      }
    },
    [dispatch, updateHistoryForState],
  );

  const retryExpired = useCallback(async () => {
    const input = lastInputRef.current;
    if (!input || txRef.current.stage !== "expired") return;
    await startTransfer(input);
  }, [startTransfer]);

  const checkStatus = useCallback(async () => {
    const hash = txRef.current.hash;
    const currentStage = txRef.current.stage;
    if (!hash || busyRef.current) return;
    if (currentStage !== "submitted" && currentStage !== "uncertain") return;
    busyRef.current = true;
    setChecking(true);
    const lang = languageRef.current;
    try {
      const checked = await checkTransactionHash(hash);
      if (checked.status === "confirmed") {
        const state = dispatch({
          type: "CONFIRMED",
          ...(checked.ledger !== undefined ? { ledger: checked.ledger } : {}),
          at: Date.now(),
        });
        if (entryIdRef.current) updateHistoryForState(state, entryIdRef.current);
        setNotice(lang === "id" ? "Transaksi terkonfirmasi di RPC." : "Transaction confirmed on RPC.");
        onConfirmedRef.current?.();
      } else if (checked.status === "failed") {
        const info = describeRelayErrorCode("TX_FAILED", lang);
        const state = dispatch({
          type: "FAILED",
          error: toTxError(info),
          at: Date.now(),
        });
        if (entryIdRef.current) updateHistoryForState(state, entryIdRef.current);
        setNotice(lang === "id" ? "Transaksi gagal di RPC." : "Transaction failed on RPC.");
      } else if (checked.status === "pending") {
        setCheckedUncertain(true);
        setNotice(
          lang === "id"
            ? "RPC masih melaporkan transaksi belum masuk ledger. Status belum pasti; jangan kirim ulang."
            : "RPC still reports the transaction has not entered a ledger. The outcome is not final; do not resubmit.",
        );
      } else {
        setCheckedUncertain(true);
        setNotice(
          lang === "id"
            ? "RPC belum dapat dihubungi. Status belum pasti; coba cek lagi nanti sebelum mengirim ulang."
            : "RPC could not be reached. The outcome is uncertain; check again later before resubmitting.",
        );
      }
    } catch {
      setCheckedUncertain(true);
      setNotice(
        lang === "id"
          ? "RPC belum dapat dihubungi. Status belum pasti; coba cek lagi nanti sebelum mengirim ulang."
          : "RPC could not be reached. The outcome is uncertain; check again later before resubmitting.",
      );
    } finally {
      busyRef.current = false;
      setChecking(false);
    }
  }, [dispatch, updateHistoryForState]);

  const reset = useCallback((force = false) => {
    if (busyRef.current) return;
    const stage = txRef.current.stage;
    if (stage === "idle") return;
    if (LOCKED_STAGES.includes(stage) && !(force && stage === "uncertain")) return;
    dispatch({ type: "RESET", at: Date.now() });
    entryIdRef.current = null;
    lastInputRef.current = null;
    setNotice(null);
    setFormError(null);
    setCheckedUncertain(false);
  }, [dispatch]);

  const clearNotice = useCallback(() => setNotice(null), []);
  const clearFormError = useCallback(() => setFormError(null), []);

  return {
    tx,
    history,
    notice,
    formError,
    checking,
    checkedUncertain,
    isBusy: BUSY_STAGES.includes(tx.stage),
    isLocked: LOCKED_STAGES.includes(tx.stage),
    startTransfer,
    retryExpired,
    checkStatus,
    reset,
    clearNotice,
    clearFormError,
  };
}
