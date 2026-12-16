"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MessageLanguage } from "../lib/passkey/errors";
import {
  fetchLoanIndex,
  LoanIndexClientError,
  type LoanIndexCheckpoint,
  type LoanIndexSyncInfo,
} from "../lib/rowtop/index";
import type { StoredLoanEvent } from "../lib/rowtop/events";

export type LoanTimelineStatus = "idle" | "loading" | "loaded" | "error";

export interface LoanTimelineError {
  code: string;
  title: string;
  message: string;
  nextStep: string;
}

export interface UseLoanTimelineResult {
  status: LoanTimelineStatus;
  events: StoredLoanEvent[];
  checkpoint: LoanIndexCheckpoint | null;
  sync: LoanIndexSyncInfo | null;
  error: LoanTimelineError | null;
  reload: (refresh?: boolean) => void;
}

function timelineError(error: unknown, language: MessageLanguage): LoanTimelineError {
  const code = error instanceof LoanIndexClientError ? error.code : "INDEX_UNAVAILABLE";
  return {
    code,
    title: language === "id" ? "Riwayat pinjaman gagal dimuat" : "Loan history failed to load",
    message:
      language === "id"
        ? `Indeks riwayat server tidak dapat membaca data saat ini (${code}).`
        : `The server history index could not read the data right now (${code}).`,
    nextStep:
      language === "id"
        ? "Detail dan saldo pinjaman tetap dibaca langsung dari kontrak. Coba muat ulang riwayat beberapa saat lagi."
        : "Loan detail and balances are still read directly from the contract. Try reloading the history shortly.",
  };
}

/**
 * Read a loan's event timeline from the persistent server index. The detail
 * view's balances/status never depend on this hook; the timeline is an
 * auxiliary history copy and can report gaps or lag honestly.
 */
export function useLoanTimeline(
  loanId: bigint | null,
  language: MessageLanguage,
): UseLoanTimelineResult {
  const [status, setStatus] = useState<LoanTimelineStatus>(loanId ? "loading" : "idle");
  const [events, setEvents] = useState<StoredLoanEvent[]>([]);
  const [checkpoint, setCheckpoint] = useState<LoanIndexCheckpoint | null>(null);
  const [sync, setSync] = useState<LoanIndexSyncInfo | null>(null);
  const [error, setError] = useState<LoanTimelineError | null>(null);
  const [nonce, setNonce] = useState(0);
  const forceRef = useRef(false);
  const requestIdRef = useRef(0);
  const languageRef = useRef(language);
  languageRef.current = language;

  const reload = useCallback((refresh = true) => {
    forceRef.current = refresh;
    setNonce((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!loanId) {
      setStatus("idle");
      setEvents([]);
      setCheckpoint(null);
      setSync(null);
      setError(null);
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const force = forceRef.current;
    forceRef.current = false;
    let cancelled = false;
    setStatus("loading");
    setError(null);
    fetchLoanIndex({
      loanId: loanId.toString(),
      ...(force ? { refresh: true } : {}),
    })
      .then((data) => {
        if (cancelled || requestIdRef.current !== requestId) return;
        setEvents(data.events);
        setCheckpoint(data.checkpoint);
        setSync(data.sync);
        setStatus("loaded");
      })
      .catch((err) => {
        if (cancelled || requestIdRef.current !== requestId) return;
        setError(timelineError(err, languageRef.current));
        setEvents([]);
        setCheckpoint(null);
        setSync(null);
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [loanId, language, nonce]);

  return { status, events, checkpoint, sync, error, reload };
}
