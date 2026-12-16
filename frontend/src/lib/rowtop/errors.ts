import {
  describeRelayErrorCode,
  type MessageLanguage,
  type WalletErrorInfo,
} from "../passkey/errors";
import { ROWTOP_ERROR_NAMES } from "./abi";

export type LoanErrorSource = "rowtop" | "usdc" | "wallet" | "validation" | "network";

export interface LoanErrorInfo {
  code: string;
  title: string;
  message: string;
  nextStep: string;
  retryable: boolean;
  source: LoanErrorSource;
  rowtopCode?: number;
}

export class RowtopActionError extends Error {
  readonly info: LoanErrorInfo;
  constructor(info: LoanErrorInfo) {
    super(`${info.message} ${info.nextStep}`.trim());
    this.name = "RowtopActionError";
    this.info = info;
  }
}

type ErrorCopy = { title: string; message: string; nextStep: string; retryable: boolean };

const ROWTOP_ERROR_COPY: Record<number, { id: ErrorCopy; en: ErrorCopy }> = {
  1: {
    id: {
      title: "Konfigurasi kontrak tidak valid",
      message: "Kontrak Rowtop menolak operasi karena konfigurasi deployment tidak lengkap.",
      nextStep: "Jangan ulangi transaksi. Laporkan kode ini kepada pengelola deployment testnet.",
      retryable: false,
    },
    en: {
      title: "Invalid contract configuration",
      message: "The Rowtop contract rejected the operation because its deployment configuration is incomplete.",
      nextStep: "Do not retry. Report this code to the testnet deployment operator.",
      retryable: false,
    },
  },
  2: {
    id: {
      title: "Nominal negatif",
      message: "Kontrak menolak nominal yang bernilai negatif.",
      nextStep: "Perbaiki nilai input menjadi bilangan positif lalu coba lagi.",
      retryable: true,
    },
    en: {
      title: "Negative amount",
      message: "The contract rejected a negative amount.",
      nextStep: "Correct the input to a positive value and try again.",
      retryable: true,
    },
  },
  3: {
    id: {
      title: "Oracle tidak dapat dibaca",
      message: "Kontrak tidak dapat membaca feed harga emas saat ini.",
      nextStep: "Tunggu beberapa saat dan muat ulang. Jangan menandatangani ulang sampai harga tersedia.",
      retryable: true,
    },
    en: {
      title: "Oracle is unavailable",
      message: "The contract could not read the gold price feed right now.",
      nextStep: "Wait a moment and reload. Do not sign again until a price is available.",
      retryable: true,
    },
  },
  4: {
    id: {
      title: "Harga emas belum tersedia",
      message: "Feed oracle belum memiliki harga XAU untuk dipakai kontrak.",
      nextStep: "Tunggu pembaruan harga berikutnya lalu muat ulang sebelum mencoba lagi.",
      retryable: true,
    },
    en: {
      title: "Gold price is missing",
      message: "The oracle feed does not have an XAU price for the contract yet.",
      nextStep: "Wait for the next price update, reload, then try again.",
      retryable: true,
    },
  },
  5: {
    id: {
      title: "Harga emas tidak valid",
      message: "Feed oracle mengembalikan harga yang tidak dapat dipakai kontrak.",
      nextStep: "Tunggu pembaruan harga berikutnya lalu muat ulang sebelum mencoba lagi.",
      retryable: true,
    },
    en: {
      title: "Invalid gold price",
      message: "The oracle feed returned a price the contract cannot use.",
      nextStep: "Wait for the next price update, reload, then try again.",
      retryable: true,
    },
  },
  6: {
    id: {
      title: "Waktu harga di masa depan",
      message: "Timestamp harga oracle lebih baru dari waktu ledger sehingga ditolak kontrak.",
      nextStep: "Tunggu sampai ledger menyusul, lalu simulasi ulang transaksi.",
      retryable: true,
    },
    en: {
      title: "Price timestamp is in the future",
      message: "The oracle price timestamp is ahead of ledger time, so the contract rejected it.",
      nextStep: "Wait for the ledger to catch up, then simulate the transaction again.",
      retryable: true,
    },
  },
  7: {
    id: {
      title: "Harga emas sudah basi",
      message: "Harga oracle lebih dari 15 menit sehingga kontrak menolak pencairan atau pembayaran.",
      nextStep: "Belum ada dana yang berpindah. Muat ulang setelah harga oracle diperbarui, lalu setujui ulang estimasi dan tanda tangani transaksi baru.",
      retryable: true,
    },
    en: {
      title: "Gold price is stale",
      message: "The oracle price is older than 15 minutes, so the contract rejected funding or repayment.",
      nextStep: "No funds moved. Reload after the oracle price updates, then approve the fresh estimate and sign a new transaction.",
      retryable: true,
    },
  },
  8: {
    id: {
      title: "Desimal oracle tidak didukung",
      message: "Jumlah desimal harga oracle berada di luar batas kontrak.",
      nextStep: "Jangan menandatangani ulang. Harga saat ini tidak dapat dipakai untuk menghitung USDC.",
      retryable: false,
    },
    en: {
      title: "Unsupported oracle decimals",
      message: "The oracle price decimals are outside the contract limit.",
      nextStep: "Do not sign again. This price cannot be used to calculate USDC.",
      retryable: false,
    },
  },
  9: {
    id: {
      title: "Nominal terlalu besar",
      message: "Perhitungan kontrak melebihi batas bilangan bulat yang didukung.",
      nextStep: "Kecilkan jumlah gram atau USDC lalu coba lagi.",
      retryable: true,
    },
    en: {
      title: "Amount is too large",
      message: "The contract calculation exceeded the supported integer range.",
      nextStep: "Use a smaller gram or USDC amount and try again.",
      retryable: true,
    },
  },
  10: {
    id: {
      title: "Pihak pinjaman tidak valid",
      message: "Pemberi pinjaman dan peminjam harus alamat yang berbeda dan valid.",
      nextStep: "Gunakan alamat dompet passkey peminjam yang berbeda dari dompet aktif Anda.",
      retryable: true,
    },
    en: {
      title: "Invalid loan parties",
      message: "Lender and borrower must be different valid addresses.",
      nextStep: "Use the borrower's passkey wallet address that differs from your active wallet.",
      retryable: true,
    },
  },
  11: {
    id: {
      title: "Pokok pinjaman terlalu kecil",
      message: "Jumlah gram di bawah minimum 0,01 g.",
      nextStep: "Naikkan jumlah gram menjadi minimal 0,01 g lalu ajukan lagi.",
      retryable: true,
    },
    en: {
      title: "Principal is too small",
      message: "The gram amount is below the 0.01 g minimum.",
      nextStep: "Increase the amount to at least 0.01 g and propose again.",
      retryable: true,
    },
  },
  12: {
    id: {
      title: "Jatuh tempo tidak valid",
      message: "Jatuh tempo harus berada di masa depan.",
      nextStep: "Pilih tanggal dan waktu setelah waktu saat ini, lalu ajukan lagi.",
      retryable: true,
    },
    en: {
      title: "Invalid due date",
      message: "The due date must be in the future.",
      nextStep: "Choose a date and time after the current time, then propose again.",
      retryable: true,
    },
  },
  13: {
    id: {
      title: "Pinjaman tidak ditemukan",
      message: "Kontrak tidak memiliki pinjaman dengan ID tersebut.",
      nextStep: "Periksa kembali tautan atau ID dari pemberi pinjaman.",
      retryable: false,
    },
    en: {
      title: "Loan not found",
      message: "The contract has no loan with that ID.",
      nextStep: "Check the link or ID shared by the lender.",
      retryable: false,
    },
  },
  14: {
    id: {
      title: "Status pinjaman sudah berubah",
      message: "Tindakan ini tidak berlaku untuk status pinjaman terbaru di kontrak.",
      nextStep: "Muat ulang detail untuk membaca status terbaru, lalu pilih tindakan yang tersedia.",
      retryable: true,
    },
    en: {
      title: "Loan status has changed",
      message: "This action is not available for the loan's current on-chain status.",
      nextStep: "Reload the detail to read the latest status, then choose an available action.",
      retryable: true,
    },
  },
  15: {
    id: {
      title: "Penghitung pinjaman belum tersedia",
      message: "Storage ID pinjaman tidak ditemukan pada deployment kontrak.",
      nextStep: "Jangan ulangi transaksi. Laporkan kode ini kepada pengelola deployment testnet.",
      retryable: false,
    },
    en: {
      title: "Loan counter is missing",
      message: "The loan ID counter was not found in the contract deployment storage.",
      nextStep: "Do not retry. Report this code to the testnet deployment operator.",
      retryable: false,
    },
  },
  16: {
    id: {
      title: "Batas USDC tidak valid",
      message: "Batas maksimum USDC harus lebih besar dari nol.",
      nextStep: "Isi batas USDC maksimum yang akan ditandatangani dengan nominal positif.",
      retryable: true,
    },
    en: {
      title: "Invalid USDC limit",
      message: "The maximum USDC limit must be greater than zero.",
      nextStep: "Enter a positive maximum USDC amount to sign.",
      retryable: true,
    },
  },
  17: {
    id: {
      title: "Harga melewati batas USDC",
      message: "Nilai USDC saat eksekusi melebihi batas maksimum yang Anda setujui.",
      nextStep: "Belum ada transfer. Muat ulang estimasi harga, setujui batas USDC baru, lalu tanda tangani transaksi baru.",
      retryable: true,
    },
    en: {
      title: "Price exceeded the USDC limit",
      message: "The USDC amount at execution time exceeds the maximum limit you approved.",
      nextStep: "No transfer happened. Reload the price estimate, approve a new USDC limit, then sign a new transaction.",
      retryable: true,
    },
  },
  18: {
    id: {
      title: "Transfer USDC gagal",
      message: "Kontrak gagal memindahkan USDC testnet dari dompet pemberi pinjaman.",
      nextStep: "Periksa saldo USDC testnet dompet aktif, lalu coba lagi setelah saldo cukup.",
      retryable: true,
    },
    en: {
      title: "USDC transfer failed",
      message: "The contract could not move testnet USDC from the lender wallet.",
      nextStep: "Check the active wallet's testnet USDC balance, then retry once it is sufficient.",
      retryable: true,
    },
  },
  19: {
    id: {
      title: "Jumlah pembayaran tidak valid",
      message: "Jumlah pembayaran harus lebih besar dari nol.",
      nextStep: "Masukkan jumlah USDC positif pada layar cicilan.",
      retryable: true,
    },
    en: {
      title: "Invalid repayment amount",
      message: "The repayment amount must be greater than zero.",
      nextStep: "Enter a positive USDC amount on the repayment screen.",
      retryable: true,
    },
  },
  20: {
    id: {
      title: "Batas gram minimum tidak valid",
      message: "Batas gram minimum yang ditandatangani tidak boleh negatif.",
      nextStep: "Atur ulang batas gram minimum lalu simulasi ulang pembayaran.",
      retryable: true,
    },
    en: {
      title: "Invalid minimum gram limit",
      message: "The signed minimum grams limit cannot be negative.",
      nextStep: "Reset the minimum grams limit and re-simulate the repayment.",
      retryable: true,
    },
  },
  21: {
    id: {
      title: "Sisa utang tidak valid",
      message: "Sisa utang kontrak tidak dapat diproses untuk pembayaran.",
      nextStep: "Muat ulang detail pinjaman untuk membaca sisa utang terbaru.",
      retryable: true,
    },
    en: {
      title: "Invalid remaining balance",
      message: "The on-chain remaining balance cannot be processed for repayment.",
      nextStep: "Reload the loan detail to read the latest remaining balance.",
      retryable: true,
    },
  },
  22: {
    id: {
      title: "Pembayaran terlalu kecil",
      message: "Jumlah USDC terlalu kecil untuk memotong minimal satu mikrogram.",
      nextStep: "Naikkan jumlah USDC pembayaran lalu coba lagi.",
      retryable: true,
    },
    en: {
      title: "Repayment is too small",
      message: "The USDC amount is too small to reduce the debt by one microgram.",
      nextStep: "Increase the USDC repayment amount and try again.",
      retryable: true,
    },
  },
  23: {
    id: {
      title: "Gram terpotong di bawah batas minimum",
      message: "Harga bergerak sehingga gram yang terpotong kurang dari batas minimum yang ditandatangani.",
      nextStep: "Muat ulang pratinjau, tinjau gram minimum baru, lalu setujui dan tanda tangani ulang.",
      retryable: true,
    },
    en: {
      title: "Grams paid fell below the minimum",
      message: "The price moved so the grams reduced are below the minimum limit you signed.",
      nextStep: "Reload the preview, review the new minimum grams, then approve and sign again.",
      retryable: true,
    },
  },
  24: {
    id: {
      title: "Jumlah pengikhlasan tidak valid",
      message: "Jumlah gram yang diikhlaskan harus lebih besar dari nol.",
      nextStep: "Isi jumlah gram positif atau pilih seluruh sisa utang.",
      retryable: true,
    },
    en: {
      title: "Invalid forgiveness amount",
      message: "The forgiven gram amount must be greater than zero.",
      nextStep: "Enter a positive gram amount or choose the entire remaining balance.",
      retryable: true,
    },
  },
  25: {
    id: {
      title: "Pengikhlasan melebihi sisa utang",
      message: "Jumlah gram yang diikhlaskan lebih besar dari sisa utang saat ini.",
      nextStep: "Muat ulang detail dan ikhlaskan paling banyak sebesar sisa utang terbaru.",
      retryable: true,
    },
    en: {
      title: "Forgiveness exceeds the remaining balance",
      message: "The forgiven gram amount is larger than the current remaining balance.",
      nextStep: "Reload the detail and forgive at most the latest remaining balance.",
      retryable: true,
    },
  },
};

