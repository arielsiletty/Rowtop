"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "./LanguageProvider";
import LoanHistoryCard from "./LoanHistoryCard";
import LoanTxPanel from "./LoanTxPanel";
import RepayProofCard, { type RepayProofSnapshot } from "./RepayProofCard";
import { useLoanAction, type ConfirmedActionInfo } from "../hooks/useLoanAction";
import { useLoanDetail } from "../hooks/useLoanDetail";
import { useLoanTimeline } from "../hooks/useLoanTimeline";
import { useWallet } from "../hooks/useWallet";
import { DEFAULT_TESTNET_CONFIG, getPublicConfig } from "../lib/config";
import { formatUsdcUnits, parseUsdcToStroops } from "../lib/format";
import { LOAN_COPY, loanStatusClass, loanStatusLabel } from "../lib/loan-copy";
import { fetchRepayPreview, type RowtopAction } from "../lib/rowtop/client";
import {
  describePriceStatus,
  RowtopActionError,
  type LoanErrorInfo,
} from "../lib/rowtop/errors";
import {
  formatDateTimeWithZone,
  formatGrams,
  formatGramsForInput,
  formatTolerancePercent,
  formatUsdPricePerGram,
  formatUsdPricePerOunce,
  parseForgiveGramsInput,
  ugToUsdcCeil,
} from "../lib/rowtop/grams";
import {
  isRepayQuoteExpired,
  repayQuoteAgeSeconds,
  type RepayPreview,
} from "../lib/rowtop/repay";

interface LoanDetailPageProps {
  loanIdParam: string;
}

