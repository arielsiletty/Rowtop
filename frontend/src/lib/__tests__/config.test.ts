import { describe, expect, it } from "vitest";
import {
  ConfigError,
  DEFAULT_TESTNET_CONFIG,
  MAINNET_NETWORK_PASSPHRASE,
  TESTNET_NETWORK_PASSPHRASE,
  getPublicConfig,
  getRelayerConfig,
  isRelayerConfigured,
} from "@/lib/config";

const VALID_RELAYER_ENV = {
  RELAYER_API_KEY: "test-key-0123456789abcdef",
  RELAYER_BASE_URL: "https://channels.openzeppelin.com/testnet",
};

function expectConfigError(fn: () => unknown, field: string): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).field).toBe(field);
    return;
  }
  throw new Error(`Expected ConfigError for ${field}`);
}

describe("getPublicConfig", () => {
  it("returns validated testnet defaults for an empty env", () => {
    const config = getPublicConfig({});
    expect(config).toEqual({
      rpcUrl: "https://soroban-testnet.stellar.org",
      networkPassphrase: TESTNET_NETWORK_PASSPHRASE,
      rowtopContractId: DEFAULT_TESTNET_CONFIG.rowtopContractId,
      oracleContractId: DEFAULT_TESTNET_CONFIG.oracleContractId,
      usdcContractId: DEFAULT_TESTNET_CONFIG.usdcContractId,
      walletWasmHash: DEFAULT_TESTNET_CONFIG.walletWasmHash,
      appOrigin: "http://localhost:3000",
      rpId: "localhost",
      deploymentLedger: 6_281_232,
      repaySlippageBps: 100,
      timeoutInSeconds: 30,
    });
  });

  it("validates deployment ledger and repayment slippage bounds", () => {
    const config = getPublicConfig({
      NEXT_PUBLIC_DEPLOYMENT_LEDGER: "7000000",
      NEXT_PUBLIC_REPAY_SLIPPAGE_BPS: "250",
    });
    expect(config.deploymentLedger).toBe(7_000_000);
    expect(config.repaySlippageBps).toBe(250);
    expect(getPublicConfig({ NEXT_PUBLIC_REPAY_SLIPPAGE_BPS: "0" }).repaySlippageBps).toBe(0);
    expect(getPublicConfig({ NEXT_PUBLIC_REPAY_SLIPPAGE_BPS: "5000" }).repaySlippageBps).toBe(5000);
    for (const bad of ["abc", "0", "-1", "1.5", "10000000000"]) {
      expectConfigError(
        () => getPublicConfig({ NEXT_PUBLIC_DEPLOYMENT_LEDGER: bad }),
        "NEXT_PUBLIC_DEPLOYMENT_LEDGER",
      );
    }
    for (const bad of ["abc", "-1", "5001", "1.5"]) {
      expectConfigError(
        () => getPublicConfig({ NEXT_PUBLIC_REPAY_SLIPPAGE_BPS: bad }),
        "NEXT_PUBLIC_REPAY_SLIPPAGE_BPS",
      );
    }
  });

  it("normalizes wasm hash casing and trims trailing origin slashes", () => {
    const config = getPublicConfig({
      NEXT_PUBLIC_RPC_URL: " https://soroban-testnet.stellar.org ",
      NEXT_PUBLIC_WALLET_WASM_HASH: "ABCDEF" + "0".repeat(58),
      NEXT_PUBLIC_APP_ORIGIN: "https://demo.rowtop.example/",
      NEXT_PUBLIC_RP_ID: "DEMO.ROWTOP.EXAMPLE",
    });
    expect(config.walletWasmHash).toBe("abcdef" + "0".repeat(58));
    expect(config.appOrigin).toBe("https://demo.rowtop.example");
    expect(config.rpId).toBe("demo.rowtop.example");
  });

  it("rejects mainnet network passphrase", () => {
    expectConfigError(
      () => getPublicConfig({ NEXT_PUBLIC_NETWORK_PASSPHRASE: MAINNET_NETWORK_PASSPHRASE }),
      "NEXT_PUBLIC_NETWORK_PASSPHRASE",
    );
  });

  it("rejects unknown network passphrase", () => {
    expectConfigError(
      () => getPublicConfig({ NEXT_PUBLIC_NETWORK_PASSPHRASE: "Some Other Network" }),
      "NEXT_PUBLIC_NETWORK_PASSPHRASE",
    );
  });

  it("rejects non-testnet RPC hosts and paths", () => {
    expectConfigError(
      () => getPublicConfig({ NEXT_PUBLIC_RPC_URL: "https://soroban-mainnet.stellar.org" }),
      "NEXT_PUBLIC_RPC_URL",
    );
    expectConfigError(
      () =>
        getPublicConfig({
          NEXT_PUBLIC_RPC_URL: "https://soroban-testnet.stellar.org/soroban/rpc",
        }),
      "NEXT_PUBLIC_RPC_URL",
    );
    expectConfigError(
      () => getPublicConfig({ NEXT_PUBLIC_RPC_URL: "http://soroban-testnet.stellar.org" }),
      "NEXT_PUBLIC_RPC_URL",
    );
  });

  it("rejects RPC URLs with credentials", () => {
    expectConfigError(
      () =>
        getPublicConfig({
          NEXT_PUBLIC_RPC_URL: "https://user:pass@soroban-testnet.stellar.org",
        }),
      "NEXT_PUBLIC_RPC_URL",
    );
  });

  it("allows http only for localhost demo origins", () => {
    expect(getPublicConfig({}).appOrigin).toBe("http://localhost:3000");
    expectConfigError(
      () => getPublicConfig({ NEXT_PUBLIC_APP_ORIGIN: "http://demo.rowtop.example" }),
      "NEXT_PUBLIC_APP_ORIGIN",
    );
    expectConfigError(
      () =>
        getPublicConfig({
          NEXT_PUBLIC_APP_ORIGIN: "https://demo.rowtop.example/path",
          NEXT_PUBLIC_RP_ID: "demo.rowtop.example",
        }),
      "NEXT_PUBLIC_APP_ORIGIN",
    );
  });

  it("requires the RP ID to match the app origin hostname", () => {
    expectConfigError(
      () =>
        getPublicConfig({
          NEXT_PUBLIC_APP_ORIGIN: "https://demo.rowtop.example",
          NEXT_PUBLIC_RP_ID: "localhost",
        }),
      "NEXT_PUBLIC_RP_ID",
    );
    expectConfigError(
      () => getPublicConfig({ NEXT_PUBLIC_RP_ID: "bad rp id" }),
      "NEXT_PUBLIC_RP_ID",
    );
  });

  it("validates contract IDs and WASM hash format", () => {
    expectConfigError(
      () => getPublicConfig({ NEXT_PUBLIC_ROWTOP_CONTRACT_ID: "GABC" }),
      "NEXT_PUBLIC_ROWTOP_CONTRACT_ID",
    );
    expectConfigError(
      () => getPublicConfig({ NEXT_PUBLIC_ORACLE_CONTRACT_ID: "C123" }),
      "NEXT_PUBLIC_ORACLE_CONTRACT_ID",
    );
    expectConfigError(
      () => getPublicConfig({ NEXT_PUBLIC_USDC_CONTRACT_ID: "C123" }),
      "NEXT_PUBLIC_USDC_CONTRACT_ID",
    );
    expectConfigError(
      () => getPublicConfig({ NEXT_PUBLIC_WALLET_WASM_HASH: "not-a-hash" }),
      "NEXT_PUBLIC_WALLET_WASM_HASH",
    );
  });
});

