export type WalletErrorKind =
  | "cancelled"
  | "prompt_timeout"
  | "unsupported"
  | "origin_mismatch"
  | "already_exists"
  | "not_found"
  | "ownership"
  | "not_connected"
  | "legacy"
  | "simulation"
  | "signing"
  | "relayer"
  | "pending"
  | "storage"
  | "validation"
  | "network"
  | "unknown";

export interface WalletErrorInfo {
  kind: WalletErrorKind;
  code: string;
  title: string;
  message: string;
  retryable: boolean;
}

export type MessageLanguage = "id" | "en";

export class AppWalletError extends Error {
  readonly kind: WalletErrorKind;
  readonly code: string;
  constructor(kind: WalletErrorKind, code: string, message?: string) {
    super(message ?? code);
    this.name = "AppWalletError";
    this.kind = kind;
    this.code = code;
  }
}

function collectErrorText(error: unknown): {
  names: string[];
  messages: string[];
  code?: number;
  contractName?: string;
} {
  const names: string[] = [];
  const messages: string[] = [];
  let code: number | undefined;
  let contractName: string | undefined;
  const stack: unknown[] = [error];
  const seen = new Set<object>();
  let iterations = 0;
  while (stack.length > 0 && iterations < 24) {
    iterations += 1;
    const current = stack.shift();
    if (current === undefined || current === null) continue;
    if (typeof current === "string") {
      messages.push(current);
      continue;
    }
    if (typeof current !== "object") continue;
    if (seen.has(current)) continue;
    seen.add(current);
    const record = current as {
      name?: unknown;
      message?: unknown;
      code?: unknown;
      cause?: unknown;
      context?: unknown;
      contractErrorName?: unknown;
    };
    if (typeof record.name === "string") names.push(record.name);
    if (typeof record.message === "string") messages.push(record.message);
    if (typeof record.code === "number" && code === undefined) code = record.code;
    if (typeof record.contractErrorName === "string" && contractName === undefined) {
      contractName = record.contractErrorName;
    }
    if (record.cause !== undefined) stack.push(record.cause);
    if (record.context !== undefined) stack.push(record.context);
  }
  return { names, messages, code, contractName };
}
function matchesText(text: string, pattern: RegExp): boolean {
  return pattern.test(text);
}

const ERROR_COPY: Record<
  WalletErrorKind,
  { id: { title: string; message: string; retryable: boolean }; en: { title: string; message: string; retryable: boolean } }
