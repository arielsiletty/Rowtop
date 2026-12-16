import {
  Address,
  Transaction,
  TransactionBuilder,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { PublicConfig } from "../config";

export const RELAY_ACTIONS = ["wallet-deploy", "usdc-transfer", "rowtop-action"] as const;
export type RelayAction = (typeof RELAY_ACTIONS)[number];

export interface RelayRequest {
  action: RelayAction;
  xdr: string;
  idempotencyKey: string;
}

export interface ValidatedRelayRequest extends RelayRequest {
  summary: {
    action: RelayAction;
    authCount: number;
    target: string;
    functionName?: string;
  };
}

export type RelayValidationCode =
  | "INVALID_JSON"
  | "INVALID_REQUEST"
  | "INVALID_IDEMPOTENCY_KEY"
  | "INVALID_XDR"
  | "UNSUPPORTED_ACTION"
  | "UNSUPPORTED_TRANSACTION"
  | "ENVELOPE_EXPIRED"
  | "UNSUPPORTED_FUNCTION"
  | "INVALID_ARGUMENT"
  | "SOURCE_ACCOUNT_AUTH_DISALLOWED"
  | "ENVELOPE_SIGNATURE_DISALLOWED";

export class RelayValidationError extends Error {
  readonly code: RelayValidationCode;
  readonly status: number;
  constructor(code: RelayValidationCode, message: string, status = 400) {
    super(message);
    this.name = "RelayValidationError";
    this.code = code;
    this.status = status;
  }
}

const ROWTOP_ACTION_ARITY: Record<string, number> = {
  propose: 4,
  accept: 1,
  fund: 2,
  repay: 3,
  forgive: 2,
  cancel: 1,
};

export const MAX_XDR_LENGTH = 180_000;
const MAX_AUTH_ENTRIES = 8;
const MAX_AUTH_INVOCATIONS = 32;
const MAX_AUTH_DEPTH = 8;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
  );
}

function invocationContract(v: xdr.ScVal): string | null {
  try {
    if (v.switch().name !== "scvAddress") return null;
    return Address.fromScAddress(v.address()).toString();
  } catch {
    return null;
  }
}

function validatePositiveI128(v: xdr.ScVal, label: string): void {
  if (v.switch().name !== "scvI128") {
    throw new RelayValidationError("INVALID_ARGUMENT", `${label} harus bertipe i128`);
  }
  let native: unknown;
  try {
    native = scValToNative(v);
  } catch {
    throw new RelayValidationError("INVALID_ARGUMENT", `${label} tidak dapat dibaca`);
  }
  if (typeof native !== "bigint" || native <= 0n) {
    throw new RelayValidationError("INVALID_ARGUMENT", `${label} harus positif`);
  }
}

function validateInvokeCall(
  invoke: xdr.InvokeContractArgs,
  action: RelayAction,
  config: PublicConfig,
): { target: string; functionName: string } {
  const contractAddress = Address.fromScAddress(invoke.contractAddress()).toString();
  const functionName = Buffer.from(invoke.functionName()).toString("utf8");
  const args = invoke.args();

  if (action === "usdc-transfer") {
    if (contractAddress !== config.usdcContractId || functionName !== "transfer") {
      throw new RelayValidationError(
        "UNSUPPORTED_FUNCTION",
        "Aksi ini hanya mengizinkan transfer USDC testnet",
      );
    }
    if (args.length !== 3) {
      throw new RelayValidationError("INVALID_ARGUMENT", "transfer USDC membutuhkan 3 argumen");
    }
    const from = invocationContract(args[0]);
    const to = invocationContract(args[1]);
    if (!from || !from.startsWith("C")) {
      throw new RelayValidationError(
        "INVALID_ARGUMENT",
        "Pengirim transfer harus alamat dompet kontrak",
      );
    }
    if (!to) {
      throw new RelayValidationError("INVALID_ARGUMENT", "Penerima transfer tidak valid");
    }
    validatePositiveI128(args[2], "Jumlah transfer");
    return { target: contractAddress, functionName };
  }

  if (action === "rowtop-action") {
    if (contractAddress !== config.rowtopContractId) {
      throw new RelayValidationError(
        "UNSUPPORTED_FUNCTION",
        "Aksi ini hanya mengizinkan fungsi kontrak Rowtop testnet",
      );
    }
    const arity = ROWTOP_ACTION_ARITY[functionName];
    if (arity === undefined) {
      throw new RelayValidationError(
        "UNSUPPORTED_FUNCTION",
        "Fungsi Rowtop ini tidak diizinkan melalui relayer",
      );
    }
    if (args.length !== arity) {
      throw new RelayValidationError(
        "INVALID_ARGUMENT",
        `${functionName} membutuhkan ${arity} argumen`,
      );
    }
    return { target: contractAddress, functionName };
  }

  throw new RelayValidationError(
    "UNSUPPORTED_FUNCTION",
    "Aksi tidak cocok dengan fungsi transaksi",
  );
}

