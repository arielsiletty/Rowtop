import type { WalletErrorInfo } from "./errors";

export type TxStage =
  | "idle"
  | "simulating"
  | "awaiting_signature"
  | "submitting"
  | "submitted"
  | "confirmed"
  | "failed"
  | "rejected"
  | "uncertain"
  | "expired";

export interface TxError {
  kind: string;
  code: string;
  title: string;
  message: string;
  retryable: boolean;
}

export interface TxState {
  stage: TxStage;
  hash?: string;
  ledger?: number;
  error?: TxError;
  updatedAt: number;
}

export type TxEvent =
  | { type: "START_SIMULATION"; at?: number }
  | { type: "SIMULATION_OK"; at?: number }
  | { type: "SIMULATION_FAILED"; error: TxError; at?: number }
  | { type: "SIGNED"; at?: number }
  | { type: "SIGN_REJECTED"; error: TxError; at?: number }
  | { type: "SIGN_FAILED"; error: TxError; at?: number }
  | { type: "SUBMITTED"; hash: string; at?: number }
  | { type: "CONFIRMED"; hash?: string; ledger?: number; at?: number }
  | { type: "FAILED"; hash?: string; error: TxError; at?: number }
  | { type: "UNCERTAIN"; hash?: string; error: TxError; at?: number }
  | { type: "EXPIRED"; error: TxError; at?: number }
  | { type: "RESET"; at?: number };

export const TERMINAL_STAGES: readonly TxStage[] = [
  "confirmed",
  "failed",
  "rejected",
  "uncertain",
  "expired",
];

export function isTerminalStage(stage: TxStage): boolean {
  return TERMINAL_STAGES.includes(stage);
}

export function canTransition(from: TxStage, to: TxStage): boolean {
  if (to === "idle") return from !== "idle";
  switch (from) {
    case "idle":
      return to === "simulating";
    case "simulating":
      return to === "awaiting_signature" || to === "failed";
    case "awaiting_signature":
      return to === "submitting" || to === "rejected" || to === "failed" || to === "expired";
    case "submitting":
      return (
        to === "submitted" ||
        to === "confirmed" ||
        to === "failed" ||
        to === "uncertain" ||
        to === "expired"
      );
    case "submitted":
      return to === "confirmed" || to === "failed" || to === "uncertain";
    case "uncertain":
      return to === "confirmed" || to === "failed";
    case "confirmed":
    case "failed":
    case "rejected":
    case "expired":
      return false;
    default:
      return false;
  }
}

export function initialTxState(now: number = Date.now()): TxState {
  return { stage: "idle", updatedAt: now };
}

/**
 * Pure transaction state machine. Enforces the required sequence
 * simulation -> signature -> submission -> confirmed/failed, while keeping
 * rejected prompts, expired envelopes and uncertain outcomes distinct.
 */
export function transitionTx(state: TxState, event: TxEvent): TxState {
  const at = event.at ?? Date.now();
  if (event.type === "RESET") {
    if (!canTransition(state.stage, "idle")) {
      throw new Error(`Invalid transaction transition: ${state.stage} -> idle`);
    }
    return { stage: "idle", updatedAt: at };
  }

  let next: TxState;
  switch (event.type) {
    case "START_SIMULATION":
      next = { stage: "simulating", updatedAt: at };
      break;
    case "SIMULATION_OK":
      next = { stage: "awaiting_signature", updatedAt: at };
      break;
    case "SIMULATION_FAILED":
      next = { stage: "failed", error: event.error, updatedAt: at };
      break;
    case "SIGNED":
      next = { ...state, stage: "submitting", error: undefined, updatedAt: at };
      break;
    case "SIGN_REJECTED":
      next = { ...state, stage: "rejected", error: event.error, updatedAt: at };
      break;
    case "SIGN_FAILED":
      next = { ...state, stage: "failed", error: event.error, updatedAt: at };
      break;
    case "SUBMITTED":
      next = { stage: "submitted", hash: event.hash, updatedAt: at };
      break;
    case "CONFIRMED":
      next = {
        stage: "confirmed",
        hash: event.hash ?? state.hash,
        ...(event.ledger !== undefined ? { ledger: event.ledger } : state.ledger !== undefined ? { ledger: state.ledger } : {}),
        updatedAt: at,
      };
      break;
    case "FAILED":
      next = {
        stage: "failed",
        ...(event.hash ?? state.hash ? { hash: event.hash ?? state.hash } : {}),
        error: event.error,
        updatedAt: at,
      };
      break;
    case "UNCERTAIN":
      next = {
        stage: "uncertain",
        ...(event.hash ?? state.hash ? { hash: event.hash ?? state.hash } : {}),
        error: event.error,
        updatedAt: at,
      };
      break;
    case "EXPIRED":
      next = { ...state, stage: "expired", error: event.error, updatedAt: at };
      break;
    default:
      throw new Error("Unknown transaction event");
  }

  if (!canTransition(state.stage, next.stage)) {
    throw new Error(`Invalid transaction transition: ${state.stage} -> ${next.stage}`);
  }
  return next;
}