export function describeRowtopError(
  code: number,
  language: MessageLanguage = "id",
): LoanErrorInfo {
  const entry = ROWTOP_ERROR_COPY[code];
  const copy = entry?.[language];
  if (!entry || !copy) {
    return {
      code: `CONTRACT_${code}`,
      title: language === "id" ? "Kontrak menolak transaksi" : "Contract rejected the transaction",
      message:
        language === "id"
          ? `Kontrak mengembalikan kode error ${code}.`
          : `The contract returned error code ${code}.`,
      nextStep:
        language === "id"
          ? "Muat ulang status on-chain, lalu periksa kembali nominal dan peran dompet sebelum mencoba lagi."
          : "Reload the on-chain state, then recheck amounts and wallet role before trying again.",
      retryable: false,
      source: "rowtop",
      rowtopCode: code,
    };
  }
  return {
    code: `CONTRACT_${code}`,
    title: copy.title,
    message: copy.message,
    nextStep: copy.nextStep,
    retryable: copy.retryable,
    source: "rowtop",
    rowtopCode: code,
  };
}

const USDC_ERROR_COPY: Record<number, { id: ErrorCopy; en: ErrorCopy }> = {
  10: {
    id: {
      title: "Saldo USDC testnet tidak cukup",
      message: "Dompet aktif tidak memiliki saldo USDC testnet yang cukup untuk transfer ini.",
      nextStep: "Isi dompet dengan USDC testnet lalu coba lagi. Tidak ada dana yang berpindah.",
      retryable: true,
    },
    en: {
      title: "Insufficient testnet USDC balance",
      message: "The active wallet does not have enough testnet USDC for this transfer.",
      nextStep: "Fund the wallet with testnet USDC and try again. No funds moved.",
      retryable: true,
    },
  },
};

