"use client";

import { useCallback, useRef, useState } from "react";
import { checkTransactionHash, pollTransactionHash, submitViaRelay } from "../lib/api-client";
import { classifyWalletError, describeRelayErrorCode, type MessageLanguage } from "../lib/passkey/errors";
import { getKit } from "../lib/passkey/kit";
import {
  createIdempotencyKey,
  isEnvelopeExpired,
  serializeSignedTransaction,
  signWithConnectedPasskey,
} from "../lib/passkey/transactions";
import {
  initialTxState,
  transitionTx,
  type TxError,
  type TxEvent,
  type TxState,
} from "../lib/passkey/tx-machine";
import { buildRowtopActionTx, type RowtopAction } from "../lib/rowtop/client";
import {
  describeActionFailure,
  fromWalletError,
  RowtopActionError,
  toTxErrorText,
  type LoanErrorInfo,
} from "../lib/rowtop/errors";
import type { ActiveWallet } from "./useWallet";

const BUSY_STAGES = ["simulating", "awaiting_signature", "submitting"] as const;
const LOCKED_STAGES = [
  "simulating",
  "awaiting_signature",
  "submitting",
  "submitted",
  "uncertain",
] as const;

function toTxError(info: LoanErrorInfo): TxError {
  return {
    kind: info.source,
    code: info.code,
    title: info.title,
    message: toTxErrorText(info),
    retryable: info.retryable,
  };
}

export interface ConfirmedActionInfo {
  hash?: string;
  ledger?: number;
}

export interface UseLoanActionOptions {
  active: ActiveWallet | null;
  language: MessageLanguage;
  onConfirmed?: (action: RowtopAction | null, info?: ConfirmedActionInfo) => void;
  /**
   * Runs before the transaction enters simulation. Return false to abort
   * without opening a transaction panel (for example to refresh an expired
   * repayment quote and require fresh approval).
   */
  onPreSimulation?: (action: RowtopAction) => Promise<boolean> | boolean;
  /**
   * Runs when simulation fails before signing. Return true when the failure
   * was handled (the tx panel resets to idle instead of showing an error).
   */
  onSimulationFailure?: (
    info: LoanErrorInfo,
    action: RowtopAction,
  ) => Promise<boolean> | boolean;
}

export interface UseLoanActionResult {
  tx: TxState;
  checking: boolean;
  checkingNotified: boolean;
  notice: string | null;
  proposedLoanId: bigint | null;
  isBusy: boolean;
  isLocked: boolean;
  run: (action: RowtopAction) => Promise<void>;
  retryExpired: () => Promise<void>;
  checkStatus: () => Promise<void>;
  reset: (force?: boolean) => void;
  clearNotice: () => void;
}

function walletChangedError(language: MessageLanguage): LoanErrorInfo {
  return {
    code: "WALLET_CHANGED",
    title: language === "id" ? "Dompet aktif berubah" : "Active wallet changed",
    message:
      language === "id"
        ? "Dompet aktif berganti saat transaksi sedang disiapkan sehingga tanda tangan dibatalkan."
        : "The active wallet changed while the transaction was being prepared, so signing was cancelled.",
    nextStep:
      language === "id"
        ? "Pastikan dompet yang benar aktif, muat ulang detail, lalu ulangi tindakan."
        : "Make sure the correct wallet is active, reload the detail, then repeat the action.",
    retryable: true,
    source: "validation",
  };
}

