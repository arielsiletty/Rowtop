"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CreateWalletResult } from "passkey-kit";
import {
  checkTransactionHash,
  pollTransactionHash,
  submitViaRelay,
} from "../lib/api-client";
import { getPublicConfig } from "../lib/config";
import {
  classifyWalletError,
  describeRelayErrorCode,
  makeWalletError,
  type MessageLanguage,
  type WalletErrorInfo,
} from "../lib/passkey/errors";
import {
  confirmWalletCreationWithKit,
  connectWalletWithKit,
  createWalletWithKit,
  disconnectKit,
  getPasskeyEnvironment,
  listStoredWallets,
  readConnectedWallet,
  type PasskeyEnvironment,
} from "../lib/passkey/kit";
import { createIdempotencyKey, fetchUsdcBalance } from "../lib/passkey/transactions";
import {
  loadSession,
  saveSession,
  type StoredSession,
  type StoredWalletSummary,
} from "../lib/passkey/storage";

export type WalletStatus =
  | "checking"
  | "unsupported"
  | "disconnected"
  | "connecting"
  | "creating"
  | "connected";

export type WalletActionPhase =
  | "idle"
  | "restoring"
  | "connecting"
  | "registering"
  | "deploying"
  | "confirming"
  | "activating";

export interface ActiveWallet {
  keyId: string;
  contractId: string;
  nickname?: string;
}

export type DeployStage =
  | "registering"
  | "deploying"
  | "confirming"
  | "activating"
  | "confirmed"
  | "failed"
  | "uncertain"
  | "expired";

export interface DeployState {
  stage: DeployStage;
  hash?: string;
  contractId?: string;
  error?: WalletErrorInfo;
}

interface PendingDeploy {
  created: CreateWalletResult;
  hash?: string;
}

export interface UseWalletResult {
  env: PasskeyEnvironment | null;
  configError: string | null;
  status: WalletStatus;
  actionPhase: WalletActionPhase;
  active: ActiveWallet | null;
  stored: StoredWalletSummary[];
  session: StoredSession | null;
  error: WalletErrorInfo | null;
  notice: string | null;
  deploy: DeployState | null;
  balance: bigint | null;
  balanceStatus: "idle" | "loading" | "loaded" | "error";
  refreshBalance: () => void;
  create: () => Promise<void>;
  connect: (keyId?: string) => Promise<void>;
  restoreSession: () => Promise<void>;
  disconnect: () => Promise<void>;
  checkDeployStatus: () => Promise<void>;
  clearError: () => void;
}

