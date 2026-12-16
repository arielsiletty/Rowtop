"use client";

import { useEffect, useState } from "react";
import { ClosingArt, HeroArt, PasskeyFeatureArt, RelayFeatureArt, RpcFeatureArt } from "./Artwork";
import WalletSection from "./WalletSection";
import { COPY, type Copy } from "../lib/copy";

type Language = "id" | "en";

function scrollToId(id: string): void {
  const target = document.getElementById(id);
  if (target) {
    target.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
  }
}

export default function RowtopHome() {
  const [language, setLanguage] = useState<Language>("id");
  const [menuOpen, setMenuOpen] = useState(false);
  const copy: Copy = COPY[language];

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const goToWallet = () => {
    setMenuOpen(false);
    scrollToId("dompet");
  };

  const handleNav = (id: string) => {
    setMenuOpen(false);
    scrollToId(id);
  };

  return (
    <>
      <a className="skip" href="#konten">
        {copy.skip}
      </a>
      <header className="header">
        <a
          className="identity"
          href="#beranda"
          onClick={(event) => {
            event.preventDefault();
            setMenuOpen(false);
            scrollToId("beranda");
          }}
        >
          <strong>
            row<span>top</span>
          </strong>
          <span>{copy.brandTag}</span>
        </a>
        <nav className={menuOpen ? "open" : undefined} aria-label="Navigasi utama">
          <a
            href="#beranda"
            onClick={(event) => {
              event.preventDefault();
              handleNav("beranda");
            }}
          >
            {copy.navHome}
          </a>
          <a
            href="#cara-kerja"
            onClick={(event) => {
              event.preventDefault();
              handleNav("cara-kerja");
            }}
          >
            {copy.navHow}
          </a>
          <a
            href="#dompet"
            onClick={(event) => {
              event.preventDefault();
              handleNav("dompet");
            }}
          >
            {copy.navWallet}
          </a>
          <a
            href="#panduan"
            onClick={(event) => {
              event.preventDefault();
              handleNav("panduan");
            }}
          >
            {copy.navGuide}
          </a>
          <button
            type="button"
            className="nav-link"
            onClick={() => setLanguage(language === "id" ? "en" : "id")}
            aria-label={copy.langToggleAria}
          >
            {copy.langLabel}
          </button>
          <button type="button" className="nav-buy" onClick={goToWallet}>
            {copy.navCreate}
            <span>testnet</span>
          </button>
        </nav>
        <div className="nav-actions">
          <button
            type="button"
            className="lang-toggle"
            onClick={() => setLanguage(language === "id" ? "en" : "id")}
            aria-label={copy.langToggleAria}
          >
            {language === "id" ? "EN" : "ID"}
          </button>
          <button
            type="button"
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="primary-nav"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {copy.menuToggle}
          </button>
        </div>
      </header>

      <main id="konten">
        <section className="hero" id="beranda">
          <div className="hero-scene">
            <p className="hero-eyebrow">{copy.heroEyebrow}</p>
            <h1>
              {copy.heroTitleA}
              <span className="z-playing">{copy.heroTitleB}</span>
            </h1>
            <p className="hero-product">{copy.heroProduct}</p>
            <div className="hero-art">
              <HeroArt />
            </div>
            <div className="hero-offer">
              <p className="intro">{copy.heroIntro}</p>
              <div className="button-row">
                <button type="button" className="button primary" onClick={goToWallet}>
                  {copy.heroPrimary}
                  <span>→</span>
                </button>
                <button type="button" className="button secondary" onClick={goToWallet}>
                  {copy.heroSecondary}
                </button>
              </div>
              <div className="hero-trust">
                <span>{copy.heroTrust1}</span>
                <span>{copy.heroTrust2}</span>
                <span>{copy.heroTrust3}</span>
              </div>
            </div>
          </div>
        </section>

        <div className="wrap" aria-label="Ringkasan keamanan Rowtop">
          <div className="proof-strip">
            <div className="proof-item">
              <b>{copy.proof1}</b>
              <span>{copy.proof1Sub}</span>
            </div>
            <div className="proof-item">
              <b>{copy.proof2}</b>
              <span>{copy.proof2Sub}</span>
            </div>
            <div className="proof-item">
              <b>{copy.proof3}</b>
              <span>{copy.proof3Sub}</span>
            </div>
            <div className="proof-item">
              <b>{copy.proof4}</b>
              <span>{copy.proof4Sub}</span>
            </div>
          </div>
        </div>

        <section className="section" id="cara-kerja">
          <div className="wrap">
            <div className="section-heading">
              <h2>{copy.howHeading}</h2>
              <p>{copy.howLead}</p>
            </div>

            <div className="feature-row">
              <div className="feature-media">
                <PasskeyFeatureArt />
              </div>
              <div className="feature-copy">
                <span className="feature-index">{copy.feature1Index}</span>
                <h3>{copy.feature1Title}</h3>
                <p>{copy.feature1Body}</p>
                <button type="button" className="text-link" onClick={goToWallet}>
                  {copy.feature1Link} →
                </button>
              </div>
            </div>

            <div className="feature-row">
              <div className="feature-media">
                <RelayFeatureArt />
              </div>
              <div className="feature-copy">
                <span className="feature-index">{copy.feature2Index}</span>
                <h3>{copy.feature2Title}</h3>
                <p>{copy.feature2Body}</p>
                <button type="button" className="text-link" onClick={goToWallet}>
                  {copy.feature2Link} →
                </button>
              </div>
            </div>

            <div className="feature-row">
              <div className="feature-media">
                <RpcFeatureArt />
              </div>
              <div className="feature-copy">
                <span className="feature-index">{copy.feature3Index}</span>
                <h3>{copy.feature3Title}</h3>
                <p>{copy.feature3Body}</p>
                <button
                  type="button"
                  className="text-link"
                  onClick={() => handleNav("panduan")}
                >
                  {copy.feature3Link} →
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="section wallet-section" id="dompet">
          <div className="wrap">
            <div className="section-heading">
              <div>
                <span className="feature-index">{copy.walletHeading}</span>
                <h2>{copy.walletTitle}</h2>
              </div>
              <p>{copy.walletLead}</p>
            </div>
            <WalletSection copy={copy} language={language} />
          </div>
        </section>

        <section className="section" id="panduan">
          <div className="wrap">
            <div className="faq-section">
              <div>
                <span className="feature-index">{copy.navGuide}</span>
                <h2>{copy.faqHeading}</h2>
                <p className="card-lead" style={{ marginTop: 20 }}>
                  {copy.faqLead}
                </p>
              </div>
              <div className="faq-list">
                <details>
                  <summary>{copy.faqQ1}</summary>
                  <p>{copy.faqA1}</p>
                </details>
                <details>
                  <summary>{copy.faqQ2}</summary>
                  <p>{copy.faqA2}</p>
                </details>
                <details>
                  <summary>{copy.faqQ3}</summary>
                  <p>{copy.faqA3}</p>
                </details>
                <details>
                  <summary>{copy.faqQ4}</summary>
                  <p>{copy.faqA4}</p>
                </details>
                <details>
                  <summary>{copy.faqQ5}</summary>
                  <p>{copy.faqA5}</p>
                </details>
              </div>
            </div>
          </div>
        </section>

        <section className="wrap" aria-labelledby="closing-title">
          <div className="closing-section">
            <div className="closing-copy">
              <h2 id="closing-title">{copy.closingTitle}</h2>
              <p>{copy.closingBody}</p>
              <div className="button-row">
                <button type="button" className="button primary" onClick={goToWallet}>
                  {copy.closingPrimary}
                  <span>→</span>
                </button>
              </div>
            </div>
            <div className="closing-art">
              <ClosingArt />
            </div>
          </div>
        </section>

        <div className="lifetime-note">
          <span>{copy.footerNote}</span>
        </div>
      </main>

      <footer className="wrap">
        <a
          className="footer-brand"
          href="#beranda"
          onClick={(event) => {
            event.preventDefault();
            scrollToId("beranda");
          }}
        >
          row<span style={{ color: "var(--td-color-signature)" }}>top</span>
        </a>
        <div className="footer-links">
          <a
            href="#cara-kerja"
            onClick={(event) => {
              event.preventDefault();
              scrollToId("cara-kerja");
            }}
          >
            {copy.navHow}
          </a>
          <a
            href="#dompet"
            onClick={(event) => {
              event.preventDefault();
              scrollToId("dompet");
            }}
          >
            {copy.navWallet}
          </a>
          <a
            href="#panduan"
            onClick={(event) => {
              event.preventDefault();
              scrollToId("panduan");
            }}
          >
            {copy.footerDocs}
          </a>
        </div>
        <small>{copy.footerNote}</small>
      </footer>
    </>
  );
}
