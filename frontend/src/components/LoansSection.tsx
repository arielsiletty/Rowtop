"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useLanguage } from "./LanguageProvider";
import { useLoanList } from "../hooks/useLoanList";
import { useWallet } from "../hooks/useWallet";
import { loanStatusClass, loanStatusLabel, LOAN_COPY } from "../lib/loan-copy";
import { shortAddress } from "../lib/format";
import type { Loan } from "../lib/rowtop/abi";
import { formatDateTimeWithZone, formatGrams, parseLoanId } from "../lib/rowtop/grams";

export default function LoansSection() {
  const { copy, language } = useLanguage();
  const loanCopy = LOAN_COPY[language];
  const dashboard = loanCopy.dashboard;
  const wallet = useWallet(language);
  const list = useLoanList(wallet.active?.contractId, language);
  const router = useRouter();
  const [openId, setOpenId] = useState("");
  const [openIdError, setOpenIdError] = useState<string | null>(null);

  const activeAddress = wallet.active?.contractId;
  const loans = useMemo(() => [...list.lending, ...list.borrowing], [list.lending, list.borrowing]);

  const formatSyncedAt = (iso: string | null): string => {
    if (!iso) return dashboard.indexStatusNever;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return iso;
    return formatDateTimeWithZone(BigInt(Math.floor(ms / 1000)), language);
  };

  const indexStatusLabel =
    list.indexStatus === "ready"
      ? dashboard.indexStatusReady
      : list.indexStatus === "syncing"
        ? dashboard.indexStatusSyncing
        : list.indexStatus === "unavailable"
          ? dashboard.indexStatusUnavailable
          : null;
  const indexStatusClass =
    list.indexStatus === "ready"
      ? "connected"
      : list.indexStatus === "syncing"
        ? "connecting"
        : "unsupported";

  const openLoan = (id: string) => {
    const parsed = parseLoanId(id);
    if (!parsed) {
      setOpenIdError(dashboard.openByIdInvalid);
      return;
    }
    router.push(`/pinjaman/${parsed.toString()}`);
  };

  const renderLoanCard = (loan: Loan) => (
    <li key={loan.loanId.toString()} className="loan-list-item">
      <div className="loan-item-head">
        <b>
          #{loan.loanId.toString()} · {dashboard.remaining} {formatGrams(loan.remainingUg)} g
        </b>
        <span className={`status-pill ${loanStatusClass(loan.status)}`}>
          {loanStatusLabel(loan.status, loanCopy)}
        </span>
      </div>
      <dl className="loan-meta-grid">
        <div>
          <dt>{dashboard.principal}</dt>
          <dd>{formatGrams(loan.principalUg)} g</dd>
        </div>
        <div>
          <dt>{dashboard.due}</dt>
          <dd>{formatDateTimeWithZone(loan.dueTs, language)}</dd>
        </div>
        <div>
          <dt>{loan.lender === activeAddress ? dashboard.roleLender : dashboard.roleBorrower}</dt>
          <dd>
            {loan.lender === activeAddress
              ? `${dashboard.roleLender}: ${shortAddress(loan.lender, 6, 5)}`
              : `${dashboard.roleBorrower}: ${shortAddress(loan.borrower, 6, 5)}`}
          </dd>
        </div>
      </dl>
      <Link className="text-link" href={`/pinjaman/${loan.loanId.toString()}`}>
        {dashboard.viewDetail} →
      </Link>
    </li>
  );

  const renderList = (title: string, items: Loan[], empty: string) => (
    <div className="loan-list-column">
      <div className="card-head">
        <h3>{title}</h3>
        <span className="badge">{items.length}</span>
      </div>
      {items.length === 0 ? (
        <p className="stored-empty">{empty}</p>
      ) : (
        <ul className="loan-list">{items.map((loan) => renderLoanCard(loan))}</ul>
      )}
    </div>
  );

  return (
    <section className="section loan-section" id="pinjaman" aria-labelledby="pinjaman-title">
      <div className="wrap">
        <div className="section-heading">
          <span className="feature-index">{dashboard.eyebrow}</span>
          <h2 id="pinjaman-title">{dashboard.title}</h2>
          <p>{dashboard.lead}</p>
        </div>

        <div className="card">
          <div className="card-head">
            <h2>{dashboard.cardTitle}</h2>
            <div className="button-row left loan-head-actions">
              <Link className="button primary compact" href="/pinjaman/baru">
                {dashboard.newLoan}
                <span>→</span>
              </Link>
              <button
                type="button"
                className="button secondary compact"
                onClick={list.refresh}
                disabled={!activeAddress || list.status === "loading"}
              >
                {dashboard.refresh}
              </button>
            </div>
          </div>

          <form
            className="loan-open-form"
            onSubmit={(event) => {
              event.preventDefault();
              openLoan(openId);
            }}
            noValidate
          >
            <div className="field">
              <label htmlFor="loan-open-id">{dashboard.openByIdLabel}</label>
              <div className="loan-inline-control">
                <input
                  id="loan-open-id"
                  name="loanId"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={dashboard.openByIdPlaceholder}
                  value={openId}
                  onChange={(event) => {
                    setOpenId(event.target.value);
                    setOpenIdError(null);
                  }}
                  aria-invalid={openIdError ? "true" : undefined}
                  aria-describedby={openIdError ? "loan-open-id-error" : undefined}
                />
                <button type="submit" className="button secondary compact">
                  {dashboard.openByIdButton}
                </button>
              </div>
              {openIdError ? (
                <span id="loan-open-id-error" className="field-error" role="alert">
                  {openIdError}
                </span>
              ) : null}
            </div>
          </form>

          {wallet.configError ? (
            <div className="error-box" role="alert">
              <strong>{copy.walletConfigError}</strong>
              {wallet.configError}
            </div>
          ) : wallet.status === "checking" ? (
            <p className="card-lead" role="status">
              {copy.loadingWallet}
            </p>
          ) : !activeAddress ? (
            <div className="notice-box" role="status">
              <strong>{dashboard.needWalletTitle}</strong>
              {dashboard.needWalletBody}
              <div className="tx-actions">
                <Link className="button primary compact" href="/dompet">
                  {dashboard.goWallet}
                  <span>→</span>
                </Link>
              </div>
            </div>
          ) : (
            <>
              <p className="loan-active-address">
                <span className="meta-label" style={{ marginBottom: 0 }}>
                  {dashboard.activeWallet}
                </span>
                <code>{activeAddress}</code>
              </p>

              {indexStatusLabel ? (
                <div className="loan-index-status" role="status">
                  <span className="meta-label" style={{ marginBottom: 0 }}>
                    {dashboard.indexStatusLabel}
                  </span>
                  <span className={`status-pill ${indexStatusClass}`}>{indexStatusLabel}</span>
                  <span className="field-hint">
                    {dashboard.indexStatusSyncedAt}: {formatSyncedAt(list.syncedAt)}
                    {list.coverageStartLedger !== null
                      ? ` · ${dashboard.indexStatusCoverage}: ${list.coverageStartLedger}`
                      : null}
                    {list.source === "local-fallback"
                      ? ` · ${dashboard.indexStatusSourceLocal}`
                      : null}
                  </span>
                </div>
              ) : null}

              {list.status === "loading" ? (
                <p className="card-lead" role="status">
                  {dashboard.loading}
                </p>
              ) : list.status === "error" && list.error ? (
                <div className="error-box" role="alert">
                  <strong>{list.error.title}</strong>
                  {list.error.message} {list.error.nextStep}
                  <div className="tx-actions">
                    <button type="button" className="copy-btn" onClick={list.refresh}>
                      {dashboard.retry}
                    </button>
                  </div>
                </div>
              ) : list.status === "loaded" ? (
                <>
                  {list.warnings.map((warning) => (
                    <div key={warning} className="notice-box" role="status">
                      {warning}
                    </div>
                  ))}
                  {loans.length === 0 ? (
                    <div className="notice-box" role="status">
                      {dashboard.emptyLending} {dashboard.emptyBorrowing}
                    </div>
                  ) : null}
                  <div className="loan-lists">
                    {renderList(
                      dashboard.lendingTitle,
                      list.lending,
                      dashboard.emptyLending,
                    )}
                    {renderList(
                      dashboard.borrowingTitle,
                      list.borrowing,
                      dashboard.emptyBorrowing,
                    )}
                  </div>
                </>
              ) : null}
            </>
          )}
          <p className="public-note">{dashboard.listNote}</p>
        </div>
      </div>
    </section>
  );
}
