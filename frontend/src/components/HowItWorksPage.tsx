"use client";

import Link from "next/link";
import {
  HeroArt,
  PasskeyFeatureArt,
  RelayFeatureArt,
  RpcFeatureArt,
} from "./Artwork";
import { useLanguage } from "./LanguageProvider";

export default function HowItWorksPage() {
  const { copy } = useLanguage();

  return (
    <main id="konten">
      <section className="page-hero" id="cara-kerja">
        <div className="wrap">
          <span className="feature-index">{copy.navHow}</span>
          <h1>{copy.howHeading}</h1>
          <p className="page-hero-lead">{copy.howLead}</p>
          <div className="page-hero-art">
            <HeroArt />
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="feature-row">
            <div className="feature-media">
              <PasskeyFeatureArt />
            </div>
            <div className="feature-copy">
              <span className="feature-index">{copy.feature1Index}</span>
              <h2>{copy.feature1Title}</h2>
              <p>{copy.feature1Body}</p>
              <Link className="text-link" href="/dompet">
                {copy.feature1Link} →
              </Link>
            </div>
          </div>

          <div className="feature-row">
            <div className="feature-media">
              <RelayFeatureArt />
            </div>
            <div className="feature-copy">
              <span className="feature-index">{copy.feature2Index}</span>
              <h2>{copy.feature2Title}</h2>
              <p>{copy.feature2Body}</p>
              <Link className="text-link" href="/dompet">
                {copy.feature2Link} →
              </Link>
            </div>
          </div>

          <div className="feature-row">
            <div className="feature-media">
              <RpcFeatureArt />
            </div>
            <div className="feature-copy">
              <span className="feature-index">{copy.feature3Index}</span>
              <h2>{copy.feature3Title}</h2>
              <p>{copy.feature3Body}</p>
              <Link className="text-link" href="/panduan">
                {copy.feature3Link} →
              </Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
