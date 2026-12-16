"use client";

import { useState } from "react";
import type { UseTxFlowResult } from "../hooks/useTxFlow";
import type { UseWalletResult } from "../hooks/useWallet";
import type { Copy } from "../lib/copy";
import {
  explorerUrl,
  isLikelyContractId,
  parseUsdcToStroops,
  truncateHash,
} from "../lib/format";
import { describeTxStage } from "../lib/passkey/tx-machine";

interface TransferPanelProps {
  copy: Copy;
  language: "id" | "en";
  wallet: UseWalletResult;
  txFlow: UseTxFlowResult;
}

export default function TransferPanel({
  copy,
  language,
  wallet,
  txFlow,
}: TransferPanelProps) {
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("1");
  const [recipientError, setRecipientError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);

  const { tx } = txFlow;
  const stageCopy = describeTxStage(tx.stage, language);
  const editable =
    !txFlow.isBusy &&
    !txFlow.isLocked &&
    wallet.actionPhase === "idle" &&
    wallet.status !== "creating" &&
    wallet.status !== "connecting";
  const canStart =
    Boolean(wallet.active) &&
    editable &&
    tx.stage === "idle" &&
    wallet.actionPhase === "idle";

  const submitLabel =
    tx.stage === "simulating"
      ? copy.txSimulating
      : tx.stage === "awaiting_signature"
        ? copy.txWaitSign
        : tx.stage === "submitting"
          ? copy.txSubmitBusy
          : copy.txSubmit;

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
        : tx.stage === "uncertain"
          ? 3
          : tx.stage === "failed"
            ? 3
            : -1;

  const validateAndStart = async () => {
    setRecipientError(null);
    setAmountError(null);
    txFlow.clearFormError();
    if (!wallet.active) return;
    const normalizedRecipient = recipient.trim();
    if (!isLikelyContractId(normalizedRecipient)) {
      setRecipientError(copy.txFillRecipient);
      return;
    }
    if (normalizedRecipient === wallet.active.contractId) {
      setRecipientError(copy.txFillRecipient);
      return;
    }
    let stroops: bigint;
    try {
      stroops = parseUsdcToStroops(amount);
    } catch {
      setAmountError(copy.txFillAmount);
      return;
    }
    await txFlow.startTransfer({
      recipient: normalizedRecipient,
      amountStroops: stroops,
    });
  };

  const showErrorDetail =
    tx.error &&
    (tx.stage === "failed" ||
      tx.stage === "rejected" ||
      tx.stage === "uncertain" ||
      tx.stage === "expired");
  const statusTitle = showErrorDetail && tx.error ? tx.error.title : stageCopy.label;
  const statusDetail = showErrorDetail && tx.error ? tx.error.message : stageCopy.detail;

  return (
    <section className="card" aria-labelledby="transfer-panel-title">
      <div className="card-head">
        <h2 id="transfer-panel-title">{copy.txCardTitle}</h2>
        <span className="status-pill">{stageCopy.label}</span>
      </div>
      <p className="card-lead">{copy.txCardLead}</p>

      {wallet.configError ? (
        <div className="error-box" role="alert">
          <strong>{copy.walletConfigError}</strong>
        </div>
      ) : wallet.env && !wallet.env.supported ? (
        <div className="error-box" role="alert">
          <strong>{copy.walletUnsupportedTitle}</strong>
          {wallet.env.reason === "origin_mismatch"
            ? copy.walletOriginBody
            : copy.walletUnsupportedBody}
        </div>
      ) : null}

      {!wallet.active ? (
        <div className="notice-box" role="status">
          {copy.txNeedWallet}
        </div>
      ) : null}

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

      {txFlow.formError ? (
        <div className="error-box" role="alert">
          <strong>{txFlow.formError.title}</strong>
          {txFlow.formError.message}
          <span className="error-code">{txFlow.formError.code}</span>
        </div>
      ) : null}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void validateAndStart();
        }}
        noValidate
      >
        <div className="field">
          <label htmlFor="tx-recipient">{copy.txRecipientLabel}</label>
          <input
            id="tx-recipient"
            name="recipient"
            type="text"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            placeholder={copy.txRecipientPlaceholder}
            value={recipient}
            onChange={(event) => {
              setRecipient(event.target.value);
              setRecipientError(null);
              txFlow.clearFormError();
            }}
            disabled={!editable}
            aria-invalid={recipientError ? "true" : undefined}
          />
          {recipientError ? <span className="field-error">{recipientError}</span> : null}
        </div>

        <div className="field">
          <label htmlFor="tx-amount">{copy.txAmountLabel}</label>
          <input
            id="tx-amount"
            name="amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.01"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value);
              setAmountError(null);
              txFlow.clearFormError();
            }}
            disabled={!editable}
            aria-invalid={amountError ? "true" : undefined}
          />
          {amountError ? (
            <span className="field-error">{amountError}</span>
          ) : (
            <span className="field-hint">{copy.txAmountHint}</span>
          )}
        </div>

        <div className="button-row left">
          <button
            type="submit"
            className="button primary compact"
            disabled={!canStart || !recipient || !amount}
          >
            {submitLabel}
            <span>→</span>
          </button>
        </div>
        {txFlow.isLocked ? (
          <p className="field-hint" style={{ marginTop: 10 }}>
            {copy.txLockedPending}
          </p>
        ) : null}
      </form>

      <div className="tx-status" data-tone={stageCopy.tone} style={{ marginTop: 20 }}>
        <div className="tx-status-head">
          <strong>{statusTitle}</strong>
          {tx.stage === "idle" ? (
            <span className="meta-label" style={{ marginBottom: 0 }}>
              {copy.txStatusTitle}
            </span>
          ) : null}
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
              onClick={() => void txFlow.checkStatus()}
              disabled={txFlow.checking}
            >
              {txFlow.checking ? copy.txChecking : copy.txCheckStatus}
            </button>
          ) : null}
          {tx.stage === "expired" ? (
            <>
              <button
                type="button"
                className="button primary compact"
                onClick={() => void validateAndStart()}
                disabled={!wallet.active || txFlow.isBusy}
              >
                {copy.txExpiredResim}
              </button>
              <button
                type="button"
                className="button dark-outline compact"
                onClick={() => txFlow.reset()}
                disabled={txFlow.isBusy}
              >
                {copy.txNew}
              </button>
            </>
          ) : null}
          {tx.stage === "confirmed" ||
          tx.stage === "failed" ||
          tx.stage === "rejected" ? (
            <button
              type="button"
              className="button dark-outline compact"
              onClick={() => txFlow.reset()}
              disabled={txFlow.isBusy}
            >
              {copy.txNew}
            </button>
          ) : null}
          {tx.stage === "uncertain" && (!tx.hash || txFlow.checkedUncertain) ? (
            <button
              type="button"
              className="button dark-outline compact"
              onClick={() => txFlow.reset(true)}
              disabled={txFlow.isBusy}
            >
              {copy.txResetAfterCheck}
            </button>
          ) : null}
          {showErrorDetail && tx.error ? (
            <span className="error-code">{tx.error.code}</span>
          ) : null}
        </div>
      </div>

      {txFlow.notice ? (
        <div className="notice-box" role="status" style={{ marginTop: 14, marginBottom: 0 }}>
          {txFlow.notice}
        </div>
      ) : null}

      <p className="public-note">{copy.txHistoryNote}</p>
    </section>
  );
}
