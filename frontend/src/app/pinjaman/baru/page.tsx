import type { Metadata } from "next";
import LoanProposalPage from "@/components/LoanProposalPage";

export const metadata: Metadata = {
  title: "Ajukan pinjaman gram | Rowtop",
  description:
    "Ajukan pinjaman gram emas testnet dengan alamat dompet passkey peminjam dan estimasi USDC saat harga tersedia.",
};

export default function Page() {
  return <LoanProposalPage />;
}
