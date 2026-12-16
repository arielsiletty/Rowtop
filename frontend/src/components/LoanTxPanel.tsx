"use client";

import type { UseLoanActionResult } from "../hooks/useLoanAction";
import type { Copy } from "../lib/copy";
import { explorerUrl, truncateHash } from "../lib/format";
import { describeTxStage } from "../lib/passkey/tx-machine";

interface LoanTxPanelProps {
  copy: Copy;
  language: "id" | "en";
  action: UseLoanActionResult;
  successTitle?: string;
  successBody?: string;
  onReset?: () => void;
  resetLabel?: string;
}

export default function LoanTxPanel({
  copy,
  language,
  action,
  successTitle,
  successBody,
  onReset,
  resetLabel,
}: LoanTxPanelProps) {
  const { tx } = action;
  const stageCopy = describeTxStage(tx.stage, language);
  const progressSteps = [
    copy.txStepSim,
    copy.txStepSign,
    copy.txStepSend,
    copy.txStepConfirm,
  ];
  const activeIndex =
    tx.stage === "simulating"
      ? 0
      : tx.stage === "awaiting_signature"
        ? 1
        : tx.stage === "submitting"
          ? 2
          : tx.stage === "submitted"
            ? 3
            : -1;
  const badIndex =
    tx.stage === "rejected"
      ? 1
      : tx.stage === "expired"
        ? 2
        : tx.stage === "uncertain" || tx.stage === "failed"
          ? 3
          : -1;
  const showError =
    !!tx.error &&
    (tx.stage === "failed" ||
      tx.stage === "rejected" ||
      tx.stage === "uncertain" ||
      tx.stage === "expired");

  const statusTitle =
    tx.stage === "confirmed" && successTitle
      ? successTitle
      : showError && tx.error
        ? tx.error.title
        : stageCopy.label;
  const statusDetail =
    tx.stage === "confirmed" && successBody
      ? successBody
      : showError && tx.error
        ? tx.error.message
        : stageCopy.detail;

  return (
    <div className="loan-tx-panel" aria-live="polite">
      <ol className="progress-steps" aria-label={copy.txStatusTitle}>
        {progressSteps.map((label, index) => {
          const isDone =
            tx.stage === "confirmed"
              ? true
              : activeIndex > index || (tx.stage === "submitted" && index < 3);
          const isActive = activeIndex === index;
          const isBad = badIndex === index;
          return (
            <li
              key={label}
              className={
                isBad ? "bad" : isActive ? "active" : isDone ? "done" : undefined
              }
            >
              {label}
            </li>
          );
        })}
      </ol>

      <div className="tx-status" data-tone={stageCopy.tone}>
        <div className="tx-status-head">
          <strong>{statusTitle}</strong>
          <span className="badge">{stageCopy.label}</span>
        </div>
        <p>{statusDetail}</p>
        {tx.stage === "failed" && tx.error?.code.startsWith("CONTRACT_") ? (
          <p style={{ marginTop: 6 }}>{copy.txNoAutoRetry}</p>
        ) : null}
        {tx.stage === "uncertain" ? (
          <p style={{ marginTop: 6 }}>
            {tx.hash ? copy.txUncertainHint : copy.txUncertainNoHash}
          </p>
        ) : null}
        {tx.stage === "rejected" ? (
          <p style={{ marginTop: 6 }}>{copy.txSigningRejectedHint}</p>
        ) : null}
        {tx.hash ? (
          <div className="tx-hash">
            <span className="meta-label" style={{ marginBottom: 0 }}>
              {copy.txHashLabel}
            </span>
            <code>{truncateHash(tx.hash, 12, 10)}</code>
            <a
              className="text-link"
              href={explorerUrl(tx.hash)}
              target="_blank"
              rel="noreferrer"
            >
              {copy.txOpenExplorer}
            </a>
          </div>
        ) : null}
        {tx.ledger !== undefined && tx.stage === "confirmed" ? (
          <div className="tx-hash">
            <span className="meta-label" style={{ marginBottom: 0 }}>
              {copy.txLedgerLabel}
            </span>
            <code>{tx.ledger}</code>
          </div>
        ) : null}

        <div className="tx-actions">
          {tx.stage === "uncertain" && tx.hash ? (
            <button
              type="button"
              className="button dark-outline compact"
              onClick={() => void action.checkStatus()}
              disabled={action.checking}
            >
              {action.checking ? copy.txChecking : copy.txCheckStatus}
            </button>
          ) : null}
          {tx.stage === "expired" ? (
            <>
              <button
                type="button"
                className="button primary compact"
                onClick={() => void action.retryExpired()}
                disabled={action.isBusy}
              >
                {copy.txExpiredResim}
              </button>
              {onReset ? (
                <button
                  type="button"
                  className="button dark-outline compact"
                  onClick={onReset}
                  disabled={action.isBusy}
                >
                  {resetLabel ?? copy.txNew}
                </button>
              ) : null}
            </>
          ) : null}
          {tx.stage !== "expired" && onReset && !action.isBusy ? (
            <button
              type="button"
              className="button dark-outline compact"
              onClick={onReset}
              disabled={tx.stage === "uncertain" && !!tx.hash && !action.checkingNotified}
            >
              {tx.stage === "uncertain"
                ? copy.txResetAfterCheck
                : resetLabel ?? copy.txNew}
            </button>
          ) : null}
          {showError && tx.error ? (
            <span className="error-code">{tx.error.code}</span>
          ) : null}
        </div>
      </div>

      {action.notice ? (
        <div className="notice-box" role="status" style={{ marginTop: 14, marginBottom: 0 }}>
          {action.notice}
        </div>
      ) : null}
    </div>
  );
}
