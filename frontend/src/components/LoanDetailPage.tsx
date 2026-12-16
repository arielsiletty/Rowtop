"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLanguage } from "./LanguageProvider";
import LoanTxPanel from "./LoanTxPanel";
import { useLoanAction } from "../hooks/useLoanAction";
import { useLoanDetail } from "../hooks/useLoanDetail";
import { useWallet } from "../hooks/useWallet";
import { formatUsdcUnits, parseUsdcToStroops } from "../lib/format";
import { LOAN_COPY, loanStatusClass, loanStatusLabel } from "../lib/loan-copy";
import { describePriceStatus } from "../lib/rowtop/errors";
import {
  formatDateTimeWithZone,
  formatGrams,
  formatGramsForInput,
  parseForgiveGramsInput,
  ugToUsdcCeil,
} from "../lib/rowtop/grams";

interface LoanDetailPageProps {
  loanIdParam: string;
}

export default function LoanDetailPage({ loanIdParam }: LoanDetailPageProps) {
  const { copy: mainCopy, language } = useLanguage();
  const loanCopy = LOAN_COPY[language];
  const detailCopy = loanCopy.detail;
  const wallet = useWallet(language);
  const detail = useLoanDetail(loanIdParam, language);
  const { loan, price, priceLoading } = detail;

  const [fundMaxInput, setFundMaxInput] = useState("");
  const [fundError, setFundError] = useState<string | null>(null);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [forgiveInput, setForgiveInput] = useState("");
  const [forgiveError, setForgiveError] = useState<string | null>(null);
  const [forgiveConfirm, setForgiveConfirm] = useState(false);

  const { reload, refreshPrice } = detail;
  const { refreshBalance } = wallet;

  const handleConfirmed = useCallback(() => {
    reload();
    refreshPrice();
    refreshBalance();
    setCancelConfirm(false);
    setForgiveConfirm(false);
    setForgiveInput("");
    setForgiveError(null);
    setFundError(null);
  }, [reload, refreshPrice, refreshBalance]);

  const action = useLoanAction({
    active: wallet.active,
    language,
    onConfirmed: handleConfirmed,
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
      return (
        <div className="notice-box" role="status">
          <strong>{detailCopy.activeBorrowerTitle}</strong>
          {detailCopy.activeBorrowerBody}
        </div>
      );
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
                </>
              ) : null}
            </div>

            <aside className="column-stack">
              {loan ? (
                <div className="card" aria-labelledby="loan-action-title">
                  <div className="card-head">
                    <h2 id="loan-action-title">{detailCopy.actionTitle}</h2>
                  </div>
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
