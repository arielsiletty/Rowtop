"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useLanguage } from "./LanguageProvider";
import LoanTxPanel from "./LoanTxPanel";
import { useLoanAction } from "../hooks/useLoanAction";
import { useWallet } from "../hooks/useWallet";
import { getPublicConfig } from "../lib/config";
import { formatUsdcUnits } from "../lib/format";
import { LOAN_COPY } from "../lib/loan-copy";
import {
  fetchGoldPrice,
  isValidContractAddress,
  type GoldPriceState,
} from "../lib/rowtop/client";
import { describePriceStatus } from "../lib/rowtop/errors";
import {
  UG_PER_GRAM,
  formatGrams,
  localTimeZoneLabel,
  parseGramsInput,
  parseLocalDateTimeInput,
  toLocalDateTimeInputValue,
  ugToUsdcCeil,
} from "../lib/rowtop/grams";
import { rememberLoanId } from "../lib/rowtop/index";

type FieldErrors = Partial<Record<"borrower" | "grams" | "due", string>>;

export default function LoanProposalPage() {
  const { copy, language } = useLanguage();
  const proposalCopy = LOAN_COPY[language].proposal;
  const wallet = useWallet(language);
  const [borrower, setBorrower] = useState("");
  const [grams, setGrams] = useState("");
  const [dueInput, setDueInput] = useState("");
  const [zoneLabel, setZoneLabel] = useState("local");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [price, setPrice] = useState<GoldPriceState | null>(null);
  const [priceLoading, setPriceLoading] = useState(true);
  const [priceNonce, setPriceNonce] = useState(0);
  const [detailLink, setDetailLink] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const action = useLoanAction({
    active: wallet.active,
    language,
  });

  useEffect(() => {
    setZoneLabel(localTimeZoneLabel());
    setDueInput((current) => {
      if (current) return current;
      const next = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      next.setMinutes(Math.ceil(next.getMinutes() / 5) * 5, 0, 0);
      return toLocalDateTimeInputValue(next);
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setPriceLoading(true);
    fetchGoldPrice()
      .then((state) => {
        if (cancelled) return;
        setPrice(state);
        setPriceLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setPrice({ status: "unavailable" });
        setPriceLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [priceNonce]);

  useEffect(() => {
    if (action.tx.stage !== "confirmed" || action.proposedLoanId === null) return;
    const id = action.proposedLoanId;
    rememberLoanId(id);
    let origin: string;
    try {
      origin = getPublicConfig().appOrigin;
    } catch {
      origin = "";
    }
    if (typeof window !== "undefined" && !origin) origin = window.location.origin;
    setDetailLink(`${origin}/pinjaman/${id.toString()}`);
  }, [action.tx.stage, action.proposedLoanId]);

  const parsedGrams = useMemo(() => {
    if (!grams.trim()) return null;
    return parseGramsInput(grams);
  }, [grams]);

  const estimate = useMemo(() => {
    if (!parsedGrams?.ok || price?.status !== "fresh") return null;
    try {
      return ugToUsdcCeil(parsedGrams.ug, price.price, price.decimals);
    } catch {
      return null;
    }
  }, [parsedGrams, price]);

  const perGramEstimate = useMemo(() => {
    if (price?.status !== "fresh") return null;
    try {
      return ugToUsdcCeil(UG_PER_GRAM, price.price, price.decimals);
    } catch {
      return null;
    }
  }, [price]);

  const priceUnavailableCopy =
    price && price.status !== "fresh" ? describePriceStatus(price.status, language) : null;

  const editable =
    Boolean(wallet.active) &&
    !action.isBusy &&
    !action.isLocked &&
    action.tx.stage === "idle";

  const validate = (): {
    errors: FieldErrors;
    borrowerValue?: string;
    principalUg?: bigint;
    dueTs?: bigint;
  } => {
    const errors: FieldErrors = {};
    const borrowerValue = borrower.trim();
    if (!borrowerValue) {
      errors.borrower = proposalCopy.errors.borrowerRequired;
    } else if (!isValidContractAddress(borrowerValue)) {
      errors.borrower = proposalCopy.errors.borrowerInvalid;
    } else if (wallet.active && borrowerValue === wallet.active.contractId) {
      errors.borrower = proposalCopy.errors.borrowerSame;
    }

    let principalUg: bigint | undefined;
    if (!grams.trim()) {
      errors.grams = proposalCopy.errors.gramsRequired;
    } else {
      const parsed = parseGramsInput(grams);
      if (!parsed.ok) {
        errors.grams =
          parsed.reason === "too_small"
            ? proposalCopy.errors.gramsTooSmall
            : parsed.reason === "too_large"
              ? proposalCopy.errors.gramsTooLarge
              : proposalCopy.errors.gramsFormat;
      } else {
        principalUg = parsed.ug;
      }
    }

    let dueTs: bigint | undefined;
    if (!dueInput.trim()) {
      errors.due = proposalCopy.errors.dueRequired;
    } else {
      const parsed = parseLocalDateTimeInput(dueInput);
      if (!parsed) {
        errors.due = proposalCopy.errors.dueInvalid;
      } else if (parsed.unixSeconds <= BigInt(Math.floor(Date.now() / 1000))) {
        errors.due = proposalCopy.errors.duePast;
      } else {
        dueTs = parsed.unixSeconds;
      }
    }
    return { errors, borrowerValue, principalUg, dueTs };
  };

  const submit = async () => {
    if (!wallet.active || !editable) return;
    const { errors, borrowerValue, principalUg, dueTs } = validate();
    setFieldErrors(errors);
    if (errors.borrower || errors.grams || errors.due) return;
    if (borrowerValue === undefined || principalUg === undefined || dueTs === undefined) return;
    await action.run({
      type: "propose",
      lender: wallet.active.contractId,
      borrower: borrowerValue,
      principalUg,
      dueTs,
    });
  };

  const resetAction = () => {
    const wasConfirmed = action.tx.stage === "confirmed";
    action.reset(action.tx.stage === "uncertain");
    if (wasConfirmed) {
      setDetailLink(null);
      setCopiedLink(false);
      setBorrower("");
      setGrams("");
      setFieldErrors({});
    }
  };

  const copyLink = async () => {
    if (!detailLink) return;
    try {
      await navigator.clipboard.writeText(detailLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard may be blocked; the link remains visible for manual copy.
    }
  };

  const confirm = action.tx.stage === "confirmed";
  const proposalStillAllowed = price && price.status !== "fresh";

  return (
    <main id="konten">
      <section className="page-hero">
        <div className="wrap">
          <span className="feature-index">{proposalCopy.eyebrow}</span>
          <h1>{proposalCopy.title}</h1>
          <p className="page-hero-lead">{proposalCopy.lead}</p>
        </div>
      </section>

      <section className="section loan-section">
        <div className="wrap">
          <div className="loan-detail-layout">
            <div className="column-stack">
              <div className="card">
                <div className="card-head">
                  <h2>{proposalCopy.title}</h2>
                  <Link className="text-link" href="/#pinjaman">
                    {LOAN_COPY[language].detail.backHome}
                  </Link>
                </div>

                {wallet.status === "checking" ? (
                  <p className="card-lead" role="status">
                    {copy.loadingWallet}
                  </p>
                ) : wallet.configError ? (
                  <div className="error-box" role="alert">
                    <strong>{copy.walletConfigError}</strong>
                    {wallet.configError}
                  </div>
                ) : !wallet.active ? (
                  <>
                    {wallet.session ? (
                      <div className="session-banner" role="status">
                        <span>{copy.walletSessionBanner}</span>
                        <button
                          type="button"
                          className="button dark-outline compact"
                          onClick={() => void wallet.restoreSession()}
                          disabled={
                            wallet.actionPhase === "restoring" ||
                            wallet.status === "connecting"
                          }
                        >
                          {copy.walletRestore}
                        </button>
                      </div>
                    ) : null}
                    <div className="notice-box" role="status">
                      <strong>{proposalCopy.needWalletTitle}</strong>
                      {proposalCopy.needWalletBody}
                      <div className="tx-actions">
                        <Link className="button primary compact" href="/dompet">
                          {proposalCopy.goWallet}
                          <span>→</span>
                        </Link>
                      </div>
                    </div>
                    <div className="notice-box" role="status">
                      <strong>{proposalCopy.borrowerHelpTitle}</strong>
                      {proposalCopy.borrowerHelpBody}
                      <div className="tx-actions">
                        <Link className="button secondary compact" href="/dompet">
                          {proposalCopy.borrowerHelpLink}
                        </Link>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="wallet-address-box">
                      <span className="meta-label">{LOAN_COPY[language].dashboard.activeWallet}</span>
                      <code className="mono">{wallet.active.contractId}</code>
                    </div>

                    {confirm && detailLink ? (
                      <div className="result-box success" role="status">
                        <strong>{proposalCopy.successTitle}</strong>
                        {proposalCopy.successBody}
                        <div className="address-row" style={{ marginTop: 12 }}>
                          <code className="mono">{detailLink}</code>
                          <button
                            type="button"
                            className="copy-btn"
                            onClick={() => void copyLink()}
                          >
                            {copiedLink ? proposalCopy.copiedLink : proposalCopy.copyLink}
                          </button>
                        </div>
                        <p className="public-note" style={{ marginTop: 10 }}>
                          {proposalCopy.linkNote}
                        </p>
                        <div className="tx-actions">
                          <Link className="button primary compact" href={`/pinjaman/${action.proposedLoanId?.toString()}`}>
                            {proposalCopy.openDetail}
                            <span>→</span>
                          </Link>
                        </div>
                      </div>
                    ) : null}

                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void submit();
                      }}
                      noValidate
                    >
                      <div className="field">
                        <label htmlFor="proposal-borrower">{proposalCopy.borrowerLabel}</label>
                        <input
                          id="proposal-borrower"
                          name="borrower"
                          type="text"
                          inputMode="text"
                          autoComplete="off"
                          spellCheck={false}
                          placeholder={proposalCopy.borrowerPlaceholder}
                          value={borrower}
                          onChange={(event) => {
                            setBorrower(event.target.value);
                            setFieldErrors((current) => ({ ...current, borrower: undefined }));
                          }}
                          disabled={!editable}
                          aria-invalid={fieldErrors.borrower ? "true" : undefined}
                          aria-describedby={
                            fieldErrors.borrower ? "proposal-borrower-error" : "proposal-borrower-hint"
                          }
                        />
                        {fieldErrors.borrower ? (
                          <span id="proposal-borrower-error" className="field-error" role="alert">
                            {fieldErrors.borrower}
                          </span>
                        ) : (
                          <span id="proposal-borrower-hint" className="field-hint">
                            {proposalCopy.borrowerHint}
                          </span>
                        )}
                      </div>

                      <div className="field">
                        <label htmlFor="proposal-grams">{proposalCopy.gramsLabel}</label>
                        <input
                          id="proposal-grams"
                          name="grams"
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder={proposalCopy.gramsPlaceholder}
                          value={grams}
                          onChange={(event) => {
                            setGrams(event.target.value);
                            setFieldErrors((current) => ({ ...current, grams: undefined }));
                          }}
                          disabled={!editable}
                          aria-invalid={fieldErrors.grams ? "true" : undefined}
                          aria-describedby={
                            fieldErrors.grams ? "proposal-grams-error" : "proposal-grams-hint"
                          }
                        />
                        {fieldErrors.grams ? (
                          <span id="proposal-grams-error" className="field-error" role="alert">
                            {fieldErrors.grams}
                          </span>
                        ) : (
                          <span id="proposal-grams-hint" className="field-hint">
                            {proposalCopy.gramsHint}
                            {parsedGrams?.ok ? ` · ${formatGrams(parsedGrams.ug)} g` : ""}
                          </span>
                        )}
                      </div>

                      <div className="field">
                        <label htmlFor="proposal-due">{proposalCopy.dueLabel}</label>
                        <input
                          id="proposal-due"
                          name="due"
                          type="datetime-local"
                          value={dueInput}
                          onChange={(event) => {
                            setDueInput(event.target.value);
                            setFieldErrors((current) => ({ ...current, due: undefined }));
                          }}
                          disabled={!editable}
                          aria-invalid={fieldErrors.due ? "true" : undefined}
                          aria-describedby={
                            fieldErrors.due ? "proposal-due-error" : "proposal-due-hint"
                          }
                        />
                        {fieldErrors.due ? (
                          <span id="proposal-due-error" className="field-error" role="alert">
                            {fieldErrors.due}
                          </span>
                        ) : (
                          <span id="proposal-due-hint" className="field-hint">
                            {proposalCopy.dueHintPrefix}: {zoneLabel}. {proposalCopy.dueNote}
                          </span>
                        )}
                      </div>

                      <div className="loan-help-box">
                        <strong>{proposalCopy.borrowerHelpTitle}</strong>
                        <p>{proposalCopy.borrowerHelpBody}</p>
                        <Link className="text-link" href="/dompet">
                          {proposalCopy.borrowerHelpLink} →
                        </Link>
                      </div>

                      <div className="button-row left">
                        <button
                          type="submit"
                          className="button primary compact"
                          disabled={!editable}
                        >
                          {action.isBusy ? proposalCopy.submitBusy : proposalCopy.submit}
                          <span>→</span>
                        </button>
                      </div>
                    </form>
                  </>
                )}
              </div>

              {action.tx.stage !== "idle" ? (
                <div className="card">
                  <LoanTxPanel
                    copy={copy}
                    language={language}
                    action={action}
                    successTitle={proposalCopy.successTitle}
                    successBody={proposalCopy.successBody}
                    onReset={resetAction}
                    resetLabel={
                      action.tx.stage === "confirmed"
                        ? proposalCopy.resetNew
                        : copy.txNew
                    }
                  />
                </div>
              ) : null}
            </div>

            <aside className="column-stack">
              <div className="card">
                <div className="card-head">
                  <h2>{proposalCopy.priceTitle}</h2>
                  <button
                    type="button"
                    className="copy-btn"
                    onClick={() => setPriceNonce((value) => value + 1)}
                    disabled={priceLoading}
                  >
                    {proposalCopy.refreshPrice}
                  </button>
                </div>
                {priceLoading && !price ? (
                  <p className="card-lead" role="status">
                    {proposalCopy.priceLoading}
                  </p>
                ) : price?.status === "fresh" ? (
                  <>
                    <p className="loan-price-value">
                      {perGramEstimate !== null
                        ? `${formatUsdcUnits(perGramEstimate, 7)} USDC`
                        : "-"}
                      <span className="balance-unit">/ g</span>
                    </p>
                    <p className="field-hint">
                      {proposalCopy.priceFreshLabel} · {proposalCopy.priceAgePrefix}{" "}
                      {price.ageSeconds.toString()} {proposalCopy.priceAgeUnit}
                    </p>
                  </>
                ) : priceUnavailableCopy ? (
                  <div className="notice-box" role="status">
                    <strong>{priceUnavailableCopy.title}</strong>
                    {priceUnavailableCopy.message} {priceUnavailableCopy.nextStep}
                  </div>
                ) : null}

                <div className="loan-estimate-box">
                  <span className="meta-label">{proposalCopy.estimateLabel}</span>
                  {estimate !== null && parsedGrams?.ok ? (
                    <>
                      <p className="loan-price-value">
                        {formatUsdcUnits(estimate, 7)}
                        <span className="balance-unit">USDC</span>
                      </p>
                      <p className="field-hint">
                        {formatGrams(parsedGrams.ug)} g · {proposalCopy.estimateLabel}
                      </p>
                    </>
                  ) : (
                    <p className="field-hint">
                      {!parsedGrams?.ok
                        ? proposalCopy.estimateNeedInput
                        : proposalCopy.estimateUnavailable}
                    </p>
                  )}
                </div>

                {proposalStillAllowed ? (
                  <div className="notice-box" role="status">
                    {proposalCopy.proposalStillAllowed}
                  </div>
                ) : null}
              </div>

              {parsedGrams?.ok ? (
                <div className="card">
                  <span className="meta-label">{proposalCopy.gramsLabel}</span>
                  <p className="loan-price-value">{formatGrams(parsedGrams.ug)} g</p>
                  <p className="field-hint">{proposalCopy.gramsHint}</p>
                </div>
              ) : null}
            </aside>
          </div>
        </div>
      </section>
    </main>
  );
}
