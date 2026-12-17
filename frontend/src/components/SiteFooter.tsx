"use client";

import Link from "next/link";
import { useLanguage } from "./LanguageProvider";

export default function SiteFooter() {
  const { copy } = useLanguage();

  return (
    <footer className="wrap">
      <Link className="footer-brand" href="/">
        <img
          className="brand-logo footer-logo"
          src="/assets/rowtop-logo.png"
          alt=""
          width={34}
          height={33}
        />
        <span className="footer-wordmark">
          row<span className="brand-accent">top</span>
        </span>
      </Link>
      <div className="footer-links">
        <Link href="/cara-kerja">{copy.navHow}</Link>
        <Link href="/dompet">{copy.navWallet}</Link>
        <Link href="/panduan">{copy.footerDocs}</Link>
      </div>
      <small>{copy.footerNote}</small>
    </footer>
  );
}
