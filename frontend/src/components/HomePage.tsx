"use client";

import Link from "next/link";
import { ClosingArt } from "./Artwork";
import { useLanguage } from "./LanguageProvider";
import LoansSection from "./LoansSection";

export default function HomePage() {
  const { copy } = useLanguage();

  return (
    <main id="konten">
      <section className="hero" id="beranda">
        <div className="hero-scene">
          <img
            className="hero-mark"
            src="/assets/rowtop-logo.png"
            alt=""
            width={92}
            height={89}
            fetchPriority="high"
          />
          <p className="hero-eyebrow">{copy.heroEyebrow}</p>
          <h1>
            {copy.heroTitleA}
            <span className="z-playing">{copy.heroTitleB}</span>
          </h1>
          <p className="hero-product">{copy.heroProduct}</p>
          <div className="hero-art landing-hands">
            <img
              src="/assets/handz-hero-1440.webp"
              srcSet="/assets/handz-hero-720.webp 720w, /assets/handz-hero-1440.webp 1440w"
              sizes="(max-width: 760px) 100vw, (max-width: 1280px) 100vw, 1180px"
              width={1430}
              height={701}
              alt={copy.heroArtAlt}
              fetchPriority="high"
            />
          </div>
          <div className="hero-offer">
            <p className="intro">{copy.heroIntro}</p>
            <div className="button-row">
              <Link className="button primary" href="/dompet">
                {copy.heroPrimary}
                <span>→</span>
              </Link>
              <Link className="button secondary" href="/dompet">
                {copy.heroSecondary}
              </Link>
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

      <LoansSection />

      <section className="wrap" aria-labelledby="closing-title">
        <div className="closing-section">
          <div className="closing-copy">
            <h2 id="closing-title">{copy.closingTitle}</h2>
            <p>{copy.closingBody}</p>
            <div className="button-row">
              <Link className="button primary" href="/dompet">
                {copy.closingPrimary}
                <span>→</span>
              </Link>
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
  );
}
