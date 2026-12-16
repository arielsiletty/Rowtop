"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MessageLanguage } from "../lib/passkey/errors";
import type { Loan } from "../lib/rowtop/abi";
import { fetchGoldPrice, fetchLoan, type GoldPriceState } from "../lib/rowtop/client";
import { RowtopActionError, type LoanErrorInfo } from "../lib/rowtop/errors";
import { parseLoanId } from "../lib/rowtop/grams";
import { rememberLoanId } from "../lib/rowtop/index";

export type LoanDetailStatus = "invalid" | "loading" | "loaded" | "error";

export interface LoanDetailResult {
  loanId: bigint | null;
  status: LoanDetailStatus;
  loan: Loan | null;
  error: LoanErrorInfo | null;
  price: GoldPriceState | null;
  priceLoading: boolean;
  reload: () => void;
  refreshPrice: () => void;
}

function invalidIdError(language: MessageLanguage): LoanErrorInfo {
  return {
    code: "INVALID_LOAN_ID",
    title: language === "id" ? "ID pinjaman tidak valid" : "Invalid loan ID",
    message:
      language === "id"
        ? "ID pinjaman pada tautan bukan bilangan bulat positif."
        : "The loan ID in the link is not a positive whole number.",
    nextStep:
      language === "id"
        ? "Kembali ke beranda lalu buka detail memakai ID pinjaman yang benar."
        : "Return to the home page and open the detail with a valid loan ID.",
    retryable: false,
    source: "validation",
  };
}

/**
 * Read a loan directly from the contract by ID. The detail view never depends
 * on the loan list index, so stale or unavailable index data cannot block it.
 */
export function useLoanDetail(
  rawLoanId: string,
  language: MessageLanguage,
): LoanDetailResult {
  const loanId = useMemo(() => parseLoanId(rawLoanId), [rawLoanId]);
  const [status, setStatus] = useState<LoanDetailStatus>(
    loanId ? "loading" : "invalid",
  );
  const [loan, setLoan] = useState<Loan | null>(null);
  const [error, setError] = useState<LoanErrorInfo | null>(null);
  const [price, setPrice] = useState<GoldPriceState | null>(null);
  const [priceLoading, setPriceLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const [priceNonce, setPriceNonce] = useState(0);
  const requestIdRef = useRef(0);
  const priceRequestIdRef = useRef(0);
  const loadedIdRef = useRef<bigint | null>(null);
  const languageRef = useRef(language);
  languageRef.current = language;

  const reload = useCallback(() => setNonce((value) => value + 1), []);
  const refreshPrice = useCallback(() => setPriceNonce((value) => value + 1), []);

  useEffect(() => {
    if (!loanId) {
      setStatus("invalid");
      setLoan(null);
      setError(invalidIdError(language));
      loadedIdRef.current = null;
      return;
    }
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    let cancelled = false;
    setStatus("loading");
    setError(null);
    if (loadedIdRef.current !== loanId) {
      // Never show a previous loan's data under a new ID while it loads.
      setLoan(null);
      loadedIdRef.current = loanId;
    }
    fetchLoan(loanId, language)
      .then((result) => {
        if (cancelled || requestIdRef.current !== requestId) return;
        setLoan(result);
        setStatus("loaded");
        rememberLoanId(result.loanId);
      })
      .catch((err) => {
        if (cancelled || requestIdRef.current !== requestId) return;
        setLoan(null);
        setError(
          err instanceof RowtopActionError
            ? err.info
            : {
                code: "RPC_UNAVAILABLE",
                title:
                  language === "id"
                    ? "Detail pinjaman gagal dimuat"
                    : "Loan detail failed to load",
                message:
                  language === "id"
                    ? "Permintaan ke RPC testnet gagal atau waktu habis."
                    : "The request to testnet RPC failed or timed out.",
                nextStep:
                  language === "id"
                    ? "Periksa koneksi lalu muat ulang detail."
                    : "Check your connection and reload the detail.",
                retryable: true,
                source: "network",
              },
        );
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [loanId, language, nonce]);

  useEffect(() => {
    const requestId = priceRequestIdRef.current + 1;
    priceRequestIdRef.current = requestId;
    let cancelled = false;
    setPriceLoading(true);
    fetchGoldPrice()
      .then((state) => {
        if (cancelled || priceRequestIdRef.current !== requestId) return;
        setPrice(state);
        setPriceLoading(false);
      })
      .catch(() => {
        if (cancelled || priceRequestIdRef.current !== requestId) return;
        setPrice({ status: "unavailable" });
        setPriceLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [priceNonce, language]);

  return {
    loanId,
    status,
    loan,
    error,
    price,
    priceLoading,
    reload,
    refreshPrice,
  };
}