export default function LoanDetailPage({ loanIdParam }: LoanDetailPageProps) {
  const { copy: mainCopy, language } = useLanguage();
  const loanCopy = LOAN_COPY[language];
  const detailCopy = loanCopy.detail;
  const wallet = useWallet(language);
  const detail = useLoanDetail(loanIdParam, language);
  const timeline = useLoanTimeline(detail.loanId, language);
  const { loan, price, priceLoading } = detail;
  const { reload, refreshPrice } = detail;
  const { refreshBalance } = wallet;
  const { reload: reloadTimeline } = timeline;

  const [fundMaxInput, setFundMaxInput] = useState("");
  const [fundError, setFundError] = useState<string | null>(null);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [forgiveInput, setForgiveInput] = useState("");
  const [forgiveError, setForgiveError] = useState<string | null>(null);
  const [forgiveConfirm, setForgiveConfirm] = useState(false);

  const [repayInput, setRepayInput] = useState("");
  const [repayError, setRepayError] = useState<string | null>(null);
  const [repayPreview, setRepayPreview] = useState<RepayPreview | null>(null);
  const [repayPreviewLoading, setRepayPreviewLoading] = useState(false);
  const [repayPreviewError, setRepayPreviewError] = useState<LoanErrorInfo | null>(null);
  const [repayNotice, setRepayNotice] = useState<string | null>(null);
  const [repayNowMs, setRepayNowMs] = useState(() => Date.now());
  const [repayProof, setRepayProof] = useState<RepayProofSnapshot | null>(null);
  const repayInputRef = useRef("");
  const repayPreviewRef = useRef<RepayPreview | null>(null);
  const repaySubmittedPreviewRef = useRef<RepayPreview | null>(null);
  const repayRequestIdRef = useRef(0);
  repayInputRef.current = repayInput;
  repayPreviewRef.current = repayPreview;

  const repayToleranceBps = useMemo(() => {
    try {
      return getPublicConfig().repaySlippageBps;
    } catch {
      return DEFAULT_TESTNET_CONFIG.repaySlippageBps;
    }
  }, []);

  const previewErrorFallback = useCallback(
    (): LoanErrorInfo => ({
      code: "REPAY_PREVIEW_FAILED",
      title: detailCopy.repayPreviewErrorTitle,
      message:
        language === "id"
          ? "Simulasi cicilan atau pembacaan harga oracle gagal."
          : "The repayment simulation or oracle price read failed.",
      nextStep:
        language === "id"
          ? "Tidak ada yang ditandatangani. Periksa koneksi lalu hitung ulang pratinjau."
          : "Nothing was signed. Check the connection then calculate the preview again.",
      retryable: true,
      source: "network",
    }),
    [detailCopy.repayPreviewErrorTitle, language],
  );

  const loadRepayPreview = useCallback(
    async (amountOverride?: bigint): Promise<RepayPreview | null> => {
      if (!loan) return null;
      if (loan.remainingUg <= 0n) {
        setRepayError(detailCopy.repayNeedRemaining);
        return null;
      }
      let amount = amountOverride;
      if (amount === undefined) {
        try {
          amount = parseUsdcToStroops(repayInputRef.current);
        } catch {
          setRepayError(detailCopy.repayErrorInvalid);
          return null;
        }
      }
      const requestId = repayRequestIdRef.current + 1;
      repayRequestIdRef.current = requestId;
      setRepayError(null);
      setRepayPreviewError(null);
      setRepayNotice(null);
      setRepayPreview(null);
      setRepayPreviewLoading(true);
      try {
        const next = await fetchRepayPreview({
          loanId: loan.loanId,
          amount,
          remainingUg: loan.remainingUg,
          toleranceBps: repayToleranceBps,
          language,
        });
        if (repayRequestIdRef.current !== requestId) return null;
        setRepayPreview(next);
        setRepayNowMs(Date.now());
        return next;
      } catch (error) {
        if (repayRequestIdRef.current !== requestId) return null;
        setRepayPreviewError(
          error instanceof RowtopActionError ? error.info : previewErrorFallback(),
        );
        return null;
      } finally {
        if (repayRequestIdRef.current === requestId) setRepayPreviewLoading(false);
      }
    },
    [
      loan,
      repayToleranceBps,
      language,
      detailCopy.repayNeedRemaining,
      detailCopy.repayErrorInvalid,
      previewErrorFallback,
    ],
  );

  useEffect(() => {
    setRepayInput("");
    setRepayError(null);
    setRepayPreview(null);
    setRepayPreviewError(null);
    setRepayNotice(null);
    setRepayProof(null);
    repayInputRef.current = "";
    repayPreviewRef.current = null;
    repaySubmittedPreviewRef.current = null;
  }, [loan?.loanId]);

  useEffect(() => {
    setRepayPreview(null);
    setRepayPreviewError(null);
  }, [loan?.remainingUg, loan?.status]);

  useEffect(() => {
    if (!repayPreview) return;
    setRepayNowMs(Date.now());
    const timer = setInterval(() => setRepayNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [repayPreview]);

  const handlePreSimulation = useCallback(
    async (nextAction: RowtopAction): Promise<boolean> => {
      if (nextAction.type !== "repay") return true;
      const current = repayPreviewRef.current;
      if (!current) return false;
      if (isRepayQuoteExpired(current, Date.now(), 5)) {
        const fresh = await loadRepayPreview(nextAction.amount);
        if (fresh) setRepayNotice(detailCopy.repayQuoteRefreshedNotice);
        return false;
      }
      return true;
    },
    [loadRepayPreview, detailCopy.repayQuoteRefreshedNotice],
  );

  const handleSimulationFailure = useCallback(
    async (info: LoanErrorInfo, failedAction: RowtopAction): Promise<boolean> => {
      if (failedAction.type !== "repay") return false;
      const code = info.rowtopCode;
      const refreshable =
        code === 23 || code === 7 || code === 6 || code === 5 || code === 4 || code === 3;
      if (!refreshable) return false;
      const fresh = await loadRepayPreview(failedAction.amount);
      if (fresh) {
        setRepayNotice(
          code === 23 ? detailCopy.repaySlippageNotice : detailCopy.repayQuoteRefreshedNotice,
        );
      }
      return true;
    },
    [loadRepayPreview, detailCopy.repaySlippageNotice, detailCopy.repayQuoteRefreshedNotice],
  );

  const handleConfirmed = useCallback(
    (confirmedAction: RowtopAction | null, info?: ConfirmedActionInfo) => {
      if (confirmedAction?.type === "repay") {
        const submitted = repaySubmittedPreviewRef.current;
        if (submitted) {
          setRepayProof({
            loanId: confirmedAction.loanId,
            preview: submitted,
            ...(info?.hash ? { hash: info.hash } : {}),
            ...(info?.ledger !== undefined ? { ledger: info.ledger } : {}),
            confirmedAtMs: Date.now(),
          });
        }
        repaySubmittedPreviewRef.current = null;
        setRepayInput("");
        setRepayPreview(null);
        setRepayError(null);
        setRepayPreviewError(null);
        setRepayNotice(null);
        repayInputRef.current = "";
        repayPreviewRef.current = null;
      }
      reload();
      refreshPrice();
      refreshBalance();
      reloadTimeline(true);
      setCancelConfirm(false);
      setForgiveConfirm(false);
      setForgiveInput("");
      setForgiveError(null);
      setFundError(null);
    },
    [reload, refreshPrice, refreshBalance, reloadTimeline],
  );

  const action = useLoanAction({
    active: wallet.active,
    language,
    onConfirmed: handleConfirmed,
    onPreSimulation: handlePreSimulation,
    onSimulationFailure: handleSimulationFailure,
  });

  const isLender = Boolean(
    wallet.active && loan && wallet.active.contractId === loan.lender,
  );
  const isBorrower = Boolean(
    wallet.active && loan && wallet.active.contractId === loan.borrower,
  );
  const actionReady =
    action.tx.stage === "idle" && !action.isBusy && !action.isLocked;

  const fundEstimate = useMemo(() => {
    if (!loan || price?.status !== "fresh") return null;
    try {
      return ugToUsdcCeil(loan.principalUg, price.price, price.decimals);
    } catch {
      return null;
    }
  }, [loan, price]);

  const fundEstimateText =
    fundEstimate !== null ? formatUsdcUnits(fundEstimate, 7) : "";

  useEffect(() => {
    setFundMaxInput(fundEstimateText);
    setFundError(null);
  }, [fundEstimateText]);

  useEffect(() => {
    setCancelConfirm(false);
    setForgiveConfirm(false);
    setForgiveInput("");
    setForgiveError(null);
  }, [loan?.loanId, loan?.status]);

  const currentValue = useMemo(() => {
    if (!loan || price?.status !== "fresh") return null;
    try {
      if (loan.remainingUg === 0n) return 0n;
      return ugToUsdcCeil(loan.remainingUg, price.price, price.decimals);
    } catch {
      return null;
    }
  }, [loan, price]);

  const priceUnavailableCopy =
    price && price.status !== "fresh" ? describePriceStatus(price.status, language) : null;

  const forgiveUg = useMemo(() => parseForgiveGramsInput(forgiveInput), [forgiveInput]);
  const forgiveRemainingAfter = useMemo(() => {
    if (!loan || forgiveUg === null || forgiveUg > loan.remainingUg) return null;
    return loan.remainingUg - forgiveUg;
  }, [loan, forgiveUg]);

  const startAccept = () => {
    if (!loan || !actionReady) return;
    void action.run({ type: "accept", loanId: loan.loanId });
  };

  const startCancel = () => {
    if (!loan || !actionReady) return;
    void action.run({ type: "cancel", loanId: loan.loanId });
  };

  const startFund = () => {
    if (!loan || !actionReady || fundEstimate === null) return;
    let maxAmount: bigint;
    try {
      maxAmount = parseUsdcToStroops(fundMaxInput);
    } catch {
      setFundError(detailCopy.fundErrorInvalid);
      return;
    }
    if (maxAmount < fundEstimate) {
      setFundError(detailCopy.fundErrorBelowEstimate);
      return;
    }
    setFundError(null);
    void action.run({ type: "fund", loanId: loan.loanId, maxAmount });
  };

  const prepareForgive = () => {
    if (!loan) return;
    if (forgiveUg === null) {
      setForgiveError(detailCopy.forgiveErrorInvalid);
      return;
    }
    if (forgiveUg > loan.remainingUg) {
      setForgiveError(detailCopy.forgiveErrorTooMuch);
      return;
    }
    setForgiveError(null);
    setForgiveConfirm(true);
  };

  const startForgive = () => {
    if (!loan || !actionReady || forgiveUg === null) return;
    if (forgiveUg > loan.remainingUg) {
      setForgiveConfirm(false);
      setForgiveError(detailCopy.forgiveErrorTooMuch);
      return;
    }
    void action.run({ type: "forgive", loanId: loan.loanId, ug: forgiveUg });
  };

  const startRepay = () => {
    if (!loan || !actionReady || !repayPreview) return;
    if (isRepayQuoteExpired(repayPreview, Date.now(), 5)) {
      void loadRepayPreview(repayPreview.amount).then((fresh) => {
        if (fresh) setRepayNotice(detailCopy.repayQuoteRefreshedNotice);
      });
      return;
    }
    repaySubmittedPreviewRef.current = repayPreview;
    void action.run({
      type: "repay",
      loanId: loan.loanId,
      amount: repayPreview.amount,
      minUg: repayPreview.minUg,
    });
  };

  const matchedRepayEvent = useMemo(() => {
    if (!repayProof?.hash) return null;
    const hash = repayProof.hash.toLowerCase();
    return (
      timeline.events.find(
        (event) => event.type === "repaid" && event.txHash?.toLowerCase() === hash,
      ) ?? null
    );
  }, [repayProof, timeline.events]);

  const resetAction = () => {
    action.reset(action.tx.stage === "uncertain");
  };

  const title = detail.loanId
    ? `${detailCopy.titlePrefix} #${detail.loanId.toString()}`
    : detailCopy.titlePrefix;

  const renderParty = (label: string, address: string, isYou: boolean) => (
    <div className="loan-party">
      <dt>{label}</dt>
      <dd>
        <code className="mono">{address}</code>
        {isYou ? <span className="badge confirmed">{detailCopy.you}</span> : null}
      </dd>
    </div>
  );

  const renderPriceValue = () => {
    if (priceLoading && !price) {
      return <span className="field-hint">{detailCopy.valueLoading}</span>;
    }
    if (price?.status === "fresh" && currentValue !== null) {
      return (
        <>
          <span className="loan-current-value">
            {detailCopy.valueFreshPrefix} {formatUsdcUnits(currentValue, 7)}{" "}
            <span className="balance-unit">{detailCopy.valueFreshUnit}</span>
          </span>
          <span className="field-hint">{detailCopy.valueFreshNote}</span>
        </>
      );
    }
    if (priceUnavailableCopy) {
      return (
        <div className="notice-box" role="status" style={{ marginBottom: 0 }}>
          <strong>{detailCopy.valueUnavailablePrefix}: {priceUnavailableCopy.title}</strong>
          {priceUnavailableCopy.message} {priceUnavailableCopy.nextStep}
        </div>
      );
    }
    return <span className="field-hint">{detailCopy.valueUnavailablePrefix}</span>;
  };

  const renderActionContent = () => {
    if (!loan) return null;
    if (!wallet.active) {
      const restoring = wallet.actionPhase === "restoring" || wallet.status === "connecting";
      return (
        <>
          {wallet.session ? (
            <div className="session-banner" role="status">
              <span>{mainCopy.walletSessionBanner}</span>
              <button
                type="button"
                className="button dark-outline compact"
                onClick={() => void wallet.restoreSession()}
                disabled={restoring}
              >
                {mainCopy.walletRestore}
              </button>
            </div>
          ) : null}
          <div className="notice-box" role="status">
            <strong>{detailCopy.noWalletTitle}</strong>
            {detailCopy.noWalletBody}
            <div className="tx-actions">
              <Link className="button primary compact" href="/dompet">
                {detailCopy.goWallet}
                <span>→</span>
              </Link>
            </div>
          </div>
        </>
      );
    }
    if (!isLender && !isBorrower) {
      return (
        <div className="error-box" role="alert">
          <strong>{detailCopy.wrongWalletTitle}</strong>
          {detailCopy.wrongWalletBody}
          <div className="tx-actions">
            <Link className="button secondary compact" href="/dompet">
              {detailCopy.switchWallet}
            </Link>
          </div>
        </div>
      );
    }

    if (loan.status === "Proposed") {
      if (isBorrower) {
        return (
          <div className="loan-action-block">
            <h3>{detailCopy.acceptTitle}</h3>
            <p className="card-lead">{detailCopy.acceptBody}</p>
            <div className="button-row left">
              <button
                type="button"
                className="button primary compact"
                onClick={startAccept}
                disabled={!actionReady}
              >
                {detailCopy.acceptButton}
                <span>→</span>
              </button>
            </div>
          </div>
        );
      }
      return (
        <>
          <div className="notice-box" role="status">
            <strong>{detailCopy.waitingBorrowerTitle}</strong>
            {detailCopy.waitingBorrowerBody}
          </div>
          {renderCancelBlock()}
        </>
      );
    }

    if (loan.status === "Accepted") {
      if (isBorrower) {
        return (
          <div className="notice-box" role="status">
            <strong>{detailCopy.fundingWaitingTitle}</strong>
            {detailCopy.fundingWaitingBody}
          </div>
        );
      }
      return (
        <>
          {renderFundBlock()}
          {renderCancelBlock()}
        </>
      );
    }

    if (loan.status === "Active") {
      if (isLender) {
        return renderForgiveBlock();
      }
      return renderRepayBlock();
    }

    if (loan.status === "Repaid") {
      return (
        <div className="notice-box" role="status">
          <strong>{detailCopy.repaidTitle}</strong>
          {detailCopy.repaidBody}
        </div>
      );
    }

    return (
      <div className="notice-box" role="status">
        <strong>{detailCopy.cancelledTitle}</strong>
        {detailCopy.cancelledBody}
      </div>
    );
  };

  const renderCancelBlock = () => (
    <div className="loan-action-block">
      <h3>{detailCopy.cancelTitle}</h3>
      <p className="card-lead">{detailCopy.cancelLead}</p>
      {cancelConfirm ? (
        <div className="notice-box" role="status">
          <strong>{detailCopy.cancelConfirmTitle}</strong>
          {detailCopy.cancelConfirmBody}
          <div className="tx-actions">
            <button
              type="button"
              className="button danger compact"
              onClick={startCancel}
              disabled={!actionReady}
            >
              {detailCopy.cancelConfirmButton}
            </button>
            <button
              type="button"
              className="button secondary compact"
              onClick={() => setCancelConfirm(false)}
              disabled={action.isBusy}
            >
              {detailCopy.keepButton}
            </button>
          </div>
        </div>
      ) : (
        <div className="button-row left">
          <button
            type="button"
            className="button danger compact"
            onClick={() => setCancelConfirm(true)}
            disabled={!actionReady}
          >
            {detailCopy.cancelButton}
          </button>
        </div>
      )}
    </div>
  );

  const renderFundBlock = () => {
    const priceUsable = price?.status === "fresh" && fundEstimate !== null;
    const canFund =
      actionReady && priceUsable && fundEstimate !== null && fundMaxInput.trim().length > 0;
    return (
      <div className="loan-action-block">
        <h3>{detailCopy.fundTitle}</h3>
        <p className="card-lead">{detailCopy.fundLead}</p>

        {priceLoading && !price ? (
          <p className="field-hint" role="status">
            {detailCopy.valueLoading}
          </p>
        ) : null}

        {priceUsable ? (
          <div className="loan-estimate-box">
            <span className="meta-label">{detailCopy.fundEstimateLabel}</span>
            <p className="loan-price-value">
              {fundEstimateText}
              <span className="balance-unit">USDC</span>
            </p>
          </div>
        ) : priceUnavailableCopy ? (
          <div className="notice-box" role="status">
            <strong>{detailCopy.fundNeedPrice}</strong>
            {priceUnavailableCopy.message} {priceUnavailableCopy.nextStep}
            <div className="tx-actions">
              <button
                type="button"
                className="copy-btn"
                onClick={refreshPrice}
                disabled={priceLoading}
              >
                {detailCopy.fundRefreshPrice}
              </button>
            </div>
          </div>
        ) : null}

        <div className="field">
          <label htmlFor="fund-max-amount">{detailCopy.fundMaxLabel}</label>
          <input
            id="fund-max-amount"
            name="fundMaxAmount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={fundMaxInput}
            onChange={(event) => {
              setFundMaxInput(event.target.value);
              setFundError(null);
            }}
            disabled={!actionReady || !priceUsable}
            aria-invalid={fundError ? "true" : undefined}
            aria-describedby={fundError ? "fund-max-error" : "fund-max-hint"}
          />
          {fundError ? (
            <span id="fund-max-error" className="field-error" role="alert">
              {fundError}
            </span>
          ) : (
            <span id="fund-max-hint" className="field-hint">
              {detailCopy.fundMaxHint}
            </span>
          )}
          <span className="field-hint">
            {detailCopy.fundSignedPrefix} {fundMaxInput.trim() || "-"} USDC
          </span>
          <span className="field-hint">
            {detailCopy.fundBalancePrefix}{" "}
            {wallet.balanceStatus === "loading"
              ? detailCopy.fundBalanceLoading
              : wallet.balance !== null
                ? `${formatUsdcUnits(wallet.balance, 7)} USDC`
                : "-"}
          </span>
        </div>

        <div className="button-row left">
          <button
            type="button"
            className="button primary compact"
            onClick={startFund}
            disabled={!canFund}
          >
            {action.isBusy ? mainCopy.txSubmitBusy : detailCopy.fundButton}
            <span>→</span>
          </button>
          <button
            type="button"
            className="button secondary compact"
            onClick={refreshPrice}
            disabled={priceLoading || action.isBusy}
          >
            {detailCopy.refreshValue}
          </button>
        </div>
      </div>
    );
  };

  const renderForgiveBlock = () => (
    <div className="loan-action-block">
      <h3>{detailCopy.forgiveTitle}</h3>
      <p className="card-lead">{detailCopy.forgiveLead}</p>
      <div className="field">
        <label htmlFor="forgive-grams">{detailCopy.forgiveAmountLabel}</label>
        <div className="loan-inline-control">
          <input
            id="forgive-grams"
            name="forgiveGrams"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder={formatGramsForInput(loan?.remainingUg ?? 0n)}
            value={forgiveInput}
            onChange={(event) => {
              setForgiveInput(event.target.value);
              setForgiveError(null);
              setForgiveConfirm(false);
            }}
            disabled={!actionReady || forgiveConfirm}
            aria-invalid={forgiveError ? "true" : undefined}
            aria-describedby={forgiveError ? "forgive-grams-error" : "forgive-grams-hint"}
          />
          <button
            type="button"
            className="button secondary compact"
            onClick={() => {
              if (!loan) return;
              setForgiveInput(formatGramsForInput(loan.remainingUg));
              setForgiveError(null);
              setForgiveConfirm(false);
            }}
            disabled={!actionReady || !loan || forgiveConfirm}
          >
            {detailCopy.forgiveFullButton}
          </button>
        </div>
        {forgiveError ? (
          <span id="forgive-grams-error" className="field-error" role="alert">
            {forgiveError}
          </span>
        ) : (
          <span id="forgive-grams-hint" className="field-hint">
            {detailCopy.forgiveAmountHint}
          </span>
        )}
      </div>

      {forgiveConfirm && loan && forgiveRemainingAfter !== null && forgiveUg !== null ? (
        <div className="notice-box" role="status">
          <strong>{detailCopy.forgiveConfirmTitle}</strong>
          <div className="loan-change-preview">
            <div>
              <span className="meta-label">{detailCopy.forgiveBefore}</span>
              <b>{formatGrams(loan.remainingUg)} g</b>
            </div>
            <span aria-hidden="true">→</span>
            <div>
              <span className="meta-label">{detailCopy.forgiveAfter}</span>
              <b>{formatGrams(forgiveRemainingAfter)} g</b>
            </div>
            <div>
              <span className="meta-label">{detailCopy.forgiveAmountLabel}</span>
              <b>{formatGrams(forgiveUg)} g</b>
            </div>
          </div>
          {detailCopy.forgiveConfirmBody}
          <p style={{ marginTop: 6 }}>{detailCopy.forgiveNoTransfer}</p>
          <div className="tx-actions">
            <button
              type="button"
              className="button primary compact"
              onClick={startForgive}
              disabled={!actionReady}
            >
              {detailCopy.forgiveConfirmButton}
              <span>→</span>
            </button>
            <button
              type="button"
              className="button secondary compact"
              onClick={() => setForgiveConfirm(false)}
              disabled={action.isBusy}
            >
              {detailCopy.keepButton}
            </button>
          </div>
        </div>
      ) : (
        <div className="button-row left">
          <button
            type="button"
            className="button primary compact"
            onClick={prepareForgive}
            disabled={!actionReady || !forgiveInput.trim()}
          >
            {detailCopy.forgiveButton}
            <span>→</span>
          </button>
        </div>
      )}
    </div>
  );

  const renderRepayBlock = () => {
    if (!loan) return null;
    const preview = repayPreview;
    const quoteAge = preview ? repayQuoteAgeSeconds(preview, repayNowMs) : null;
    const quoteExpired = preview ? isRepayQuoteExpired(preview, repayNowMs) : false;
    const toleranceText = formatTolerancePercent(repayToleranceBps);
    const canPreview =
      actionReady && repayInput.trim().length > 0 && !repayPreviewLoading;
    const canSign =
      actionReady && preview !== null && !quoteExpired && !repayPreviewLoading;
    const priceText = preview
      ? `${formatUsdPricePerOunce(preview.price, preview.decimals)} ${
          detailCopy.repayPricePerOunceSuffix
        } · ${formatUsdPricePerGram(preview.price, preview.decimals)} ${
          detailCopy.repayPricePerGramSuffix
        }`
      : "";

    return (
      <div className="loan-action-block">
        <h3>{detailCopy.repayTitle}</h3>
        <p className="card-lead">{detailCopy.repayLead}</p>

        <div className="field">
          <label htmlFor="repay-amount">{detailCopy.repayAmountLabel}</label>
          <div className="loan-inline-control">
            <input
              id="repay-amount"
              name="repayAmount"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={repayInput}
              onChange={(event) => {
                setRepayInput(event.target.value);
                setRepayError(null);
                setRepayPreview(null);
                setRepayPreviewError(null);
                setRepayNotice(null);
              }}
              disabled={!actionReady || repayPreviewLoading}
              aria-invalid={repayError ? "true" : undefined}
              aria-describedby={repayError ? "repay-amount-error" : "repay-amount-hint"}
            />
            <button
              type="button"
              className="button secondary compact"
              onClick={() => {
                if (currentValue === null) return;
                const text = formatUsdcUnits(currentValue, 7);
                setRepayInput(text);
                setRepayError(null);
                setRepayPreview(null);
                setRepayPreviewError(null);
                setRepayNotice(null);
              }}
              disabled={!actionReady || currentValue === null || repayPreviewLoading}
            >
              {detailCopy.repayPayoffButton}
            </button>
          </div>
          {repayError ? (
            <span id="repay-amount-error" className="field-error" role="alert">
              {repayError}
            </span>
          ) : (
            <span id="repay-amount-hint" className="field-hint">
              {detailCopy.repayAmountHint}
            </span>
          )}
          <span className="field-hint">
            {detailCopy.fundBalancePrefix}{" "}
            {wallet.balanceStatus === "loading"
              ? detailCopy.fundBalanceLoading
              : wallet.balance !== null
                ? `${formatUsdcUnits(wallet.balance, 7)} USDC`
                : "-"}
          </span>
          {currentValue !== null ? (
            <span className="field-hint">
              {detailCopy.repayPayoffButton}: {formatUsdcUnits(currentValue, 7)} USDC
            </span>
          ) : null}
        </div>

        <div className="loan-tolerance-box">
          <div className="loan-value-head">
            <span className="meta-label" style={{ marginBottom: 0 }}>
              {detailCopy.repayToleranceLabel}
            </span>
            <b>{toleranceText}%</b>
          </div>
          <span className="field-hint">
            {detailCopy.repayToleranceValuePrefix} {repayToleranceBps} bps ·{" "}
            {detailCopy.repayToleranceNote}
          </span>
        </div>

        <div className="button-row left">
          <button
            type="button"
            className="button secondary compact"
            onClick={() => void loadRepayPreview()}
            disabled={!canPreview}
          >
            {repayPreviewLoading
              ? detailCopy.repayPreviewLoading
              : detailCopy.repayPreviewButton}
          </button>
          {preview ? (
            <button
              type="button"
              className="button secondary compact"
              onClick={() => void loadRepayPreview(preview.amount)}
              disabled={!actionReady || repayPreviewLoading}
            >
              {detailCopy.repayRefreshPreviewButton}
            </button>
          ) : null}
        </div>

        {repayPreviewError ? (
          <div className="error-box" role="alert">
            <strong>{repayPreviewError.title}</strong>
            {repayPreviewError.message} {repayPreviewError.nextStep}
            <span className="error-code">{repayPreviewError.code}</span>
          </div>
        ) : null}

        {repayNotice ? (
          <div className="notice-box" role="status">
            {repayNotice}
          </div>
        ) : null}

        {preview ? (
          <div className="loan-estimate-box loan-repay-preview">
            <div className="loan-value-head">
              <span className="meta-label" style={{ marginBottom: 0 }}>
                {detailCopy.repayPreviewTitle}
              </span>
              <span className="field-hint">
                {detailCopy.repayQuoteLedger}: {preview.ledgerSequence}
              </span>
            </div>
            <dl className="loan-timeline-meta">
              <div>
                <dt>{detailCopy.repayRequested}</dt>
                <dd>{formatUsdcUnits(preview.amount, 7)} USDC</dd>
              </div>
              <div>
                <dt>{detailCopy.repayActualPulled}</dt>
                <dd>
                  <b>{formatUsdcUnits(preview.actualAmount, 7)} USDC</b>
                </dd>
              </div>
              <div>
                <dt>{detailCopy.repayGramsCut}</dt>
                <dd>
                  <b>{formatGrams(preview.ugPaid)} g</b>
                </dd>
              </div>
              <div>
                <dt>{detailCopy.repayRemainingAfter}</dt>
                <dd>{formatGrams(preview.remainingAfterUg)} g</dd>
              </div>
              <div>
                <dt>{detailCopy.repayStatusAfter}</dt>
                <dd>{loanStatusLabel(preview.statusAfter, loanCopy)}</dd>
              </div>
              <div>
                <dt>{detailCopy.repayUnitPrice}</dt>
                <dd>{priceText}</dd>
              </div>
              <div>
                <dt>{detailCopy.repayQuoteAge}</dt>
                <dd>
                  {quoteAge} {detailCopy.repayQuoteAgeUnit}
                </dd>
              </div>
              <div>
                <dt>{detailCopy.repayMinUgLabel}</dt>
                <dd>
                  <b>
                    {preview.minUg.toString()} {detailCopy.repayMinUgExact}
                  </b>{" "}
                  ({formatGrams(preview.minUg)} {detailCopy.repayMinUgGrams})
                </dd>
              </div>
            </dl>

            {preview.capped ? (
              <p className="field-hint">{detailCopy.repayCappedNote}</p>
            ) : null}

            {quoteExpired ? (
              <div className="notice-box" role="alert" style={{ marginBottom: 0 }}>
                {detailCopy.repayQuoteExpired}
              </div>
            ) : null}

            <div className="button-row left">
              <button
                type="button"
                className="button primary compact"
                onClick={startRepay}
                disabled={!canSign}
              >
                {action.isBusy ? mainCopy.txSubmitBusy : detailCopy.repaySignButton}
                <span>→</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <main id="konten">
      <section className="page-hero">
        <div className="wrap">
          <span className="feature-index">{detailCopy.eyebrow}</span>
          <h1>{title}</h1>
          {loan ? (
            <div className="button-row left" style={{ marginTop: 18 }}>
              <span className={`status-pill ${loanStatusClass(loan.status)}`}>
                {loanStatusLabel(loan.status, loanCopy)}
              </span>
            </div>
          ) : null}
        </div>
      </section>

      <section className="section loan-section">
        <div className="wrap">
          <div className="loan-detail-layout">
            <div className="column-stack">
              {detail.status === "invalid" || detail.status === "error" ? (
                <div className="card">
                  <div className="error-box" role="alert">
                    <strong>
                      {detail.error?.title ??
                        (detail.status === "invalid"
                          ? detailCopy.invalidIdTitle
                          : detailCopy.loadErrorTitle)}
                    </strong>
                    {detail.error
                      ? `${detail.error.message} ${detail.error.nextStep}`
                      : detailCopy.invalidIdBody}
                    {detail.error ? (
                      <span className="error-code">{detail.error.code}</span>
                    ) : null}
                    <div className="tx-actions">
                      {detail.status === "error" ? (
                        <button type="button" className="copy-btn" onClick={reload}>
                          {detailCopy.retry}
                        </button>
                      ) : null}
                      <Link className="button secondary compact" href="/#pinjaman">
                        {detailCopy.backHome}
                      </Link>
                    </div>
                  </div>
                </div>
              ) : detail.status === "loading" && !loan ? (
                <div className="card">
                  <p className="card-lead" role="status">
                    {detailCopy.loading}
                  </p>
                </div>
              ) : loan ? (
                <>
                  <div className="card">
                    <div className="card-head">
                      <h2>
                        {detailCopy.titlePrefix} #{loan.loanId.toString()}
                      </h2>
                      <div className="button-row left loan-head-actions">
                        <span className={`status-pill ${loanStatusClass(loan.status)}`}>
                          {loanStatusLabel(loan.status, loanCopy)}
                        </span>
                        <button
                          type="button"
                          className="copy-btn"
                          onClick={reload}
                        >
                          {detailCopy.retry}
                        </button>
                      </div>
                    </div>

                    <dl className="loan-summary-grid">
                      {renderParty(
                        detailCopy.metaLender,
                        loan.lender,
                        Boolean(wallet.active && wallet.active.contractId === loan.lender),
                      )}
                      {renderParty(
                        detailCopy.metaBorrower,
                        loan.borrower,
                        Boolean(wallet.active && wallet.active.contractId === loan.borrower),
                      )}
                      <div>
                        <dt>{detailCopy.metaPrincipal}</dt>
                        <dd>
                          <b>{formatGrams(loan.principalUg)} g</b>
                        </dd>
                      </div>
                      <div>
                        <dt>{detailCopy.metaRemaining}</dt>
                        <dd>
                          <b>{formatGrams(loan.remainingUg)} g</b>
                        </dd>
                      </div>
                      <div>
                        <dt>{detailCopy.metaDue}</dt>
                        <dd>{formatDateTimeWithZone(loan.dueTs, language)}</dd>
                      </div>
                      <div>
                        <dt>{detailCopy.metaStatus}</dt>
                        <dd>{loanStatusLabel(loan.status, loanCopy)}</dd>
                      </div>
                    </dl>

                    <div className="loan-value-box">
                      <div className="loan-value-head">
                        <span className="meta-label" style={{ marginBottom: 0 }}>
                          {detailCopy.metaValue}
                        </span>
                        <button
                          type="button"
                          className="copy-btn"
                          onClick={refreshPrice}
                          disabled={priceLoading}
                        >
                          {detailCopy.refreshValue}
                        </button>
                      </div>
                      {renderPriceValue()}
                    </div>
                  </div>

                  <div className="card">
                    <div className="card-head">
                      <h2>{detailCopy.agreementTitle}</h2>
                    </div>
                    <p className="card-lead">{detailCopy.agreementBody}</p>
                    <p className="public-note" style={{ marginTop: 0 }}>
                      {detailCopy.agreementNote}
                    </p>
                  </div>

                  <LoanHistoryCard language={language} loanCopy={loanCopy} timeline={timeline} />
                </>
              ) : null}
            </div>

            <aside className="column-stack">
              {loan ? (
                <div className="card" aria-labelledby="loan-action-title">
                  <div className="card-head">
                    <h2 id="loan-action-title">{detailCopy.actionTitle}</h2>
                  </div>
                  {repayProof ? (
                    <RepayProofCard
                      language={language}
                      loanCopy={loanCopy}
                      proof={repayProof}
                      matchedEvent={matchedRepayEvent}
                    />
                  ) : null}
                  {renderActionContent()}
                  {action.tx.stage !== "idle" ? (
                    <LoanTxPanel
                      copy={mainCopy}
                      language={language}
                      action={action}
                      onReset={resetAction}
                      resetLabel={detailCopy.dismissTx}
                    />
                  ) : null}
                </div>
              ) : null}

              <div className="card">
                <div className="card-head">
                  <h2>{loanCopy.dashboard.activeWallet}</h2>
                </div>
                {wallet.active ? (
                  <div className="wallet-address-box" style={{ marginBottom: 0 }}>
                    <code className="mono">{wallet.active.contractId}</code>
                    <div className="tx-actions">
                      <Link className="text-link" href="/dompet">
                        {detailCopy.switchWallet} →
                      </Link>
                    </div>
                  </div>
                ) : (
                  <p className="card-lead" style={{ marginBottom: 12 }}>
                    {detailCopy.noWalletBody}
                  </p>
                )}
                <div className="tx-actions">
                  <Link className="button secondary compact" href="/#pinjaman">
                    {detailCopy.backHome}
                  </Link>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </section>
    </main>
  );
}
