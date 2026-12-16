import type { Metadata } from "next";
import WalletPage from "@/components/WalletPage";

export const metadata: Metadata = {
  title: "Dompet passkey | Rowtop",
  description:
    "Buat atau sambungkan dompet passkey testnet, lalu coba transfer USDC yang disponsori relayer.",
};

export default function Page() {
  return <WalletPage />;
}