export function describeUsdcError(
  code: number,
  language: MessageLanguage = "id",
  diagnostic?: string,
): LoanErrorInfo {
  const copy = USDC_ERROR_COPY[code]?.[language];
  if (copy) {
    return {
      code: `USDC_${code}`,
      ...copy,
      source: "usdc",
    };
  }
  return {
    code: `USDC_${code}`,
    title: language === "id" ? "Transfer USDC ditolak" : "USDC transfer was rejected",
    message:
      diagnostic ||
      (language === "id"
        ? `Kontrak USDC testnet menolak transfer (kode ${code}).`
        : `The testnet USDC contract rejected the transfer (code ${code}).`),
    nextStep:
      language === "id"
        ? "Periksa saldo USDC testnet dan alamat dompet aktif sebelum mencoba lagi."
        : "Check the active wallet's testnet USDC balance and address before retrying.",
    retryable: true,
    source: "usdc",
  };
}

export function describeValidationError(
  code: string,
  language: MessageLanguage = "id",
  messageId: string,
  messageEn: string,
  nextStepId: string,
  nextStepEn: string,
): LoanErrorInfo {
  return {
    code,
    title: language === "id" ? "Periksa input" : "Check your input",
    message: language === "id" ? messageId : messageEn,
    nextStep: language === "id" ? nextStepId : nextStepEn,
    retryable: true,
    source: "validation",
  };
}