describe("getRelayerConfig", () => {
  it("accepts the managed Channels testnet relayer", () => {
    const config = getRelayerConfig(VALID_RELAYER_ENV);
    expect(config).toEqual({
      baseUrl: "https://channels.openzeppelin.com/testnet",
      apiKey: VALID_RELAYER_ENV.RELAYER_API_KEY,
      timeoutMs: 45_000,
    });
    expect(isRelayerConfigured(VALID_RELAYER_ENV)).toBe(true);
  });

  it("requires a plausible API key and never echoes it in errors", () => {
    expectConfigError(() => getRelayerConfig({}), "RELAYER_API_KEY");
    const shortKey = "tiny-secret";
    try {
      getRelayerConfig({ RELAYER_API_KEY: shortKey });
      throw new Error("expected ConfigError");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as Error).message).not.toContain(shortKey);
    }
    expectConfigError(
      () => getRelayerConfig({ RELAYER_API_KEY: "abc def 01234567890123456789" }),
      "RELAYER_API_KEY",
    );
    expect(isRelayerConfigured({})).toBe(false);
  });

  it("only allows the testnet Channels endpoint over HTTPS", () => {
    expectConfigError(
      () =>
        getRelayerConfig({
          ...VALID_RELAYER_ENV,
          RELAYER_BASE_URL: "http://channels.openzeppelin.com/testnet",
        }),
      "RELAYER_BASE_URL",
    );
    expectConfigError(
      () =>
        getRelayerConfig({
          ...VALID_RELAYER_ENV,
          RELAYER_BASE_URL: "https://channels.openzeppelin.com/mainnet",
        }),
      "RELAYER_BASE_URL",
    );
    expectConfigError(
      () =>
        getRelayerConfig({
          ...VALID_RELAYER_ENV,
          RELAYER_BASE_URL: "https://evil.example/testnet",
        }),
      "RELAYER_BASE_URL",
    );
  });

  it("validates timeout bounds", () => {
    expect(getRelayerConfig({ ...VALID_RELAYER_ENV, RELAYER_TIMEOUT_MS: "5000" }).timeoutMs).toBe(
      5000,
    );
    expectConfigError(
      () => getRelayerConfig({ ...VALID_RELAYER_ENV, RELAYER_TIMEOUT_MS: "4999" }),
      "RELAYER_TIMEOUT_MS",
    );
    expectConfigError(
      () => getRelayerConfig({ ...VALID_RELAYER_ENV, RELAYER_TIMEOUT_MS: "120001" }),
      "RELAYER_TIMEOUT_MS",
    );
    expectConfigError(
      () => getRelayerConfig({ ...VALID_RELAYER_ENV, RELAYER_TIMEOUT_MS: "abc" }),
      "RELAYER_TIMEOUT_MS",
    );
  });
});