export interface TxStageCopy {
  label: string;
  detail: string;
  tone: "neutral" | "active" | "success" | "danger" | "warning";
}

export function describeTxStage(stage: TxStage, language: "id" | "en" = "id"): TxStageCopy {
  const copy: Record<TxStage, { id: TxStageCopy; en: TxStageCopy }> = {
    idle: {
      id: { label: "Siap", detail: "Belum ada transaksi.", tone: "neutral" },
      en: { label: "Ready", detail: "No transaction yet.", tone: "neutral" },
    },
    simulating: {
      id: { label: "Simulasi", detail: "Menyimulasikan panggilan Soroban di RPC testnet.", tone: "active" },
      en: { label: "Simulating", detail: "Simulating the Soroban call on testnet RPC.", tone: "active" },
    },
    awaiting_signature: {
      id: { label: "Menunggu tanda tangan", detail: "Setujui prompt passkey di perangkat Anda.", tone: "active" },
      en: { label: "Awaiting signature", detail: "Approve the passkey prompt on your device.", tone: "active" },
    },
    submitting: {
      id: { label: "Mengirim", detail: "Mengirim transaksi bertanda tangan ke relayer testnet.", tone: "active" },
      en: { label: "Submitting", detail: "Sending the signed transaction to the testnet relayer.", tone: "active" },
    },
    submitted: {
      id: { label: "Dikirim", detail: "Relayer menerima transaksi; menunggu konfirmasi RPC.", tone: "warning" },
      en: { label: "Submitted", detail: "Relayer accepted it; waiting for RPC confirmation.", tone: "warning" },
    },
    confirmed: {
      id: { label: "Berhasil", detail: "Transaksi terkonfirmasi SUCCESS di Soroban RPC.", tone: "success" },
      en: { label: "Confirmed", detail: "Transaction confirmed SUCCESS on Soroban RPC.", tone: "success" },
    },
    failed: {
      id: { label: "Gagal", detail: "Transaksi gagal atau ditolak sebelum dikonfirmasi.", tone: "danger" },
      en: { label: "Failed", detail: "The transaction failed or was rejected before confirmation.", tone: "danger" },
    },
    rejected: {
      id: { label: "Ditolak", detail: "Prompt passkey ditolak; tidak ada yang ditandatangani.", tone: "danger" },
      en: { label: "Declined", detail: "Passkey prompt declined; nothing was signed.", tone: "danger" },
    },
    uncertain: {
      id: { label: "Hasil belum pasti", detail: "Koneksi/waktu habis; jangan kirim ulang sebelum memeriksa status.", tone: "warning" },
      en: { label: "Outcome uncertain", detail: "Network/timeout issue; check status before resubmitting.", tone: "warning" },
    },
    expired: {
      id: { label: "Kedaluwarsa", detail: "Envelope kedaluwarsa; simulasi ulang diperlukan.", tone: "warning" },
      en: { label: "Expired", detail: "Envelope expired; re-simulation is required.", tone: "warning" },
    },
  };
  return copy[stage][language];
}