export function useLoanAction({
  active,
  language,
  onConfirmed,
  onPreSimulation,
  onSimulationFailure,
}: UseLoanActionOptions): UseLoanActionResult {
  const [tx, setTx] = useState<TxState>(() => initialTxState());
  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkingNotified, setCheckingNotified] = useState(false);
  const [proposedLoanId, setProposedLoanId] = useState<bigint | null>(null);

  const txRef = useRef<TxState>(tx);
  const activeRef = useRef(active);
  activeRef.current = active;
  const languageRef = useRef(language);
  languageRef.current = language;
  const onConfirmedRef = useRef(onConfirmed);
  onConfirmedRef.current = onConfirmed;
  const onPreSimulationRef = useRef(onPreSimulation);
  onPreSimulationRef.current = onPreSimulation;
  const onSimulationFailureRef = useRef(onSimulationFailure);
  onSimulationFailureRef.current = onSimulationFailure;
  const busyRef = useRef(false);
  const lastActionRef = useRef<RowtopAction | null>(null);
  const lastConfirmedActionRef = useRef<RowtopAction | null>(null);

  const dispatch = useCallback((event: TxEvent): TxState => {
    const next = transitionTx(txRef.current, event);
    txRef.current = next;
    setTx(next);
    return next;
  }, []);

  const run = useCallback(
    async (action: RowtopAction) => {
      if (busyRef.current) return;
      const lang = languageRef.current;
      const currentStage = txRef.current.stage;
      const isRetryFromExpired = currentStage === "expired";
      if (currentStage !== "idle" && !isRetryFromExpired) return;

      const wallet = activeRef.current;
      if (!wallet) {
        const info: LoanErrorInfo = {
          code: "WALLET_NOT_CONNECTED",
          title: lang === "id" ? "Dompet belum tersambung" : "Wallet is not connected",
          message:
            lang === "id"
              ? "Tindakan pinjaman memerlukan dompet passkey yang aktif."
              : "Loan actions require an active passkey wallet.",
          nextStep:
            lang === "id"
              ? "Buka halaman Dompet untuk membuat atau menyambungkan dompet lalu kembali ke halaman ini."
              : "Open the Wallet page to create or connect a wallet, then return to this page.",
          retryable: true,
          source: "wallet",
        };
        dispatch({ type: "START_SIMULATION", at: Date.now() });
        dispatch({ type: "SIMULATION_FAILED", error: toTxError(info), at: Date.now() });
        return;
      }

      busyRef.current = true;
      setNotice(null);
      setCheckingNotified(false);

      try {
        if (onPreSimulationRef.current) {
          const proceed = await onPreSimulationRef.current(action);
          if (!proceed) return;
        }
        lastActionRef.current = action;
        dispatch({ type: "START_SIMULATION", at: Date.now() });
        const built = await buildRowtopActionTx(action, lang);
        if (built.proposedLoanId !== undefined) {
          setProposedLoanId(built.proposedLoanId);
        }
        if (activeRef.current?.contractId !== wallet.contractId) {
          throw new RowtopActionError(walletChangedError(languageRef.current));
        }
        dispatch({ type: "SIMULATION_OK", at: Date.now() });

        const kit = await getKit();
        let signed;
        try {
          signed = await signWithConnectedPasskey(kit, built.tx);
        } catch (signError) {
          const info = fromWalletError(
            classifyWalletError(signError, languageRef.current),
            languageRef.current,
          );
          if (info.code === "WEBAUTHN_CANCELLED" || info.code === "WEBAUTHN_TIMEOUT") {
            dispatch({
              type: "SIGN_REJECTED",
              error: toTxError(info),
              at: Date.now(),
            });
            return;
          }
          throw new RowtopActionError(info);
        }

        if (
          activeRef.current?.contractId !== wallet.contractId ||
          kit.contractId !== wallet.contractId
        ) {
          throw new RowtopActionError(walletChangedError(languageRef.current));
        }

        if (isEnvelopeExpired(signed)) {
          const info: LoanErrorInfo = {
            code: "ENVELOPE_EXPIRED",
            title: languageRef.current === "id" ? "Envelope kedaluwarsa" : "Envelope expired",
            message:
              languageRef.current === "id"
                ? "Batas waktu transaksi sudah lewat sebelum dikirim."
                : "The transaction time bound passed before submission.",
            nextStep:
              languageRef.current === "id"
                ? "Simulasikan ulang dan tanda tangani transaksi baru."
                : "Re-simulate and sign a fresh transaction.",
            retryable: true,
            source: "validation",
          };
          dispatch({ type: "EXPIRED", error: toTxError(info), at: Date.now() });
          return;
        }

        const xdr = serializeSignedTransaction(signed);
        dispatch({ type: "SIGNED", at: Date.now() });

        const res = await submitViaRelay(
          {
            action: "rowtop-action",
            xdr,
            idempotencyKey: createIdempotencyKey(),
          },
          languageRef.current,
        );

        if (!res.ok) {
          const info = describeActionFailure(
            res.error.code,
            languageRef.current,
            res.error.message,
          );
          if (res.error.code === "ENVELOPE_EXPIRED") {
            dispatch({ type: "EXPIRED", error: toTxError(info), at: Date.now() });
            return;
          }
          if (res.outcome === "uncertain") {
            dispatch({
              type: "UNCERTAIN",
              ...(res.hash ? { hash: res.hash } : {}),
              error: toTxError(info),
              at: Date.now(),
            });
            return;
          }
          dispatch({
            type: "FAILED",
            ...(res.hash ? { hash: res.hash } : {}),
            error: toTxError(info),
            at: Date.now(),
          });
          return;
        }

        if (res.outcome === "confirmed") {
          dispatch({
            type: "CONFIRMED",
            hash: res.hash,
            ...(res.ledger !== undefined ? { ledger: res.ledger } : {}),
            at: Date.now(),
          });
          lastConfirmedActionRef.current = action;
          onConfirmedRef.current?.(action, {
            hash: res.hash,
            ...(res.ledger !== undefined ? { ledger: res.ledger } : {}),
          });
          return;
        }

        dispatch({ type: "SUBMITTED", hash: res.hash, at: Date.now() });
        const polled = await pollTransactionHash(res.hash, {
          attempts: 12,
          intervalMs: 1500,
        });

        if (polled.result.status === "confirmed") {
          dispatch({
            type: "CONFIRMED",
            hash: res.hash,
            ...(polled.result.ledger !== undefined ? { ledger: polled.result.ledger } : {}),
            at: Date.now(),
          });
          lastConfirmedActionRef.current = action;
          onConfirmedRef.current?.(action, {
            hash: res.hash,
            ...(polled.result.ledger !== undefined ? { ledger: polled.result.ledger } : {}),
          });
          return;
        }
        if (polled.result.status === "failed") {
          const info = describeRelayErrorCode("TX_FAILED", languageRef.current);
          dispatch({
            type: "FAILED",
            hash: res.hash,
            error: toTxError(fromWalletError(info, languageRef.current)),
            at: Date.now(),
          });
          return;
        }
        const timeoutInfo = fromWalletError(
          describeRelayErrorCode(
            polled.result.status === "pending" ? "CONFIRMATION_TIMEOUT" : "RPC_UNAVAILABLE",
            languageRef.current,
          ),
          languageRef.current,
        );
        dispatch({
          type: "UNCERTAIN",
          hash: res.hash,
          error: toTxError(timeoutInfo),
          at: Date.now(),
        });
      } catch (error) {
        const info =
          error instanceof RowtopActionError
            ? error.info
            : fromWalletError(
                classifyWalletError(error, languageRef.current),
                languageRef.current,
              );
        const currentStage = txRef.current.stage;
        if (currentStage === "simulating") {
          let handled = false;
          if (onSimulationFailureRef.current) {
            try {
              handled = await onSimulationFailureRef.current(info, action);
            } catch {
              handled = false;
            }
          }
          if (handled) {
            lastActionRef.current = null;
            if (txRef.current.stage === "simulating") {
              dispatch({ type: "RESET", at: Date.now() });
            }
          } else {
            dispatch({
              type: "SIMULATION_FAILED",
              error: toTxError(info),
              at: Date.now(),
            });
          }
        } else if (currentStage === "awaiting_signature") {
          dispatch({
            type: "SIGN_FAILED",
            error: toTxError(info),
            at: Date.now(),
          });
        } else if (currentStage === "submitting" || currentStage === "submitted") {
          dispatch({
            type: "UNCERTAIN",
            error: toTxError(info),
            at: Date.now(),
          });
        }
      } finally {
        busyRef.current = false;
      }
    },
    [dispatch],
  );

  const retryExpired = useCallback(async () => {
    const action = lastActionRef.current;
    if (!action || txRef.current.stage !== "expired") return;
    await run(action);
  }, [run]);

  const checkStatus = useCallback(async () => {
    const hash = txRef.current.hash;
    const stage = txRef.current.stage;
    if (!hash || busyRef.current) return;
    if (stage !== "submitted" && stage !== "uncertain") return;
    busyRef.current = true;
    setChecking(true);
    const lang = languageRef.current;
    try {
      const checked = await checkTransactionHash(hash);
      if (checked.status === "confirmed") {
        dispatch({
          type: "CONFIRMED",
          ...(checked.ledger !== undefined ? { ledger: checked.ledger } : {}),
          at: Date.now(),
        });
        setNotice(lang === "id" ? "Transaksi terkonfirmasi di RPC." : "Transaction confirmed on RPC.");
        onConfirmedRef.current?.(lastActionRef.current, {
          hash: checked.hash,
          ...(checked.ledger !== undefined ? { ledger: checked.ledger } : {}),
        });
      } else if (checked.status === "failed") {
        const info = fromWalletError(describeRelayErrorCode("TX_FAILED", lang), lang);
        dispatch({ type: "FAILED", error: toTxError(info), at: Date.now() });
        setNotice(lang === "id" ? "Transaksi gagal di RPC." : "Transaction failed on RPC.");
      } else if (checked.status === "pending") {
        setCheckingNotified(true);
        setNotice(
          lang === "id"
            ? "RPC masih melaporkan transaksi belum masuk ledger. Status belum pasti; jangan kirim ulang."
            : "RPC still reports the transaction has not entered a ledger. The outcome is not final; do not resubmit.",
        );
      } else {
        setCheckingNotified(true);
        setNotice(
          lang === "id"
            ? "RPC belum dapat dihubungi. Status belum pasti; coba cek lagi nanti sebelum mengirim ulang."
            : "RPC could not be reached. The outcome is uncertain; check again later before resubmitting.",
        );
      }
    } catch {
      setCheckingNotified(true);
      setNotice(
        lang === "id"
          ? "RPC belum dapat dihubungi. Status belum pasti; coba cek lagi nanti sebelum mengirim ulang."
          : "RPC could not be reached. The outcome is uncertain; check again later before resubmitting.",
      );
    } finally {
      busyRef.current = false;
      setChecking(false);
    }
  }, [dispatch]);

  const reset = useCallback(
    (force = false) => {
      if (busyRef.current) return;
      const stage = txRef.current.stage;
      if (stage === "idle") return;
      const locked = (LOCKED_STAGES as readonly string[]).includes(stage);
      if (locked && !(force && stage === "uncertain")) return;
      dispatch({ type: "RESET", at: Date.now() });
      lastActionRef.current = null;
      lastConfirmedActionRef.current = null;
      setProposedLoanId(null);
      setNotice(null);
      setCheckingNotified(false);
    },
    [dispatch],
  );

  const clearNotice = useCallback(() => setNotice(null), []);

  return {
    tx,
    checking,
    checkingNotified,
    notice,
    proposedLoanId,
    isBusy: (BUSY_STAGES as readonly string[]).includes(tx.stage),
    isLocked: (LOCKED_STAGES as readonly string[]).includes(tx.stage),
    run,
    retryExpired,
    checkStatus,
    reset,
    clearNotice,
  };
}
