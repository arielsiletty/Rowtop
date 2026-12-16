"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Loan } from "../lib/rowtop/abi";
import { RowtopActionError, type LoanErrorInfo } from "../lib/rowtop/errors";
import {
  serverLoanIndexReader,
  type LoanIndexSnapshot,
  type LoanIndexStatus,
} from "../lib/rowtop/index";
import type { MessageLanguage } from "../lib/passkey/errors";

export type LoanListStatus = "idle" | "loading" | "loaded" | "error";

export interface UseLoanListResult {
  status: LoanListStatus;
  lending: Loan[];
  borrowing: Loan[];
  warnings: string[];
  error: LoanErrorInfo | null;
  indexStatus: LoanIndexStatus | null;
  syncedAt: string | null;
  source: string | null;
  coverageStartLedger: number | null;
  refresh: () => void;
}

function genericListError(language: MessageLanguage): LoanErrorInfo {
  return {
    code: "INDEX_UNAVAILABLE",
    title: language === "id" ? "Daftar pinjaman gagal dimuat" : "Loan list failed to load",
    message:
      language === "id"
        ? "Indeks riwayat server dan pembacaan kontrak tidak dapat dijangkau saat ini."
        : "The server history index and contract reads could not be reached right now.",
    nextStep:
      language === "id"
        ? "Coba muat ulang daftar, atau buka detail langsung memakai ID pinjaman dari tautan."
        : "Refresh the list, or open a loan detail directly using the loan ID from its link.",
    retryable: true,
    source: "network",
  };
}

export function useLoanList(
  address: string | undefined,
  language: MessageLanguage,
): UseLoanListResult {
  const [status, setStatus] = useState<LoanListStatus>("idle");
  const [lending, setLending] = useState<Loan[]>([]);
  const [borrowing, setBorrowing] = useState<Loan[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [error, setError] = useState<LoanErrorInfo | null>(null);
  const [indexStatus, setIndexStatus] = useState<LoanIndexStatus | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [coverageStartLedger, setCoverageStartLedger] = useState<number | null>(null);
  const [nonce, setNonce] = useState(0);
  const requestIdRef = useRef(0);
  const forceRefreshRef = useRef(false);

  const refresh = useCallback(() => {
    forceRefreshRef.current = true;
    setNonce((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!address) {
      setStatus("idle");
      setLending([]);
      setBorrowing([]);
      setWarnings([]);
      setError(null);
      setIndexStatus(null);
      setSyncedAt(null);
      setSource(null);
      setCoverageStartLedger(null);
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const force = forceRefreshRef.current;
    forceRefreshRef.current = false;
    let cancelled = false;
    setStatus("loading");
    setError(null);
    serverLoanIndexReader
      .listLoans(address, language, { refresh: force })
      .then((snapshot: LoanIndexSnapshot) => {
        if (cancelled || requestIdRef.current !== requestId) return;
        setLending(snapshot.entries.filter((loan) => loan.lender === address));
        setBorrowing(snapshot.entries.filter((loan) => loan.borrower === address));
        setWarnings(snapshot.warnings);
        setIndexStatus(snapshot.status);
        setSyncedAt(snapshot.syncedAt);
        setSource(snapshot.source);
        setCoverageStartLedger(snapshot.coverageStartLedger);
        setStatus("loaded");
      })
      .catch((err) => {
        if (cancelled || requestIdRef.current !== requestId) return;
        setLending([]);
        setBorrowing([]);
        setWarnings([]);
        setError(err instanceof RowtopActionError ? err.info : genericListError(language));
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [address, language, nonce]);

  return {
    status,
    lending,
    borrowing,
    warnings,
    error,
    indexStatus,
    syncedAt,
    source,
    coverageStartLedger,
    refresh,
  };
}