export function useWallet(language: MessageLanguage): UseWalletResult {
  const [env, setEnv] = useState<PasskeyEnvironment | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [status, setStatus] = useState<WalletStatus>("checking");
  const [actionPhase, setActionPhase] = useState<WalletActionPhase>("idle");
  const [active, setActive] = useState<ActiveWallet | null>(null);
  const [stored, setStored] = useState<StoredWalletSummary[]>([]);
  const [session, setSession] = useState<StoredSession | null>(null);
  const [error, setError] = useState<WalletErrorInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deploy, setDeploy] = useState<DeployState | null>(null);
  const [balance, setBalance] = useState<bigint | null>(null);
  const [balanceStatus, setBalanceStatus] = useState<
    "idle" | "loading" | "loaded" | "error"
  >("idle");
  const [balanceNonce, setBalanceNonce] = useState(0);

  const busyRef = useRef(false);
  const pendingDeployRef = useRef<PendingDeploy | null>(null);
  const languageRef = useRef(language);
  languageRef.current = language;
  const activeRef = useRef<ActiveWallet | null>(active);
  activeRef.current = active;

  const refreshStored = useCallback(async () => {
    const list = await listStoredWallets();
    setStored(list);
    return list;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        getPublicConfig();
      } catch (err) {
        if (!cancelled) {
          setConfigError(err instanceof Error ? err.message : "Invalid configuration");
          setStatus("unsupported");
        }
        return;
      }
      const environment = await getPasskeyEnvironment();
      if (cancelled) return;
      setEnv(environment);
      const storedSession = loadSession();
      // The PasskeyKit singleton keeps the connected wallet across client-side
      // route changes. Adopt it on mount so navigating between pages does not
      // require reconnecting the same active wallet.
      const connected = await readConnectedWallet();
      if (cancelled) return;
      if (environment.supported && connected) {
        const adopted = storedSession?.keyId === connected.keyId ? storedSession : connected;
        setActive(adopted);
        saveSession(adopted);
        setSession(adopted);
      } else {
        setSession(storedSession);
      }
      const list = await listStoredWallets();
      if (cancelled) return;
      setStored(list);
      setStatus(
        environment.supported
          ? environment.supported && connected
            ? "connected"
            : "disconnected"
          : "unsupported",
      );
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!active) {
      setBalance(null);
      setBalanceStatus("idle");
      return;
    }
    let cancelled = false;
    setBalanceStatus("loading");
    fetchUsdcBalance(active.contractId)
      .then((value) => {
        if (cancelled) return;
        setBalance(value);
        setBalanceStatus("loaded");
      })
      .catch(() => {
        if (cancelled) return;
        setBalanceStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [active, balanceNonce]);

  const refreshBalance = useCallback(() => {
    setBalanceNonce((value) => value + 1);
  }, []);

  const settleAfterCreateFailure = useCallback(async () => {
    const snapshot = await readConnectedWallet();
    if (snapshot) {
      setActive(snapshot);
      saveSession(snapshot);
      setSession(snapshot);
      setStatus("connected");
    } else {
      setActive(null);
      saveSession(null);
      setSession(null);
      setStatus("disconnected");
    }
  }, []);

  const finalizeDeploy = useCallback(
    async (created: CreateWalletResult, hash: string, ledger?: number) => {
      const lang = languageRef.current;
      const normalized = hash.toLowerCase();
      setDeploy({
        stage: "confirming",
        hash: normalized,
        contractId: created.contractId,
      });
      try {
        await confirmWalletCreationWithKit(created, normalized);
      } catch (err) {
        const info = classifyWalletError(err, lang);
        pendingDeployRef.current = { created, hash: normalized };
        setDeploy({
          stage: info.kind === "network" || info.kind === "pending" ? "uncertain" : "failed",
          hash: normalized,
          contractId: created.contractId,
          error: info,
        });
        setError(info);
        return;
      }

      await refreshStored();
      setDeploy({
        stage: "activating",
        hash: normalized,
        contractId: created.contractId,
      });
      setActionPhase("activating");
      try {
        const connected = await connectWalletWithKit(created.keyIdBase64);
        const list = await refreshStored();
        const match = list.find((item) => item.keyId === connected.keyId);
        setActive({
          keyId: connected.keyId,
          contractId: connected.contractId,
          ...(match?.nickname ? { nickname: match.nickname } : {}),
        });
        saveSession({ keyId: connected.keyId, contractId: connected.contractId });
        setSession({ keyId: connected.keyId, contractId: connected.contractId });
        setStatus("connected");
        setDeploy({
          stage: "confirmed",
          hash: normalized,
          contractId: created.contractId,
        });
        pendingDeployRef.current = null;
        setNotice(languageRef.current === "id" ? "Dompet passkey aktif." : "Passkey wallet is active.");
      } catch (err) {
        const info = classifyWalletError(err, lang);
        pendingDeployRef.current = null;
        setDeploy({
          stage: "confirmed",
          hash: normalized,
          contractId: created.contractId,
          error: info,
        });
        await settleAfterCreateFailure();
      } finally {
        void ledger;
      }
    },
    [refreshStored, settleAfterCreateFailure],
  );

  const create = useCallback(async () => {
    if (busyRef.current) return;
    const lang = languageRef.current;
    if (!env?.supported) {
      setError(
        env?.reason === "origin_mismatch"
          ? makeWalletError("origin_mismatch", "ORIGIN_MISMATCH", lang)
          : makeWalletError("unsupported", "WEBAUTHN_NOT_SUPPORTED", lang),
      );
      return;
    }
    busyRef.current = true;
    setError(null);
    setNotice(null);
    setStatus("creating");
    setActionPhase("registering");
    setDeploy({ stage: "registering" });
    pendingDeployRef.current = null;

    try {
      const created = await createWalletWithKit();
      pendingDeployRef.current = { created };
      setActionPhase("deploying");
      setDeploy({ stage: "deploying", contractId: created.contractId });

      const res = await submitViaRelay(
        {
          action: "wallet-deploy",
          xdr: created.signedTx,
          idempotencyKey: createIdempotencyKey(),
        },
        lang,
      );

      if (!res.ok) {
        if (res.error.code === "ENVELOPE_EXPIRED") {
          setDeploy({ stage: "expired", error: res.error });
        } else if (res.outcome === "uncertain") {
          pendingDeployRef.current = { created, ...(res.hash ? { hash: res.hash } : {}) };
          setDeploy({
            stage: "uncertain",
            ...(res.hash ? { hash: res.hash } : {}),
            contractId: created.contractId,
            error: res.error,
          });
        } else {
          setDeploy({
            stage: "failed",
            ...(res.hash ? { hash: res.hash } : {}),
            contractId: created.contractId,
            error: res.error,
          });
        }
        setError(res.error);
        await settleAfterCreateFailure();
        return;
      }

      if (res.outcome === "confirmed") {
        await finalizeDeploy(created, res.hash, res.ledger);
        return;
      }

      // Relayer accepted but RPC has not confirmed yet: poll without resubmitting.
      setActionPhase("confirming");
      setDeploy({ stage: "confirming", hash: res.hash, contractId: created.contractId });
      const polled = await pollTransactionHash(res.hash, { attempts: 12, intervalMs: 1500 });
      if (polled.result.status === "confirmed") {
        await finalizeDeploy(created, res.hash, polled.result.ledger);
        return;
      }
      if (polled.result.status === "failed") {
        const info = describeRelayErrorCode("TX_FAILED", lang);
        setDeploy({
          stage: "failed",
          hash: res.hash,
          contractId: created.contractId,
          error: info,
        });
        setError(info);
        await settleAfterCreateFailure();
        return;
      }
      const info = describeRelayErrorCode(
        polled.result.status === "pending" ? "CONFIRMATION_TIMEOUT" : "RPC_UNAVAILABLE",
        lang,
      );
      pendingDeployRef.current = { created, hash: res.hash };
      setDeploy({
        stage: "uncertain",
        hash: res.hash,
        contractId: created.contractId,
        error: info,
      });
      setError(info);
      await settleAfterCreateFailure();
    } catch (err) {
      const info = classifyWalletError(err, lang);
      setError(info);
      setDeploy((current) =>
        current && ["confirmed", "uncertain", "expired"].includes(current.stage)
          ? { ...current, error: info }
          : { stage: "failed", error: info },
      );
      await settleAfterCreateFailure();
    } finally {
      busyRef.current = false;
      setActionPhase("idle");
    }
  }, [env, finalizeDeploy, settleAfterCreateFailure]);

  const connect = useCallback(
    async (keyId?: string) => {
      if (busyRef.current) return;
      const lang = languageRef.current;
      if (!env?.supported) {
        setError(
          env?.reason === "origin_mismatch"
            ? makeWalletError("origin_mismatch", "ORIGIN_MISMATCH", lang)
            : makeWalletError("unsupported", "WEBAUTHN_NOT_SUPPORTED", lang),
        );
        return;
      }
      busyRef.current = true;
      setError(null);
      setNotice(null);
      setDeploy(null);
      setActionPhase(keyId ? "restoring" : "connecting");
      setStatus("connecting");
      try {
        const connected = await connectWalletWithKit(keyId);
        const list = await refreshStored();
        const match = list.find((item) => item.keyId === connected.keyId);
        setActive({
          keyId: connected.keyId,
          contractId: connected.contractId,
          ...(match?.nickname ? { nickname: match.nickname } : {}),
        });
        saveSession({ keyId: connected.keyId, contractId: connected.contractId });
        setSession({ keyId: connected.keyId, contractId: connected.contractId });
        setStatus("connected");
        setNotice(
          languageRef.current === "id"
            ? "Dompet tersambung dan siap menandatangani."
            : "Wallet connected and ready to sign.",
        );
      } catch (err) {
        const snapshot = await readConnectedWallet();
        if (snapshot) {
          setActive(snapshot);
          saveSession(snapshot);
          setSession(snapshot);
          setStatus("connected");
        } else {
          setActive(null);
          saveSession(null);
          setSession(null);
          setStatus("disconnected");
        }
        setError(classifyWalletError(err, lang));
      } finally {
        busyRef.current = false;
        setActionPhase("idle");
      }
    },
    [env, refreshStored],
  );

  const restoreSession = useCallback(async () => {
    if (!session?.keyId) return;
    await connect(session.keyId);
  }, [connect, session]);

  const disconnect = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await disconnectKit();
    } finally {
      busyRef.current = false;
    }
    setActive(null);
    saveSession(null);
    setSession(null);
    setError(null);
    setNotice(null);
    setDeploy(null);
    pendingDeployRef.current = null;
    setStatus("disconnected");
  }, []);

  const checkDeployStatus = useCallback(async () => {
    const pending = pendingDeployRef.current;
    if (!pending?.hash || busyRef.current) return;
    const lang = languageRef.current;
    busyRef.current = true;
    setActionPhase("confirming");
    setError(null);
    try {
      const checked = await checkTransactionHash(pending.hash);
      if (checked.status === "confirmed") {
        await finalizeDeploy(pending.created, pending.hash, checked.ledger);
      } else if (checked.status === "failed") {
        const info = describeRelayErrorCode("TX_FAILED", lang);
        setDeploy({
          stage: "failed",
          hash: pending.hash,
          contractId: pending.created.contractId,
          error: info,
        });
        setError(info);
      } else {
        const info = describeRelayErrorCode(
          checked.status === "pending" ? "CONFIRMATION_TIMEOUT" : "RPC_UNAVAILABLE",
          lang,
        );
        setDeploy({
          stage: "uncertain",
          hash: pending.hash,
          contractId: pending.created.contractId,
          error: info,
        });
        setError(info);
      }
    } catch (err) {
      const info = classifyWalletError(err, lang);
      setDeploy({
        stage: "uncertain",
        hash: pending.hash,
        contractId: pending.created.contractId,
        error: info,
      });
      setError(info);
    } finally {
      busyRef.current = false;
      setActionPhase("idle");
    }
  }, [finalizeDeploy]);

  const clearError = useCallback(() => setError(null), []);

  return {
    env,
    configError,
    status,
    actionPhase,
    active,
    stored,
    session,
    error,
    notice,
    deploy,
    balance,
    balanceStatus,
    refreshBalance,
    create,
    connect,
    restoreSession,
    disconnect,
    checkDeployStatus,
    clearError,
  };
}
