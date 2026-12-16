import type { Metadata } from "next";
import LoanDetailPage from "@/components/LoanDetailPage";

export const metadata: Metadata = {
  title: "Detail pinjaman | Rowtop",
  description:
    "Baca detail pinjaman gram langsung dari kontrak Rowtop di Stellar testnet dan jalankan tindakan sesuai peran dompet.",
};

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <LoanDetailPage loanIdParam={id} />;
}