function validateAuthorizedInvocation(
  invocation: xdr.SorobanAuthorizedInvocation,
  action: RelayAction,
  config: PublicConfig,
  depth = 0,
  counter = { count: 0 },
): void {
  if (depth > MAX_AUTH_DEPTH || ++counter.count > MAX_AUTH_INVOCATIONS) {
    throw new RelayValidationError("UNSUPPORTED_TRANSACTION", "Pohon otorisasi terlalu besar");
  }
  const fn = invocation.function();
  const fnType = fn.switch().name;
  if (fnType === "sorobanAuthorizedFunctionTypeContractFn") {
    const call = fn.contractFn();
    if (action === "rowtop-action" && depth > 0) {
      // Funding a Rowtop loan nests the lender wallet's USDC transfer inside
      // the Rowtop authorization tree. Only the configured USDC transfer may
      // appear as a sub-invocation.
      validateInvokeCall(call, "usdc-transfer", config);
    } else {
      validateInvokeCall(call, action, config);
    }
  } else if (fnType === "sorobanAuthorizedFunctionTypeCreateContractV2HostFn") {
    if (action !== "wallet-deploy") {
      throw new RelayValidationError(
        "UNSUPPORTED_FUNCTION",
        "Pembuatan kontrak hanya diizinkan untuk deploy dompet",
      );
    }
    validateDeployExecutable(fn.createContractV2HostFn(), config);
  } else {
    throw new RelayValidationError(
      "UNSUPPORTED_FUNCTION",
      "Jenis otorisasi ini tidak diizinkan",
    );
  }
  for (const sub of invocation.subInvocations()) {
    validateAuthorizedInvocation(sub, action, config, depth + 1, counter);
  }
}

function validateDeployExecutable(args: xdr.CreateContractArgsV2, config: PublicConfig): void {
  const executable = args.executable();
  if (executable.switch().name !== "contractExecutableWasm") {
    throw new RelayValidationError(
      "UNSUPPORTED_FUNCTION",
      "Deploy hanya boleh memakai WASM dompet passkey",
    );
  }
  const wasmHash = executable.wasmHash().toString("hex").toLowerCase();
  if (wasmHash !== config.walletWasmHash) {
    throw new RelayValidationError(
      "UNSUPPORTED_FUNCTION",
      "Hash WASM dompet tidak sesuai konfigurasi testnet",
    );
  }
}

function validateAuthEntries(
  entries: xdr.SorobanAuthorizationEntry[],
  action: RelayAction,
  config: PublicConfig,
  expectedTopLevel?: { createContractV2?: xdr.CreateContractArgsV2; invoke?: xdr.InvokeContractArgs },
): void {
  if (entries.length === 0 || entries.length > MAX_AUTH_ENTRIES) {
    throw new RelayValidationError(
      "UNSUPPORTED_TRANSACTION",
      "Transaksi harus memiliki 1–8 entri otorisasi",
    );
  }
  for (const entry of entries) {
    const credentialType = entry.credentials().switch().name;
    if (credentialType === "sorobanCredentialsSourceAccount") {
      throw new RelayValidationError(
        "SOURCE_ACCOUNT_AUTH_DISALLOWED",
        "Relayer tidak menerima otorisasi source-account",
      );
    }
    if (
      credentialType !== "sorobanCredentialsAddress" &&
      credentialType !== "sorobanCredentialsAddressV2"
    ) {
      throw new RelayValidationError(
        "UNSUPPORTED_TRANSACTION",
        "Kredensial otorisasi tidak didukung",
      );
    }
    const root = entry.rootInvocation();
    validateAuthorizedInvocation(root, action, config);
    const rootFn = root.function();
    if (action === "wallet-deploy" && expectedTopLevel?.createContractV2) {
      if (rootFn.switch().name !== "sorobanAuthorizedFunctionTypeCreateContractV2HostFn") {
        throw new RelayValidationError(
          "UNSUPPORTED_TRANSACTION",
          "Entri otorisasi deploy tidak cocok dengan operasi",
        );
      }
      const rootArgs = rootFn.createContractV2HostFn();
      if (
        !Buffer.from(rootArgs.toXDR()).equals(
          Buffer.from(expectedTopLevel.createContractV2.toXDR()),
        )
      ) {
        throw new RelayValidationError(
          "UNSUPPORTED_TRANSACTION",
          "Entri otorisasi deploy tidak cocok dengan operasi",
        );
      }
    }
    if (action !== "wallet-deploy" && expectedTopLevel?.invoke) {
      if (rootFn.switch().name !== "sorobanAuthorizedFunctionTypeContractFn") {
        throw new RelayValidationError(
          "UNSUPPORTED_TRANSACTION",
          "Entri otorisasi kontrak tidak cocok dengan operasi",
        );
      }
    }
  }
}

