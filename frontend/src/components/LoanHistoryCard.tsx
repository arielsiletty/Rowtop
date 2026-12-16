"use client";

import { describeLoanIndexWarnings } from "../lib/rowtop/index";
import type { UseLoanTimelineResult } from "../hooks/useLoanTimeline";
import type { MessageLanguage } from "../lib/passkey/errors";
import { loanStatusLabel, type LoanCopy } from "../lib/loan-copy";
import type { StoredLoanEvent, RowtopEventType } from "../lib/rowtop/events";
import { explorerUrl, formatUsdcUnits, truncateHash } from "../lib/format";
import {
  formatDateTimeWithZone,
  formatGrams,
  formatUsdPricePerGram,
  formatUsdPricePerOunce,
} from "../lib/rowtop/grams";

interface LoanHistoryCardProps {
  language: MessageLanguage;
  loanCopy: LoanCopy;
  timeline: UseLoanTimelineResult;
}

function eventTypeLabel(type: RowtopEventType, copy: LoanCopy["detail"]): string {
  switch (type) {
    case "proposed":
      return copy.historyEventProposed;
    case "accepted":
      return copy.historyEventAccepted;
    case "funded":
      return copy.historyEventFunded;
    case "repaid":
      return copy.historyEventRepaid;
    case "forgiven":
      return copy.historyEventForgiven;
    case "cancelled":
      return copy.historyEventCancelled;
  }
}

function formatPrice(event: StoredLoanEvent): { ounce: string; gram: string } | null {
  if (!event.price || event.priceDecimals === undefined) return null;
  try {
    const price = BigInt(event.price);
    return {
      ounce: formatUsdPricePerOunce(price, event.priceDecimals),
      gram: formatUsdPricePerGram(price, event.priceDecimals),
    };
  } catch {
    return null;
  }
}

function hasPrice(event: StoredLoanEvent): boolean {
  return event.type === "funded" || event.type === "repaid";
}

function formatIsoDate(iso: string | null, language: MessageLanguage): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return formatDateTimeWithZone(BigInt(Math.floor(ms / 1000)), language);
}

