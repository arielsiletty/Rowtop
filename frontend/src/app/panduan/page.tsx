import type { Metadata } from "next";
import GuidePage from "@/components/GuidePage";

export const metadata: Metadata = {
  title: "Panduan | Rowtop",
  description:
    "Panduan singkat dompet passkey, relayer, status transaksi, dan penggunaan testnet Rowtop.",
};

export default function Page() {
  return <GuidePage />;
}
