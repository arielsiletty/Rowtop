/**
 * Exact integer helpers for Rowtop amounts.
 *
 * Debt is stored on-chain in micrograms (1 g = 1,000,000 ug) and USDC in
 * 10^-7 units. Display helpers round grams to 4 decimals with half-up
 * rounding, but transaction arguments always use the parsed bigint values,
 * never display strings or floating point numbers.
 */

export const UG_PER_GRAM = 1_000_000n;
export const MIN_PRINCIPAL_UG = 10_000n;
export const GRAM_DISPLAY_DECIMALS = 4;
export const MAX_GRAMS_UG = 1_000_000_000_000_000n;
export const MAX_PRICE_AGE_SECONDS = 900n;
export const TROY_OUNCE_FACTOR = 311_034_768n;
const MAX_ORACLE_DECIMALS = 18;

export type ParseGramsFailure = "format" | "too_small" | "too_large";

export type ParseGramsResult =
  | { ok: true; ug: bigint }
  | { ok: false; reason: ParseGramsFailure };

/**
 * Parse a positive gram decimal string with up to 6 decimal places into
 * integer micrograms. Minimum principal is 0.01 g.
 */
export function parseGramsInput(input: string): ParseGramsResult {
  const value = input.trim();
  if (!/^\d+(?:\.\d{1,6})?$/.test(value)) {
    return { ok: false, reason: "format" };
  }
  const [whole, fraction = ""] = value.split(".");
  const padded = (fraction + "000000").slice(0, 6);
  const ug = BigInt(whole) * UG_PER_GRAM + BigInt(padded);
  if (ug <= 0n) return { ok: false, reason: "format" };
  if (ug < MIN_PRINCIPAL_UG) return { ok: false, reason: "too_small" };
  if (ug > MAX_GRAMS_UG) return { ok: false, reason: "too_large" };
  return { ok: true, ug };
}

