"use client";

import { loanStatusLabel, type LoanCopy } from "../lib/loan-copy";
import { explorerUrl, formatUsdcUnits, truncateHash } from "../lib/format";
import type { MessageLanguage } from "../lib/passkey/errors";
import type { RepayPreview } from "../lib/rowtop/repay";
import type { StoredLoanEvent } from "../lib/rowtop/events";
import type { LoanStatus } from "../lib/rowtop/abi";
import {
  formatDateTimeWithZone,
  formatGrams,
  formatUsdPricePerGram,
  formatUsdPricePerOunce,
} from "../lib/rowtop/grams";

export interface RepayProofSnapshot {
  loanId: bigint;
  preview: RepayPreview;
  hash?: string;
  ledger?: number;
  confirmedAtMs: number;
}

interface RepayProofCardProps {
  language: MessageLanguage;
  loanCopy: LoanCopy;
  proof: RepayProofSnapshot;
  matchedEvent: StoredLoanEvent | null;
}

const TX_HASH_RE = /^[0-9a-f]{64}$/i;

function formatPrice(price: bigint, decimals: number): string {
  try {
    return `${formatUsdPricePerOunce(price, decimals)} USD/ozt · ${formatUsdPricePerGram(
      price,
      decimals,
    )} USD/g`;
  } catch {
    return "-";
  }
}

function statusNote(status: LoanStatus, copy: LoanCopy["detail"]): string {
  return status === "Repaid" ? copy.repayProofNoteRepaid : copy.repayProofNotePartial;
}

export default function RepayProofCard({
  language,
  loanCopy,
  proof,
  matchedEvent,
}: RepayProofCardProps) {
  const copy = loanCopy.detail;
  const { preview } = proof;
  const event = matchedEvent;

  const actualAmount = event ? BigInt(event.amount) : preview.actualAmount;
  const gramsCut = event?.ugPaid ? BigInt(event.ugPaid) : preview.ugPaid;
  const remainingAfterUg = event ? BigInt(event.remainingUg) : preview.remainingAfterUg;
  const statusAfter: LoanStatus = event ? event.status : preview.statusAfter;
  const price = event?.price ? BigInt(event.price) : preview.price;
  const priceDecimals =
    event?.priceDecimals !== undefined ? event.priceDecimals : preview.decimals;
  const eventLedger = event ? event.ledger : undefined;
  const ledger = proof.ledger ?? eventLedger;
  const hash =
    proof.hash && TX_HASH_RE.test(proof.hash)
      ? proof.hash.toLowerCase()
      : event?.txHash ?? null;
  const eventTime = event ? formatDateTimeWithZone(BigInt(event.ledgerTs), language) : null;

  return (
    <div className="loan-proof-box" role="status">
      <div className="card-head">
        <h3>{copy.repayProofTitle}</h3>
      </div>
      <dl className="loan-timeline-meta">
        <div>
          <dt>{copy.repayProofActual}</dt>
          <dd>
            <b>{formatUsdcUnits(actualAmount, 7)} USDC</b>
          </dd>
        </div>
        <div>
          <dt>{copy.repayProofGrams}</dt>
          <dd>
            <b>{formatGrams(gramsCut)} g</b>
          </dd>
        </div>
        <div>
          <dt>{copy.repayProofPrice}</dt>
          <dd>{formatPrice(price, priceDecimals)}</dd>
        </div>
        <div>
          <dt>{copy.repayProofRemaining}</dt>
          <dd>
            <b>{formatGrams(remainingAfterUg)} g</b>
          </dd>
        </div>
        <div>
          <dt>{copy.repayStatusAfter}</dt>
          <dd>{loanStatusLabel(statusAfter, loanCopy)}</dd>
        </div>
        {ledger !== undefined ? (
          <div>
            <dt>{copy.repayProofLedger}</dt>
            <dd>{ledger}</dd>
          </div>
        ) : null}
        {eventTime ? (
          <div>
            <dt>{copy.historyEventLedger}</dt>
            <dd>{eventTime}</dd>
          </div>
        ) : null}
      </dl>
      <p className="field-hint">
        {event ? copy.repayProofSourceEvent : copy.repayProofSourceSimulation}
      </p>
      <p className="field-hint">{statusNote(statusAfter, copy)}</p>
      <div className="loan-timeline-hash">
        <span className="meta-label" style={{ marginBottom: 0 }}>
          {copy.repayProofHash}
        </span>
        {hash ? (
          <>
            <code className="mono">{truncateHash(hash, 12, 10)}</code>
            <a
              className="text-link"
              href={explorerUrl(hash)}
              target="_blank"
              rel="noreferrer"
            >
              {copy.repayProofOpenExplorer}
            </a>
          </>
        ) : (
          <span className="field-hint">{copy.repayProofHashPending}</span>
        )}
      </div>
    </div>
  );
}