> = {
  cancelled: {
    id: {
      title: "Prompt passkey ditolak",
      message:
        "Prompt passkey ditolak atau ditutup. Tidak ada transaksi yang ditandatangani; dompet tetap aman.",
      retryable: true,
    },
    en: {
      title: "Passkey prompt declined",
      message:
        "The passkey prompt was declined or dismissed. Nothing was signed and your wallet is unchanged.",
      retryable: true,
    },
  },
  prompt_timeout: {
    id: {
      title: "Waktu prompt passkey habis",
      message: "Prompt passkey tidak dijawab sebelum batas waktu. Coba lagi saat siap.",
      retryable: true,
    },
    en: {
      title: "Passkey prompt timed out",
      message: "The passkey prompt was not answered in time. Try again when ready.",
      retryable: true,
    },
  },
  unsupported: {
    id: {
      title: "Passkey tidak didukung di sini",
      message:
        "Browser atau perangkat ini tidak menyediakan WebAuthn. Gunakan browser modern di origin HTTPS atau localhost.",
      retryable: false,
    },
    en: {
      title: "Passkeys are not supported here",
      message:
        "This browser or device does not provide WebAuthn. Use a modern browser on an HTTPS origin or localhost.",
      retryable: false,
    },
  },
  origin_mismatch: {
    id: {
      title: "Origin demo tidak cocok",
      message:
        "Origin browser berbeda dari NEXT_PUBLIC_APP_ORIGIN. Buka aplikasi pada origin yang terdaftar sebelum membuat atau memakai passkey.",
      retryable: false,
    },
    en: {
      title: "Demo origin mismatch",
      message:
        "This browser origin differs from NEXT_PUBLIC_APP_ORIGIN. Open the app on the configured origin before creating or using a passkey.",
      retryable: false,
    },
  },
  already_exists: {
    id: {
      title: "Passkey sudah terdaftar",
      message: "Perangkat ini sudah memiliki passkey untuk akun tersebut. Gunakan Sambungkan dompet.",
      retryable: false,
    },
    en: {
      title: "Passkey already exists",
      message: "This device already has a passkey for that account. Use Connect wallet instead.",
      retryable: false,
    },
  },
  not_found: {
    id: {
      title: "Dompet tidak ditemukan",
      message:
        "Belum ada dompet terdaftar yang cocok dengan passkey ini. Buat dompet baru terlebih dahulu.",
      retryable: false,
    },
    en: {
      title: "Wallet not found",
      message: "No registered wallet matches this passkey yet. Create a wallet first.",
      retryable: false,
    },
  },
  ownership: {
    id: {
      title: "Passkey bukan pemilik dompet",
      message:
        "Passkey ini tidak cocok dengan penanda tangan dompet atau data verifikasi on-chain gagal. Pilih passkey yang benar.",
      retryable: false,
    },
    en: {
      title: "Passkey does not own this wallet",
      message:
        "This passkey is not a signer on the wallet or its on-chain verification failed. Choose the correct passkey.",
      retryable: false,
    },
  },
  not_connected: {
    id: {
      title: "Dompet belum tersambung",
      message: "Sambungkan dompet passkey terlebih dahulu sebelum menandatangani transaksi.",
      retryable: true,
    },
    en: {
      title: "Wallet not connected",
      message: "Connect a passkey wallet before signing a transaction.",
      retryable: true,
    },
  },
  legacy: {
    id: {
      title: "Kode dompet lama",
      message:
        "Dompet ini memakai kode lama yang tidak didukung. Jangan gunakan untuk dana bernilai; lihat panduan upgrade passkey-kit.",
      retryable: false,
    },
    en: {
      title: "Legacy wallet code",
      message:
        "This wallet uses unsupported legacy code. Do not use it for funds; follow the passkey-kit upgrade guide.",
      retryable: false,
    },
  },
  simulation: {
    id: {
      title: "Simulasi transaksi gagal",
      message:
        "Simulasi Soroban menolak transaksi. Periksa saldo USDC, alamat penerima, atau batas jumlah lalu coba lagi.",
      retryable: true,
    },
    en: {
      title: "Transaction simulation failed",
      message:
        "Soroban simulation rejected the transaction. Check your USDC balance, recipient address or amount and try again.",
      retryable: true,
    },
  },
  signing: {
    id: {
      title: "Tanda tangan passkey gagal",
      message: "Passkey tidak dapat menandatangani transaksi. Coba lagi dan pastikan passkey aktif.",
      retryable: true,
    },
    en: {
      title: "Passkey signing failed",
      message: "The passkey could not sign the transaction. Try again and make sure the passkey is available.",
      retryable: true,
    },
  },
  relayer: {
    id: {
      title: "Relayer menolak transaksi",
      message: "Relayer testnet tidak dapat memproses transaksi ini. Lihat detail dan koreksi input.",
      retryable: false,
    },
    en: {
      title: "Relayer rejected the transaction",
      message: "The testnet relayer could not process this transaction. Check the details and fix the input.",
      retryable: false,
    },
  },
  pending: {
    id: {
      title: "Transaksi masih diproses",
      message: "Relayer belum memberi hasil akhir. Periksa status sebelum mengirim ulang.",
      retryable: false,
    },
    en: {
      title: "Transaction is still pending",
      message: "The relayer has not returned a final result. Check the status before retrying.",
      retryable: false,
    },
  },
  storage: {
    id: {
      title: "Penyimpanan passkey gagal",
      message: "Browser gagal membaca atau menyimpan metadata passkey. Periksa mode privat atau ruang penyimpanan.",
      retryable: true,
    },
    en: {
      title: "Passkey storage failed",
      message: "The browser could not read or save passkey metadata. Check private mode or available storage.",
      retryable: true,
    },
  },
  validation: {
    id: {
      title: "Input tidak valid",
      message: "Periksa alamat, jumlah, atau konfigurasi transaksi lalu coba lagi.",
      retryable: true,
    },
    en: {
      title: "Invalid input",
      message: "Check the address, amount or transaction settings and try again.",
      retryable: true,
    },
  },
  network: {
    id: {
      title: "Jaringan testnet tidak dapat dihubungi",
      message: "RPC atau relayer testnet tidak menjawab. Periksa koneksi lalu coba lagi.",
      retryable: true,
    },
    en: {
      title: "Testnet network unreachable",
      message: "The testnet RPC or relayer did not answer. Check your connection and try again.",
      retryable: true,
    },
  },
  unknown: {
    id: {
      title: "Terjadi kesalahan",
      message: "Operasi tidak selesai. Coba lagi tanpa mengulang pengiriman yang belum pasti.",
      retryable: true,
    },
    en: {
      title: "Something went wrong",
      message: "The operation did not complete. Retry without resubmitting an uncertain transaction.",
      retryable: true,
    },
  },
};

/**
 * Classify passkey-kit / WebAuthn / DOM errors using typed codes and DOM
 * exception names (causes included). Never parse UI copy from raw messages.
 */
