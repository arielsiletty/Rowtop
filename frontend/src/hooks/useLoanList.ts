"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Loan } from "../lib/rowtop/abi";
import { RowtopActionError, type LoanErrorInfo } from "../lib/rowtop/errors";
import { localLoanIndexReader } from "../lib/rowtop/index";
import type { MessageLanguage } from "../lib/passkey/errors";

export type LoanListStatus = "idle" | "loading" | "loaded" | "error";

export interface UseLoanListResult {
  status: LoanListStatus;
  lending: Loan[];
  borrowing: Loan[];
  warnings: string[];
  error: LoanErrorInfo | null;
  refresh: () => void;
}

function genericListError(language: MessageLanguage): LoanErrorInfo {
  return {
    code: "INDEX_UNAVAILABLE",
    title: language === "id" ? "Daftar pinjaman gagal dimuat" : "Loan list failed to load",
    message:
      language === "id"
        ? "Daftar pinjaman dari browser ini tidak dapat dibaca saat ini."
        : "The loan list from this browser could not be read right now.",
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
  const [nonce, setNonce] = useState(0);
  const requestIdRef = useRef(0);

  const refresh = useCallback(() => setNonce((value) => value + 1), []);

  useEffect(() => {
    if (!address) {
      setStatus("idle");
      setLending([]);
      setBorrowing([]);
      setWarnings([]);
      setError(null);
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    let cancelled = false;
    setStatus("loading");
    setError(null);
    localLoanIndexReader
      .listLoans(address, language)
      .then((snapshot) => {
        if (cancelled || requestIdRef.current !== requestId) return;
        setLending(snapshot.entries.filter((loan) => loan.lender === address));
        setBorrowing(snapshot.entries.filter((loan) => loan.borrower === address));
        setWarnings(snapshot.warnings);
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

  return { status, lending, borrowing, warnings, error, refresh };
}
