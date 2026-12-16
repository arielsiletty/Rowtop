"use client";

import { useCallback } from "react";
import type { Copy } from "../lib/copy";
import { useTxFlow } from "../hooks/useTxFlow";
import { useWallet } from "../hooks/useWallet";
import HistoryList from "./HistoryList";
import TransferPanel from "./TransferPanel";
import WalletPanel from "./WalletPanel";

interface WalletSectionProps {
  copy: Copy;
  language: "id" | "en";
}

export default function WalletSection({ copy, language }: WalletSectionProps) {
  const wallet = useWallet(language);
  const handleConfirmed = useCallback(() => {
    wallet.refreshBalance();
  }, [wallet]);

  const txFlow = useTxFlow({
    active: wallet.active,
    language,
    onConfirmed: handleConfirmed,
  });

  const locked =
    txFlow.isLocked ||
    (wallet.actionPhase !== "idle" && wallet.actionPhase !== "confirming");

  return (
    <div className="wallet-layout">
      <div className="column-stack">
        <WalletPanel copy={copy} wallet={wallet} disabled={locked} />
        <HistoryList copy={copy} language={language} entries={txFlow.history} />
      </div>
      <div className="column-stack">
        <TransferPanel
          copy={copy}
          language={language}
          wallet={wallet}
          txFlow={txFlow}
        />
      </div>
    </div>
  );
}