/** Parse a positive gram amount for forgiveness without the principal minimum. */
export function parseForgiveGramsInput(input: string): bigint | null {
  const value = input.trim();
  if (!/^\d+(?:\.\d{1,6})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const padded = (fraction + "000000").slice(0, 6);
  const ug = BigInt(whole) * UG_PER_GRAM + BigInt(padded);
  if (ug <= 0n || ug > MAX_GRAMS_UG) return null;
  return ug;
}

/**
 * Format micrograms as grams with exactly 4 decimals, rounding half-up to the
 * nearest 0.0001 g for consistent display everywhere in the UI.
 */
export function formatGrams(ug: bigint): string {
  const negative = ug < 0n;
  const abs = negative ? -ug : ug;
  const scaleDivisor = 10n ** BigInt(6 - GRAM_DISPLAY_DECIMALS);
  const rounded = (abs + scaleDivisor / 2n) / scaleDivisor;
  const whole = rounded / 10_000n;
  const fraction = (rounded % 10_000n).toString().padStart(GRAM_DISPLAY_DECIMALS, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
}

/** Exact gram input string (up to 6 decimals, trailing zeros trimmed) for form defaults. */
export function formatGramsForInput(ug: bigint): string {
  if (ug < 0n) return "";
  const whole = ug / UG_PER_GRAM;
  const fraction = (ug % UG_PER_GRAM).toString().padStart(6, "0").replace(/0+$/, "");
  return fraction ? `${whole.toString()}.${fraction}` : whole.toString();
}

export function isValidOracleDecimals(decimals: number): boolean {
  return Number.isInteger(decimals) && decimals >= 0 && decimals <= MAX_ORACLE_DECIMALS;
}

function formatScaledInteger(units: bigint, fractionDigits: number): string {
  const negative = units < 0n;
  const abs = negative ? -units : units;
  if (fractionDigits <= 0) return `${negative ? "-" : ""}${abs.toString()}`;
  const scale = 10n ** BigInt(fractionDigits);
  const whole = abs / scale;
  const fraction = (abs % scale).toString().padStart(fractionDigits, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
}

/** Format a raw oracle price (USD per troy ounce) with fixed decimals, half-up. */
export function formatUsdPricePerOunce(
  price: bigint,
  decimals: number,
  fractionDigits = 2,
): string {
  if (price < 0n || !isValidOracleDecimals(decimals)) {
    throw new Error("Invalid price snapshot");
  }
  const den = 10n ** BigInt(decimals);
  const scale = 10n ** BigInt(fractionDigits);
  const rounded = (2n * price * scale + den) / (2n * den);
  return formatScaledInteger(rounded, fractionDigits);
}

/** Convert the raw oracle price to USD per gram of gold, rounded half-up. */
export function formatUsdPricePerGram(
  price: bigint,
  decimals: number,
  fractionDigits = 2,
): string {
  if (price < 0n || !isValidOracleDecimals(decimals)) {
    throw new Error("Invalid price snapshot");
  }
  const scale = 10n ** BigInt(fractionDigits);
  const numerator = price * 10_000_000n * scale;
  const denominator = 10n ** BigInt(decimals) * TROY_OUNCE_FACTOR;
  const rounded = (2n * numerator + denominator) / (2n * denominator);
  return formatScaledInteger(rounded, fractionDigits);
}

/** Format a basis-point tolerance as a compact percentage, e.g. 100 -> "1". */
export function formatTolerancePercent(bps: number): string {
  if (!Number.isInteger(bps) || bps < 0) return "0";
  const whole = Math.floor(bps / 100);
  const fraction = String(bps % 100)
    .padStart(2, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

function conversionFactors(
  price: bigint,
  decimals: number,
): { gold: bigint; price: bigint } | null {
  if (price <= 0n || !isValidOracleDecimals(decimals)) return null;
  const usdcDecimals = 8;
  const scale = 10n ** BigInt(Math.abs(decimals - usdcDecimals));
  if (decimals >= usdcDecimals) {
    return { gold: TROY_OUNCE_FACTOR * scale, price };
  }
  return { gold: TROY_OUNCE_FACTOR, price: price * scale };
}

/** Micrograms -> USDC units, rounding up, mirroring the contract's ug_to_usdc. */
export function ugToUsdcCeil(ug: bigint, price: bigint, decimals: number): bigint {
  if (ug < 0n) throw new Error("Negative gram amount");
  const factors = conversionFactors(price, decimals);
  if (!factors) throw new Error("Invalid price snapshot");
  const numerator = ug * factors.price;
  const quotient = numerator / factors.gold;
  const remainder = numerator % factors.gold;
  return quotient + (remainder === 0n ? 0n : 1n);
}

/** USDC units -> micrograms, rounding down, mirroring the contract's usdc_to_ug. */
export function usdcToUgFloor(amount: bigint, price: bigint, decimals: number): bigint {
  if (amount < 0n) throw new Error("Negative USDC amount");
  const factors = conversionFactors(price, decimals);
  if (!factors) throw new Error("Invalid price snapshot");
  return (amount * factors.gold) / factors.price;
}

/** Validate a loan ID path segment as a positive decimal integer. */
export function parseLoanId(input: string): bigint | null {
  const trimmed = input.trim();
  if (!/^[1-9]\d{0,18}$/.test(trimmed)) return null;
  const value = BigInt(trimmed);
  return value > 0n ? value : null;
}

export interface ParsedLocalDateTime {
  date: Date;
  unixSeconds: bigint;
}

/**
 * Parse a datetime-local value in the browser's local timezone. Returns null
 * for malformed or non-existent calendar values.
 */
export function parseLocalDateTimeInput(value: string): ParsedLocalDateTime | null {
  const match = value
    .trim()
    .match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] ? Number(match[6]) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  const date = new Date(year, month - 1, day, hour, minute, second, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute ||
    date.getSeconds() !== second
  ) {
    return null;
  }
  return { date, unixSeconds: BigInt(Math.floor(date.getTime() / 1000)) };
}

export function localTimeZoneLabel(date: Date = new Date()): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "local";
    return zone;
  } catch {
    return "local";
  }
}

export function formatDateTimeWithZone(
  unixSeconds: bigint,
  language: "id" | "en",
): string {
  const ms = Number(unixSeconds) * 1000;
  if (!Number.isFinite(ms)) return unixSeconds.toString();
  try {
    return new Intl.DateTimeFormat(language === "id" ? "id-ID" : "en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString();
  }
}

/** Format MSK/local datetime input value for a default date (not used as a tx arg). */
export function toLocalDateTimeInputValue(date: Date): string {
  const pad = (value: number) => value.toString().padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}