export default function LoanHistoryCard({
  language,
  loanCopy,
  timeline,
}: LoanHistoryCardProps) {
  const detailCopy = loanCopy.detail;
  const dashboard = loanCopy.dashboard;
  const { checkpoint, sync } = timeline;

  const warnings =
    checkpoint && sync ? describeLoanIndexWarnings(checkpoint, sync, language) : [];
  const isSynced =
    checkpoint !== null &&
    sync !== null &&
    checkpoint.lastSyncedAt !== null &&
    !sync.stale &&
    !sync.syncing &&
    sync.error === null &&
    (sync.lagLedgers === null || sync.lagLedgers <= 0);
  const statusLabel = isSynced ? dashboard.indexStatusReady : dashboard.indexStatusSyncing;

  const renderEventDetail = (event: StoredLoanEvent) => {
    const price = formatPrice(event);
    const amount = BigInt(event.amount);
    const rows: Array<{ label: string; value: string }> = [];
    if (event.type === "proposed" && event.principalUg && event.dueTs) {
      rows.push({ label: detailCopy.historyEventPrincipal, value: `${formatGrams(BigInt(event.principalUg))} g` });
      rows.push({
        label: detailCopy.historyEventDue,
        value: formatDateTimeWithZone(BigInt(event.dueTs), language),
      });
    }
    if (event.type === "cancelled" && event.principalUg) {
      rows.push({ label: detailCopy.historyEventPrincipal, value: `${formatGrams(BigInt(event.principalUg))} g` });
    }
    if (event.type === "funded" && event.principalUg) {
      rows.push({ label: detailCopy.historyEventPrincipal, value: `${formatGrams(BigInt(event.principalUg))} g` });
    }
    if (event.type === "funded" || event.type === "repaid") {
      rows.push({ label: detailCopy.historyEventAmount, value: `${formatUsdcUnits(amount, 7)} USDC` });
    }
    if (event.type === "repaid" && event.ugPaid) {
      rows.push({ label: detailCopy.historyEventGramsCut, value: `${formatGrams(BigInt(event.ugPaid))} g` });
    }
    if (event.type === "forgiven" && event.ugForgiven) {
      rows.push({ label: detailCopy.historyEventGramsForgiven, value: `${formatGrams(BigInt(event.ugForgiven))} g` });
    }
    if (hasPrice(event)) {
      rows.push({
        label: detailCopy.historyEventPrice,
        value: price
          ? `${price.ounce} ${detailCopy.repayPricePerOunceSuffix} · ${price.gram} ${detailCopy.repayPricePerGramSuffix}`
          : detailCopy.historyEventPriceUnavailable,
      });
    } else {
      rows.push({ label: detailCopy.historyEventPrice, value: detailCopy.historyEventPriceNotApplicable });
      rows.push({ label: detailCopy.historyEventAmount, value: detailCopy.historyEventNoTransfer });
    }

    return (
      <dl className="loan-timeline-meta">
        {rows.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
        <div>
          <dt>{detailCopy.historyEventStatus}</dt>
          <dd>{loanStatusLabel(event.status, loanCopy)}</dd>
        </div>
        <div>
          <dt>{detailCopy.historyEventRemaining}</dt>
          <dd>{formatGrams(BigInt(event.remainingUg))} g</dd>
        </div>
      </dl>
    );
  };

  return (
    <div className="card">
      <div className="card-head">
        <h2>{detailCopy.historyTitle}</h2>
        <button
          type="button"
          className="copy-btn"
          onClick={() => timeline.reload(true)}
          disabled={timeline.status === "loading"}
        >
          {detailCopy.historyRefresh}
        </button>
      </div>
      <p className="card-lead">{detailCopy.historyLead}</p>

      {checkpoint && sync ? (
        <div className="loan-index-status" role="status">
          <span className={`status-pill ${isSynced ? "connected" : "connecting"}`}>
            {statusLabel}
          </span>
          <span className="field-hint">
            {detailCopy.historySyncedAt}:{" "}
            {checkpoint.lastSyncedAt
              ? formatIsoDate(checkpoint.lastSyncedAt, language)
              : detailCopy.historyNeverSynced}
          </span>
          {checkpoint.coverageStartLedger !== null ? (
            <span className="field-hint">
              {detailCopy.historyCoverageStart}: {checkpoint.coverageStartLedger}
            </span>
          ) : null}
        </div>
      ) : null}

      {warnings.map((warning) => (
        <div key={warning} className="notice-box" role="status">
          {warning}
        </div>
      ))}

      {timeline.status === "loading" && timeline.events.length === 0 ? (
        <p className="card-lead" role="status">
          {detailCopy.historyLoading}
        </p>
      ) : timeline.status === "error" && timeline.error ? (
        <div className="error-box" role="alert">
          <strong>{timeline.error.title}</strong>
          {timeline.error.message} {timeline.error.nextStep}
          <span className="error-code">{timeline.error.code}</span>
        </div>
      ) : timeline.events.length === 0 ? (
        <p className="stored-empty">{detailCopy.historyEmpty}</p>
      ) : (
        <ol className="loan-timeline">
          {timeline.events.map((event) => (
            <li key={event.id} className="loan-timeline-item">
              <div className="loan-timeline-head">
                <b>{eventTypeLabel(event.type, detailCopy)}</b>
                <span className="badge">#{event.loanId}</span>
              </div>
              <p className="field-hint">
                {detailCopy.historyEventLedger}: {event.ledger} ·{" "}
                {formatDateTimeWithZone(BigInt(event.ledgerTs), language)}
              </p>
              {renderEventDetail(event)}
              <div className="loan-timeline-hash">
                <span className="meta-label" style={{ marginBottom: 0 }}>
                  {detailCopy.historyEventHash}
                </span>
                {event.txHash ? (
                  <>
                    <code className="mono">{truncateHash(event.txHash, 12, 10)}</code>
                    <a
                      className="text-link"
                      href={explorerUrl(event.txHash)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {detailCopy.historyEventOpenExplorer}
                    </a>
                  </>
                ) : (
                  <span className="field-hint">{detailCopy.historyEventHashPending}</span>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