export function classifyWalletError(error: unknown, language: MessageLanguage = "id"): WalletErrorInfo {
  if (error instanceof AppWalletError) {
    return makeWalletError(error.kind, error.code, language);
  }
  const text = collectErrorText(error);
  const combined = `${text.names.join(" ")} ${text.messages.join(" ")}`;
  const lower = combined.toLowerCase();
  const code = text.code;

  let kind: WalletErrorKind = "unknown";
  let codeLabel = code !== undefined ? String(code) : "UNKNOWN";

  const isDomCancel =
    text.names.includes("NotAllowedError") ||
    text.names.includes("AbortError") ||
    matchesText(lower, /notallowederror|aborterror|operation either timed out or was not allowed|user denied|user cancelled|user canceled/);
  // Browsers use NotAllowedError for both user dismissal and a prompt
  // timeout, with the generic "either timed out or was not allowed" message.
  // Treat that as a declined prompt; a real timeout has a distinct message.
  const isTimeout =
    matchesText(lower, /timed out|timeout|time out/) &&
    !lower.includes("either timed out or was not allowed");
  // Passkey Kit wraps WebAuthn failures in a ValidationError (8003) whose
  // cause is only the original message string, so the NotAllowedError name is
  // no longer present. Preserve the distinct prompt-timeout classification.
  const isWrappedTimeout =
    isTimeout && (code === 8003 || code === 3001 || code === 3002);
  const isUnsupported =
    text.names.includes("NotSupportedError") ||
    text.names.includes("SecurityError") ||
    matchesText(lower, /notsupportederror|publickeycredential.*undefined|webauthn.*not supported|webauthn.*unsupported|secure context/);
  const isInvalidState = text.names.includes("InvalidStateError") || lower.includes("invalidstateerror");
  const isSimulationFailure =
    text.names.includes("SimulationFailedError") ||
    text.names.includes("ExpiredStateError") ||
    text.names.includes("RestoreFailureError") ||
    lower.includes("simulationfailed") ||
    lower.includes("transaction simulation failed") ||
    lower.includes("simulation failed");

  if (code === 2004) {
    kind = "ownership";
    codeLabel = "WALLET_OWNERSHIP_MISMATCH";
  } else if (code === 2003) {
    kind = "not_found";
    codeLabel = "WALLET_NOT_FOUND";
  } else if (code === 2002 || isInvalidState) {
    kind = "already_exists";
    codeLabel = "WALLET_ALREADY_EXISTS";
  } else if (code === 2001) {
    kind = "not_connected";
    codeLabel = "WALLET_NOT_CONNECTED";
  } else if (code === 2006) {
    kind = "legacy";
    codeLabel = "WALLET_LEGACY_CODE";
  } else if (code === 3003) {
    kind = "unsupported";
    codeLabel = "WEBAUTHN_NOT_SUPPORTED";
  } else if (code === 3004) {
    kind = "cancelled";
    codeLabel = "WEBAUTHN_CANCELLED";
  } else if (isUnsupported) {
    kind = "unsupported";
    codeLabel = "WEBAUTHN_NOT_SUPPORTED";
  } else if (isDomCancel || isWrappedTimeout || code === 3001 || code === 3002) {
    kind = isTimeout ? "prompt_timeout" : "cancelled";
    codeLabel = isTimeout ? "WEBAUTHN_TIMEOUT" : "WEBAUTHN_CANCELLED";
  } else if (code === 4001 || code === 4003 || code === 4005) {
    kind = "signing";
    codeLabel = `SIGNING_${code}`;
  } else if (code === 5001 || isSimulationFailure) {
    kind = "simulation";
    codeLabel = "SIMULATION_FAILED";
  } else if (code === 5002) {
    kind = "relayer";
    codeLabel = "SUBMISSION_FAILED";
  } else if (code === 7003) {
    kind = "pending";
    codeLabel = "RELAYER_PENDING";
  } else if (code === 7001 || code === 7002) {
    kind = "relayer";
    codeLabel = `RELAYER_${code}`;
  } else if (code === 10000) {
    kind = "simulation";
    codeLabel = `CONTRACT_${text.contractName ?? "ERROR"}`;
  } else if (code !== undefined && code >= 9000 && code < 10000) {
    kind = "storage";
    codeLabel = "STORAGE_ERROR";
  } else if (code !== undefined && code >= 8000 && code < 9000) {
    if (isDomCancel) {
      kind = isTimeout ? "prompt_timeout" : "cancelled";
      codeLabel = isTimeout ? "WEBAUTHN_TIMEOUT" : "WEBAUTHN_CANCELLED";
    } else {
      kind = "validation";
      codeLabel = "VALIDATION_ERROR";
    }
  } else if (matchesText(lower, /failed to fetch|networkerror|network error|econnrefused|fetch failed/)) {
    kind = "network";
    codeLabel = "NETWORK_ERROR";
  } else if (code === 3001 || code === 3002) {
    kind = "cancelled";
  }

  const copy = ERROR_COPY[kind][language];
  return {
    kind,
    code: codeLabel,
    title: copy.title,
    message: copy.message,
    retryable: copy.retryable,
  };
}

