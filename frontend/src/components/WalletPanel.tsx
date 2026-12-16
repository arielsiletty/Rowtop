"use client";

import { useState } from "react";
import type { UseWalletResult } from "../hooks/useWallet";
import type { Copy } from "../lib/copy";
import { explorerUrl, formatUsdcUnits, shortAddress, truncateHash } from "../lib/format";

interface WalletPanelProps {
  copy: Copy;
  wallet: UseWalletResult;
  disabled: boolean;
}

export default function WalletPanel({ copy, wallet, disabled }: WalletPanelProps) {
  const [copied, setCopied] = useState(false);

  const busy =
    disabled ||
    wallet.actionPhase !== "idle" ||
    wallet.status === "checking" ||
    wallet.status === "creating" ||
    wallet.status === "connecting";
  const active = wallet.active;

  const statusClass =
    wallet.status === "connected"
      ? "connected"
      : wallet.status === "unsupported"
        ? "unsupported"
        : wallet.status === "disconnected"
          ? ""
          : "connecting";
  const statusLabel =
    wallet.status === "connected"
      ? copy.walletStatusConnected
      : wallet.status === "unsupported"
        ? copy.walletStatusUnsupported
        : wallet.status === "disconnected"
          ? copy.walletStatusDisconnected
          : wallet.status === "checking"
            ? copy.walletStatusLoading
            : copy.loadingWallet;

  const copyAddress = async () => {
    if (!active) return;
    try {
      await navigator.clipboard.writeText(active.contractId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be blocked; the full address stays visible for manual copy.
    }
  };

  const stageText: Record<string, string> = {
    registering: copy.createStageRegister,
    deploying: copy.createStageSubmit,
    confirming: copy.createStageConfirm,
    activating: copy.createStageConnect,
  };

  const renderDeployStatus = () => {
    const deploy = wallet.deploy;
    if (!deploy) return null;
    if (deploy.stage in stageText) {
      return (
        <div className="notice-box" role="status" aria-live="polite">
          <strong>{copy.loadingWallet}</strong>
          {stageText[deploy.stage]}
        </div>
      );
    }
    if (deploy.stage === "confirmed") {
      if (deploy.error) {
        return (
          <div className="result-box warn" role="status">
            <strong>{copy.walletDeployConfirmedTitle}</strong>
            {copy.walletDeployConfirmedButConnect}
            <div style={{ marginTop: 8 }}>
              {deploy.error.title}: {deploy.error.message}
            </div>
            {deploy.hash ? (
              <div className="tx-hash">
                <code>{truncateHash(deploy.hash, 12, 10)}</code>
                <a
                  className="text-link"
                  href={explorerUrl(deploy.hash)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {copy.txOpenExplorer}
                </a>
              </div>
            ) : null}
          </div>
        );
      }
      return (
        <div className="result-box success" role="status">
          <strong>{copy.walletDeployConfirmedTitle}</strong>
          {copy.txCheckedConfirmed}
          {deploy.hash ? (
            <div className="tx-hash">
              <code>{truncateHash(deploy.hash, 12, 10)}</code>
              <a
                className="text-link"
                href={explorerUrl(deploy.hash)}
                target="_blank"
                rel="noreferrer"
              >
                {copy.txOpenExplorer}
              </a>
            </div>
          ) : null}
        </div>
      );
    }
    if (deploy.stage === "failed") {
      return (
        <div className="error-box" role="alert">
          <strong>{copy.walletDeployFailedTitle}</strong>
          {deploy.error ? (
            <>
              {deploy.error.title}: {deploy.error.message}
              <span className="error-code">{deploy.error.code}</span>
            </>
          ) : (
            copy.txUncertainNoHash
          )}
          {deploy.hash ? (
            <div className="tx-hash">
              <code>{truncateHash(deploy.hash, 12, 10)}</code>
              <a
                className="text-link"
                href={explorerUrl(deploy.hash)}
                target="_blank"
                rel="noreferrer"
              >
                {copy.txOpenExplorer}
              </a>
            </div>
          ) : null}
        </div>
      );
    }
    if (deploy.stage === "expired") {
      return (
        <div className="error-box uncertain" role="alert">
          <strong>{copy.walletDeployExpiredTitle}</strong>
          {deploy.error?.message ?? copy.txExpiredResim}
          <span className="error-code">{deploy.error?.code ?? "ENVELOPE_EXPIRED"}</span>
        </div>
      );
    }
    if (deploy.stage === "uncertain") {
      return (
        <div className="error-box uncertain" role="alert">
          <strong>{copy.walletDeployUncertainTitle}</strong>
          {deploy.error ? `${deploy.error.title}: ${deploy.error.message}` : copy.createStagePending}
          <span className="error-code">{deploy.error?.code ?? "RELAY_OUTCOME_UNKNOWN"}</span>
          {deploy.hash ? (
            <div className="tx-hash">
              <code>{truncateHash(deploy.hash, 12, 10)}</code>
              <a
                className="text-link"
                href={explorerUrl(deploy.hash)}
                target="_blank"
                rel="noreferrer"
              >
                {copy.txOpenExplorer}
              </a>
            </div>
          ) : null}
          {deploy.hash ? (
            <div className="tx-actions">
              <button
                type="button"
                className="button dark-outline compact"
                onClick={() => void wallet.checkDeployStatus()}
                disabled={disabled || wallet.actionPhase !== "idle"}
              >
                {copy.walletCheckDeploy}
              </button>
            </div>
          ) : null}
        </div>
      );
    }
    return null;
  };

  const unsupported =
    !wallet.configError && wallet.env && !wallet.env.supported ? wallet.env : null;

  return (
    <section className="card" aria-labelledby="wallet-panel-title">
      <div className="card-head">
        <h2 id="wallet-panel-title">{copy.walletCardTitle}</h2>
        <span className={`status-pill ${statusClass}`}>{statusLabel}</span>
      </div>

      {wallet.configError ? (
        <div className="error-box" role="alert">
          <strong>{copy.walletConfigError}</strong>
          {wallet.configError}
        </div>
      ) : null}

      {unsupported ? (
        <div className="error-box" role="alert">
          <strong>
            {unsupported.reason === "origin_mismatch"
              ? copy.walletOriginTitle
              : copy.walletUnsupportedTitle}
          </strong>
          {unsupported.reason === "origin_mismatch"
            ? copy.walletOriginBody
            : copy.walletUnsupportedBody}
        </div>
      ) : null}

      {wallet.env?.supported ? (
        <>
          {wallet.session && !active ? (
            <div className="session-banner" role="status">
              <span>{copy.walletSessionBanner}</span>
              <button
                type="button"
                className="button dark-outline compact"
                onClick={() => void wallet.restoreSession()}
                disabled={busy}
              >
                {copy.walletRestore}
              </button>
            </div>
          ) : null}

          {active ? (
            <>
              <div className="wallet-address-box">
                <span className="meta-label">{copy.walletAddress}</span>
                <div className="address-row">
                  <code>{active.contractId}</code>
                  <button type="button" className="copy-btn" onClick={() => void copyAddress()}>
                    {copied ? copy.walletCopied : copy.walletCopy}
                  </button>
                </div>
                <div style={{ marginTop: 10 }}>
                  <span className="meta-label">{copy.walletKeyId}</span>
                  <code className="mono">{shortAddress(active.keyId, 12, 8)}</code>
                </div>
              </div>

              <div className="wallet-address-box">
                <span className="meta-label">{copy.walletBalance}</span>
                <div className="balance-row">
                  <div>
                    {wallet.balanceStatus === "loading" ? (
                      <span className="card-lead">{copy.walletBalanceLoading}</span>
                    ) : wallet.balanceStatus === "error" ? (
                      <span className="card-lead">{copy.walletBalanceError}</span>
                    ) : (
                      <>
                        <span className="balance-value">
                          {wallet.balance !== null
                            ? formatUsdcUnits(wallet.balance, 7)
                            : "-"}
                        </span>
                        <span className="balance-unit">USDC</span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    className="copy-btn"
                    onClick={wallet.refreshBalance}
                    disabled={wallet.balanceStatus === "loading"}
                  >
                    {copy.walletRefreshBalance}
                  </button>
                </div>
              </div>

              <div className="button-row left">
                <button
                  type="button"
                  className="button secondary compact"
                  onClick={() => void wallet.create()}
                  disabled={busy}
                >
                  {copy.walletCreateAnother}
                </button>
                <button
                  type="button"
                  className="button danger compact"
                  onClick={() => void wallet.disconnect()}
                  disabled={busy}
                >
                  {copy.walletDisconnect}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="card-lead">{copy.walletLead}</p>
              <div className="button-row left">
                <button
                  type="button"
                  className="button primary compact"
                  onClick={() => void wallet.create()}
                  disabled={busy}
                >
                  {wallet.status === "creating" ? copy.loadingWallet : copy.walletCreate}
                  <span>→</span>
                </button>
                <button
                  type="button"
                  className="button secondary compact"
                  onClick={() => void wallet.connect()}
                  disabled={busy}
                >
                  {copy.walletConnect}
                </button>
              </div>
            </>
          )}

          {renderDeployStatus()}

          {wallet.notice && !wallet.error ? (
            <div className="result-box success" role="status">
              {wallet.notice}
            </div>
          ) : null}

          {wallet.error && !(wallet.deploy && wallet.deploy.error) ? (
            <div
              className={`error-box ${wallet.error.kind === "pending" ? "uncertain" : ""}`}
              role="alert"
            >
              <strong>{wallet.error.title}</strong>
              {wallet.error.message}
              <span className="error-code">{wallet.error.code}</span>
              <div className="tx-actions">
                <button type="button" className="copy-btn" onClick={wallet.clearError}>
                  {copy.dismiss}
                </button>
              </div>
            </div>
          ) : null}

          <p className="public-note">{copy.walletPublicNote}</p>

          <div style={{ marginTop: 20 }}>
            <span className="meta-label">{copy.walletStoredTitle}</span>
            {wallet.stored.length === 0 ? (
              <p className="stored-empty">{copy.walletStoredEmpty}</p>
            ) : (
              <ul className="stored-list">
                {wallet.stored.map((item) => {
                  const isActive = active?.keyId === item.keyId;
                  return (
                    <li
                      key={item.keyId}
                      className={`stored-item ${isActive ? "active" : ""}`}
                    >
                      <div className="stored-meta">
                        <b>{item.nickname ?? copy.walletCardTitle}</b>
                        <code>{shortAddress(item.contractId, 10, 8)}</code>
                      </div>
                      {isActive ? (
                        <span className="badge confirmed">{copy.walletStoredActive}</span>
                      ) : (
                        <button
                          type="button"
                          className="button dark-outline compact"
                          onClick={() => void wallet.connect(item.keyId)}
                          disabled={busy}
                        >
                          {active ? copy.walletSwitch : copy.walletActivate}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      ) : null}

      {wallet.status === "checking" ? (
        <p className="card-lead" role="status">
          {copy.walletStatusLoading}
        </p>
      ) : null}
    </section>
  );
}
