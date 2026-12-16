"use client";

import { useLanguage } from "./LanguageProvider";

export default function GuidePage() {
  const { copy } = useLanguage();

  return (
    <main id="konten">
      <section className="page-hero" id="panduan">
        <div className="wrap">
          <span className="feature-index">{copy.navGuide}</span>
          <h1>{copy.faqHeading}</h1>
          <p className="page-hero-lead">{copy.faqLead}</p>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="faq-section">
            <div>
              <span className="feature-index">{copy.navGuide}</span>
              <h2>{copy.howTryTwoTitle}</h2>
              <p className="card-lead" style={{ marginTop: 20 }}>
                {copy.howTryTwoBody}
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
    </main>
  );
}
