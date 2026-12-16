export const USDC_DECIMALS = 7;
const STROOPS_PER_USDC = 10n ** BigInt(USDC_DECIMALS);

/** Parse a user-entered USDC decimal string into integer stroops without floats. */
export function parseUsdcToStroops(input: string): bigint {
  const value = input.trim();
  if (!/^\d+(?:\.\d{1,7})?$/.test(value)) {
    throw new Error("Jumlah USDC harus angka positif dengan maksimal 7 desimal.");
  }
  const [whole, fraction = ""] = value.split(".");
  const padded = (fraction + "0000000").slice(0, 7);
  const stroops = BigInt(whole) * STROOPS_PER_USDC + BigInt(padded);
  if (stroops <= 0n) throw new Error("Jumlah USDC harus lebih dari nol.");
  if (stroops > 1_000_000_000_000_000n) throw new Error("Jumlah USDC terlalu besar untuk demo.");
  return stroops;
}

/** Format integer stroops/USDC units into a readable decimal string. */
export function formatUsdcUnits(units: bigint, decimals = USDC_DECIMALS): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const fraction = (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString()}${fraction ? `.${fraction}` : ""}`;
}

export function formatUsdcStroops(stroops: bigint): string {
  return formatUsdcUnits(stroops, USDC_DECIMALS);
}

export function formatUsdcAmount(input: string): string {
  try {
    return formatUsdcStroops(parseUsdcToStroops(input));
  } catch {
    return input;
  }
}

export function shortAddress(value: string | undefined | null, head = 6, tail = 5): string {
  if (!value) return "—";
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function isLikelyContractId(value: string): boolean {
  return /^C[A-Z2-7]{55}$/.test(value.trim());
}

export function formatTime(timestamp: number, language: "id" | "en" = "id"): string {
  try {
    return new Intl.DateTimeFormat(language === "id" ? "id-ID" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      day: "2-digit",
      month: "short",
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString();
  }
}

export function formatDateLong(timestamp: number, language: "id" | "en" = "id"): string {
  try {
    return new Intl.DateTimeFormat(language === "id" ? "id-ID" : "en-US", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toISOString();
  }
}

export function truncateHash(hash: string | undefined, head = 8, tail = 6): string {
  if (!hash) return "—";
  if (hash.length <= head + tail + 1) return hash;
  return `${hash.slice(0, head)}…${hash.slice(-tail)}`;
}

export function explorerUrl(hash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}
