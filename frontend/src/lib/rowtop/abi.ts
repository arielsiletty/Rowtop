import type { AssembledTransaction, MethodOptions, Result as RustResult } from "@stellar/stellar-sdk/contract";

export type LoanStatus = "Proposed" | "Accepted" | "Active" | "Repaid" | "Cancelled";

export const LOAN_STATUSES: readonly LoanStatus[] = [
  "Proposed",
  "Accepted",
  "Active",
  "Repaid",
  "Cancelled",
];

export interface Loan {
  loanId: bigint;
  lender: string;
  borrower: string;
  principalUg: bigint;
  remainingUg: bigint;
  dueTs: bigint;
  status: LoanStatus;
}

export interface RawLoan {
  lender: string;
  borrower: string;
  principal_ug: bigint;
  remaining_ug: bigint;
  due_ts: bigint;
  status: { tag?: string } | string;
}

export interface RowtopContract {
  propose: (args: {
    lender: string;
    borrower: string;
    principal_ug: bigint;
    due_ts: bigint;
  }, options?: MethodOptions) => Promise<AssembledTransaction<RustResult<bigint, { message: string }>>>;
  accept: (args: { loan_id: bigint }, options?: MethodOptions) => Promise<AssembledTransaction<RustResult<null, { message: string }>>>;
  fund: (args: { loan_id: bigint; max_amount: bigint }, options?: MethodOptions) => Promise<AssembledTransaction<RustResult<null, { message: string }>>>;
  repay: (args: { loan_id: bigint; amount: bigint; min_ug: bigint }, options?: MethodOptions) => Promise<AssembledTransaction<RustResult<bigint, { message: string }>>>;
  forgive: (args: { loan_id: bigint; ug: bigint }, options?: MethodOptions) => Promise<AssembledTransaction<RustResult<null, { message: string }>>>;
  cancel: (args: { loan_id: bigint }, options?: MethodOptions) => Promise<AssembledTransaction<RustResult<null, { message: string }>>>;
  get_loan: (args: { loan_id: bigint }, options?: MethodOptions) => Promise<AssembledTransaction<RustResult<RawLoan, { message: string }>>>;
  quote: (args: { amount: bigint }, options?: MethodOptions) => Promise<AssembledTransaction<RustResult<bigint, { message: string }>>>;
}

export interface OracleContract {
  decimals: (options?: MethodOptions) => Promise<AssembledTransaction<number>>;
  lastprice: (args: {
    asset: { tag: "Other"; values: [string] };
  }, options?: MethodOptions) => Promise<AssembledTransaction<{ price: bigint; timestamp: bigint } | null | undefined>>;
}

function toBigInt(value: unknown, field: string): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return BigInt(value);
  throw new Error(`Nilai ${field} dari kontrak tidak berupa integer`);
}

export function normalizeLoanStatus(value: RawLoan["status"]): LoanStatus {
  const tag = typeof value === "string" ? value : value?.tag;
  if (LOAN_STATUSES.includes(tag as LoanStatus)) return tag as LoanStatus;
  throw new Error(`Status pinjaman tidak dikenal: ${String(tag)}`);
}

export function normalizeLoan(raw: RawLoan, loanId: bigint): Loan {
  if (typeof raw.lender !== "string" || typeof raw.borrower !== "string") {
    throw new Error("Pihak pinjaman tidak valid");
  }
  return {
    loanId,
    lender: raw.lender,
    borrower: raw.borrower,
    principalUg: toBigInt(raw.principal_ug, "principal_ug"),
    remainingUg: toBigInt(raw.remaining_ug, "remaining_ug"),
    dueTs: toBigInt(raw.due_ts, "due_ts"),
    status: normalizeLoanStatus(raw.status),
  };
}

export const ROWTOP_ERROR_NAMES: Record<number, string> = {
  1: "InvalidConfig",
  2: "NegativeAmount",
  3: "OracleUnavailable",
  4: "PriceMissing",
  5: "InvalidPrice",
  6: "FuturePrice",
  7: "StalePrice",
  8: "UnsupportedDecimals",
  9: "Overflow",
  10: "InvalidParties",
  11: "PrincipalTooSmall",
  12: "InvalidDueDate",
  13: "LoanNotFound",
  14: "InvalidLoanStatus",
  15: "MissingLoanCounter",
  16: "InvalidMaxAmount",
  17: "FundingLimitExceeded",
  18: "TransferFailed",
  19: "InvalidRepaymentAmount",
  20: "InvalidMinUg",
  21: "InvalidRemainingBalance",
  22: "RepaymentTooSmall",
  23: "RepaymentSlippage",
  24: "InvalidForgivenessAmount",
  25: "ForgivenessExceedsBalance",
};