export function makeWalletError(
  kind: WalletErrorKind,
  code: string,
  language: MessageLanguage = "id",
): WalletErrorInfo {
  const copy = ERROR_COPY[kind][language];
  return {
    kind,
    code,
    title: copy.title,
    message: copy.message,
    retryable: copy.retryable,
  };
}

export function describeRelayErrorCode(
  code: string,
  language: MessageLanguage = "id",
  fallbackMessage?: string,
): WalletErrorInfo {
  const base = makeWalletError("relayer", code, language);
  if (code === "ENVELOPE_EXPIRED") {
    return {
      ...base,
      kind: "validation",
      title: language === "id" ? "Envelope kedaluwarsa" : "Envelope expired",
      message:
        language === "id"
          ? "Batas waktu transaksi sudah lewat. Simulasikan ulang dan tanda tangani transaksi baru."
          : "The transaction time bound has passed. Re-simulate and sign a fresh transaction.",
      retryable: true,
      code,
    };
  }
  if (code === "RATE_LIMITED") {
    return {
      ...base,
      message:
        language === "id"
          ? "Terlalu banyak permintaan ke relayer. Tunggu sebentar sebelum mencoba lagi."
          : "Too many relayer requests. Wait a moment before trying again.",
      retryable: true,
      code,
    };
  }
  if (code === "DUPLICATE_SUBMIT") {
    return {
      ...base,
      kind: "pending",
      title: language === "id" ? "Pengiriman ganda dicegah" : "Duplicate submit blocked",
      message:
        language === "id"
          ? "Permintaan dengan kunci yang sama masih diproses. Jangan kirim ulang; cek status transaksi."
          : "A request with the same key is still in flight. Do not resubmit; check the transaction status.",
      retryable: false,
      code,
    };
  }
  if (code === "RELAY_OUTCOME_UNKNOWN" || code === "RELAY_INVALID_HASH") {
    return {
      ...base,
      kind: "pending",
      code,
    };
  }
  if (code === "CONFIRMATION_TIMEOUT" || code === "RPC_UNAVAILABLE") {
    return {
      ...base,
      kind: "pending",
      title:
        language === "id"
          ? "Konfirmasi RPC belum selesai"
          : "RPC confirmation is not finished",
      message:
        language === "id"
          ? "Transaksi sudah dikirim ke relayer, tetapi status akhir belum dapat dipastikan dari Soroban RPC. Jangan kirim ulang; periksa status hash terlebih dahulu."
          : "The transaction was sent to the relayer, but its final status could not be confirmed from Soroban RPC. Do not resubmit; check the transaction hash first.",
      retryable: false,
      code,
    };
  }
  if (code.startsWith("CONTRACT_")) {
    return {
      ...base,
      title: language === "id" ? "Kontrak menolak transaksi" : "Contract rejected the transaction",
      message:
        language === "id"
          ? "Kontrak Soroban mengembalikan kesalahan. Periksa saldo, izin, atau parameter transaksi lalu coba lagi."
          : "The Soroban contract returned an error. Check the balance, authorization or transaction parameters and try again.",
      retryable: false,
      code,
    };
  }
  if (code === "TX_FAILED") {
    return {
      ...base,
      kind: "relayer",
      title: language === "id" ? "Transaksi gagal on-chain" : "Transaction failed on-chain",
      message:
        language === "id"
          ? "Transaksi ditolak atau gagal di Stellar testnet. Tidak ada perubahan yang dikonfirmasi."
          : "The transaction reverted or failed on Stellar testnet. No confirmed state change occurred.",
      retryable: false,
      code,
    };
  }
  if (code === "RELAYER_NOT_CONFIGURED") {
    return {
      ...base,
      message:
        language === "id"
          ? "Relayer testnet belum dikonfigurasi di server."
          : "The testnet relayer is not configured on the server.",
      retryable: false,
      code,
    };
  }
  if (code === "CONFIG_INVALID") {
    return {
      ...base,
      message:
        language === "id"
          ? "Konfigurasi testnet server tidak valid."
          : "The server testnet configuration is invalid.",
      retryable: false,
      code,
    };
  }
  if (fallbackMessage) {
    return { ...base, message: fallbackMessage, code };
  }
  return base;
}
