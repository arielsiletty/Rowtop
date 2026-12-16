import type { Metadata } from "next";
import HomePage from "@/components/HomePage";

export const metadata: Metadata = {
  title: "Rowtop: Pinjaman gram dengan dompet passkey",
  description:
    "Catat pinjaman dalam gram emas dan selesaikan cicilan dengan USDC testnet memakai dompet passkey tanpa ekstensi atau seed phrase.",
};

export default function Page() {
  return <HomePage />;
}
