import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Rowtop — Pinjaman gram dengan dompet passkey",
  description:
    "Rowtop mencatat pinjaman pribadi dalam gram emas dan menyelesaikan cicilan dengan USDC testnet memakai dompet passkey.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f8f8f2",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
