import type { Metadata } from "next";
import HowItWorksPage from "@/components/HowItWorksPage";

export const metadata: Metadata = {
  title: "Cara kerja | Rowtop",
  description:
    "Bagaimana dompet passkey, relayer testnet, dan konfirmasi Soroban RPC bekerja bersama di Rowtop.",
};

export default function Page() {
  return <HowItWorksPage />;
}