/** Validate the JSON body shape before touching XDR. */
export function parseRelayRequestBody(body: unknown): RelayRequest {
  if (!isPlainObject(body)) {
    throw new RelayValidationError("INVALID_REQUEST", "Body harus berupa objek JSON");
  }
  const keys = Object.keys(body);
  if (keys.some((key) => !["action", "xdr", "idempotencyKey"].includes(key))) {
    throw new RelayValidationError("INVALID_REQUEST", "Field permintaan tidak dikenal");
  }
  const { action, xdr: xdrBody, idempotencyKey } = body;
  if (action !== "wallet-deploy" && action !== "usdc-transfer" && action !== "rowtop-action") {
    throw new RelayValidationError("UNSUPPORTED_ACTION", "Aksi relayer tidak didukung");
  }
  if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)) {
    throw new RelayValidationError(
      "INVALID_IDEMPOTENCY_KEY",
      "idempotencyKey harus 16–128 karakter acak yang aman",
    );
  }
  if (
    typeof xdrBody !== "string" ||
    xdrBody.length < 20 ||
    xdrBody.length > MAX_XDR_LENGTH ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(xdrBody)
  ) {
    throw new RelayValidationError("INVALID_XDR", "Transaksi XDR tidak valid");
  }
  return { action, xdr: xdrBody, idempotencyKey };
}

/**
 * Parse and strictly validate a transaction before it reaches the relayer.
 * Only testnet wallet deploys, USDC transfers and allowlisted Rowtop mutations
 * are accepted; source-account auth and envelope signatures are rejected.
 */
export function validateRelayRequest(
  body: unknown,
  config: PublicConfig,
  nowMs: number = Date.now(),
): ValidatedRelayRequest {
  const parsed = parseRelayRequestBody(body);

  let tx: Transaction;
  try {
    const parsedTx = TransactionBuilder.fromXDR(parsed.xdr, config.networkPassphrase);
    if (!(parsedTx instanceof Transaction)) {
      throw new RelayValidationError(
        "UNSUPPORTED_TRANSACTION",
        "Fee-bump envelope tidak didukung; kirim transaksi biasa",
      );
    }
    tx = parsedTx;
  } catch (error) {
    if (error instanceof RelayValidationError) throw error;
    throw new RelayValidationError("INVALID_XDR", "Transaksi XDR tidak dapat dibaca");
  }

  if (tx.signatures.length > 0) {
    throw new RelayValidationError(
      "ENVELOPE_SIGNATURE_DISALLOWED",
      "Envelope yang sudah ditandatangani tidak diizinkan melalui jalur ini",
    );
  }
  if (tx.timeBounds && tx.timeBounds.maxTime !== "0") {
    const maxTime = Number(tx.timeBounds.maxTime);
    if (!Number.isSafeInteger(maxTime) || maxTime <= Math.floor(nowMs / 1000)) {
      throw new RelayValidationError(
        "ENVELOPE_EXPIRED",
        "Envelope sudah kedaluwarsa; simulasi ulang dan tanda tangani transaksi baru",
        409,
      );
    }
  }
  if (tx.operations.length !== 1) {
    throw new RelayValidationError(
      "UNSUPPORTED_TRANSACTION",
      "Relayer hanya menerima transaksi dengan satu operasi",
    );
  }
  const op = tx.operations[0];
  if (op.type !== "invokeHostFunction") {
    throw new RelayValidationError(
      "UNSUPPORTED_TRANSACTION",
      "Relayer hanya menerima operasi invokeHostFunction",
    );
  }

  const func = op.func;
  const fnType = func.switch().name;
  if (parsed.action === "wallet-deploy") {
    if (fnType !== "hostFunctionTypeCreateContractV2") {
      throw new RelayValidationError(
        "UNSUPPORTED_FUNCTION",
        "Aksi deploy harus membuat kontrak dompet passkey",
      );
    }
    const createArgs = func.createContractV2();
    validateDeployExecutable(createArgs, config);
    validateAuthEntries(op.auth ?? [], parsed.action, config, {
      createContractV2: createArgs,
    });
    return {
      ...parsed,
      summary: {
        action: parsed.action,
        authCount: (op.auth ?? []).length,
        target: "wallet-wasm",
      },
    };
  }

  if (fnType !== "hostFunctionTypeInvokeContract") {
    throw new RelayValidationError(
      "UNSUPPORTED_FUNCTION",
      "Aksi ini harus memanggil kontrak yang diizinkan",
    );
  }
  const invokeArgs = func.invokeContract();
  const { target, functionName } = validateInvokeCall(invokeArgs, parsed.action, config);
  validateAuthEntries(op.auth ?? [], parsed.action, config, { invoke: invokeArgs });

  return {
    ...parsed,
    summary: {
      action: parsed.action,
      authCount: (op.auth ?? []).length,
      target,
      functionName,
    },
  };
}

export function relayErrorMessageFor(code: RelayValidationCode): string {
  switch (code) {
    case "ENVELOPE_EXPIRED":
      return "Transaksi kedaluwarsa. Simulasikan ulang lalu tanda tangani transaksi baru.";
    case "INVALID_XDR":
      return "Transaksi tidak dapat dibaca.";
    case "UNSUPPORTED_FUNCTION":
    case "UNSUPPORTED_ACTION":
    case "UNSUPPORTED_TRANSACTION":
      return "Transaksi tidak termasuk skenario testnet yang diizinkan.";
    default:
      return "Permintaan relayer tidak valid.";
  }
}
