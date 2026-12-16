"use client";

import { useLanguage } from "./LanguageProvider";
import WalletSection from "./WalletSection";

export default function WalletPage() {
  const { copy, language } = useLanguage();

  return (
    <main id="konten">
      <section className="page-hero" id="dompet">
        <div className="wrap">
          <span className="feature-index">{copy.walletHeading}</span>
          <h1>{copy.walletTitle}</h1>
          <p className="page-hero-lead">{copy.walletLead}</p>
        </div>
      </section>

      <section className="section wallet-section">
        <div className="wrap">
          <WalletSection copy={copy} language={language} />
        </div>
      </section>
    </main>
  );
}