export function fromWalletError(
  info: WalletErrorInfo,
  language: MessageLanguage = "id",
): LoanErrorInfo {
  let nextStep: string;
  if (info.kind === "cancelled" || info.kind === "prompt_timeout") {
    nextStep =
      language === "id"
        ? "Tidak ada yang ditandatangani. Coba lagi saat siap."
        : "Nothing was signed. Try again when ready.";
  } else if (info.kind === "not_connected" || info.kind === "ownership") {
    nextStep =
      language === "id"
        ? "Sambungkan dompet yang benar dari halaman Dompet lalu ulangi tindakan."
        : "Connect the correct wallet from the Wallet page and repeat the action.";
  } else if (info.kind === "simulation") {
    nextStep =
      language === "id"
        ? "Muat ulang detail pinjaman lalu periksa kembali nominal dan status sebelum mencoba lagi."
        : "Reload the loan detail, recheck amounts and status, then try again.";
  } else if (info.kind === "pending" || info.kind === "network") {
    nextStep =
      language === "id"
        ? "Jangan kirim ulang otomatis. Periksa status hash terlebih dahulu."
        : "Do not resubmit automatically. Check the transaction hash status first.";
  } else {
    nextStep =
      language === "id"
        ? "Periksa status pinjaman terbaru lalu coba lagi bila perlu."
        : "Check the latest loan state and try again if needed.";
  }
  return {
    code: info.code,
    title: info.title,
    message: info.message,
    nextStep,
    retryable: info.retryable,
    source: info.kind === "network" ? "network" : "wallet",
  };
}

