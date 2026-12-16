"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { COPY, type Copy } from "../lib/copy";

export type Language = "id" | "en";

interface LanguageContextValue {
  language: Language;
  copy: Copy;
  toggleLanguage: () => void;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);
const LANGUAGE_KEY = "rowtop.lang.v1";

export default function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>("id");
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(LANGUAGE_KEY);
      if (saved === "id" || saved === "en") setLanguage(saved);
    } catch {
      // Ignore storage errors; default language remains Indonesian.
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    document.documentElement.lang = language;
    try {
      window.localStorage.setItem(LANGUAGE_KEY, language);
    } catch {
      // Ignore storage errors; language still applies for this page view.
    }
  }, [hydrated, language]);

  const toggleLanguage = () => {
    setLanguage((current) => (current === "id" ? "en" : "id"));
  };

  return (
    <LanguageContext.Provider
      value={{ language, copy: COPY[language], toggleLanguage }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const value = useContext(LanguageContext);
  if (!value) throw new Error("useLanguage must be used inside LanguageProvider");
  return value;
}
