"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useLanguage } from "./LanguageProvider";

export default function SiteHeader() {
  const { copy, language, toggleLanguage } = useLanguage();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  const links = [
    { href: "/", label: copy.navHome },
    { href: "/cara-kerja", label: copy.navHow },
    { href: "/dompet", label: copy.navWallet },
    { href: "/panduan", label: copy.navGuide },
  ];

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <>
      <a className="skip" href="#konten">
        {copy.skip}
      </a>
      <header className="header">
        <Link className="identity" href="/" onClick={() => setMenuOpen(false)}>
          <img
            className="brand-logo"
            src="/assets/rowtop-logo.png"
            alt=""
            width={44}
            height={43}
          />
          <span className="identity-text">
            <strong>
              row<span>top</span>
            </strong>
            <span>{copy.brandTag}</span>
          </span>
        </Link>
        <nav
          id="primary-nav"
          className={menuOpen ? "open" : undefined}
          aria-label="Navigasi utama"
        >
          {links.map((link) => {
            const active = isActive(link.href);
            return (
              <Link
                key={link.href}
                href={link.href}
                className={active ? "active" : undefined}
                aria-current={active ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                {link.label}
              </Link>
            );
          })}
          <button
            type="button"
            className="nav-link"
            onClick={toggleLanguage}
            aria-label={copy.langToggleAria}
          >
            {copy.langLabel}
          </button>
          <Link
            className="nav-buy"
            href="/dompet"
            onClick={() => setMenuOpen(false)}
          >
            {copy.navCreate}
            <span>testnet</span>
          </Link>
        </nav>
        <div className="nav-actions">
          <button
            type="button"
            className="lang-toggle"
            onClick={toggleLanguage}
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
    </>
  );
}