export function describeActionFailure(
  code: string,
  language: MessageLanguage,
  fallbackMessage?: string,
): LoanErrorInfo {
  const contractCode = code.match(/^CONTRACT_(\d+)$/)?.[1];
  if (contractCode) {
    const rowtopCode = Number(contractCode);
    if (ROWTOP_ERROR_NAMES[rowtopCode]) {
      return describeRowtopError(rowtopCode, language);
    }
    return describeRowtopError(rowtopCode, language);
  }
  const usdcCode = code.match(/^USDC_(\d+)$/)?.[1];
  if (usdcCode) return describeUsdcError(Number(usdcCode), language);
  const info = describeRelayErrorCode(code, language, fallbackMessage);
  return fromWalletError(info, language);
}

export function toTxErrorText(info: LoanErrorInfo): string {
  return info.nextStep ? `${info.message} ${info.nextStep}` : info.message;
}

export type UnavailablePriceStatus =
  | "missing"
  | "invalid"
  | "unsupported"
  | "future"
  | "stale"
  | "unavailable";

export function describePriceStatus(
  status: UnavailablePriceStatus,
  language: MessageLanguage = "id",
): { title: string; message: string; nextStep: string } {
  if (status === "stale") {
    return {
      title: language === "id" ? "Harga emas belum segar" : "Gold price is not fresh",
      message:
        language === "id"
          ? "Harga oracle lebih dari 15 menit sehingga nilai USDC saat ini tidak dapat ditampilkan dan pencairan atau pembayaran akan ditolak kontrak."
          : "The oracle price is older than 15 minutes, so the current USDC value cannot be shown and the contract rejects funding or repayment.",
      nextStep:
        language === "id"
          ? "Sisa gram tetap akurat tanpa harga. Muat ulang setelah harga oracle diperbarui; jangan menandatangani pencairan sampai harga segar."
          : "The gram balance stays accurate without a price. Reload after the oracle updates; do not sign funding until the price is fresh.",
    };
  }
  if (status === "future") {
    return {
      title: language === "id" ? "Waktu harga belum sinkron" : "Price time is not in sync",
      message:
        language === "id"
          ? "Timestamp harga oracle berada di depan waktu ledger sehingga belum dapat dipakai."
          : "The oracle price timestamp is ahead of ledger time and cannot be used yet.",
      nextStep:
        language === "id"
          ? "Tunggu beberapa detik lalu muat ulang. Sisa gram tetap dapat dibaca."
          : "Wait a few seconds and reload. The gram balance remains readable.",
    };
  }
  if (status === "missing") {
    return {
      title: language === "id" ? "Harga XAU belum tersedia" : "XAU price is not available yet",
      message:
        language === "id"
          ? "Feed oracle belum memiliki harga emas untuk menghitung nilai USDC."
          : "The oracle feed does not have a gold price to calculate the USDC value.",
      nextStep:
        language === "id"
          ? "Muat ulang setelah harga tersedia. Pengajuan tetap bisa dibuat, tetapi pencairan memerlukan harga segar."
          : "Reload once a price is available. Proposals can still be created, but funding needs a fresh price.",
    };
  }
  return {
    title: language === "id" ? "Harga emas tidak dapat dipakai" : "Gold price cannot be used",
    message:
      language === "id"
        ? "Harga oracle tidak valid atau tidak dapat dibaca saat ini sehingga nilai USDC tidak ditampilkan."
        : "The oracle price is invalid or unreadable right now, so the USDC value is hidden.",
    nextStep:
      language === "id"
        ? "Muat ulang beberapa saat lagi. Jangan menandatangani pencairan sampai harga segar tersedia."
        : "Reload again shortly. Do not sign funding until a fresh price is available.",
  };
}
