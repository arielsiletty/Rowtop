import { describe, expect, it } from "vitest";
import {
  explorerUrl,
  formatUsdcAmount,
  formatUsdcStroops,
  formatUsdcUnits,
  isLikelyContractId,
  parseUsdcToStroops,
  shortAddress,
  truncateHash,
} from "@/lib/format";

describe("USDC amount helpers", () => {
  it("parses decimal strings to stroops without floats", () => {
    expect(parseUsdcToStroops("1")).toBe(10_000_000n);
    expect(parseUsdcToStroops("0.0000001")).toBe(1n);
    expect(parseUsdcToStroops("12.3456789")).toBe(123_456_789n);
    expect(parseUsdcToStroops("  0.5  ")).toBe(5_000_000n);
  });

  it("rejects invalid, zero, negative, over-precision and oversized amounts", () => {
    for (const bad of ["", "0", "0.0000000", "-1", "1.12345678", "1,5", "abc", "1e7", ".5"]) {
      expect(() => parseUsdcToStroops(bad), bad).toThrow();
    }
    expect(() => parseUsdcToStroops("100000001")).toThrow(/terlalu besar/);
  });

  it("formats stroops/units without trailing zero noise", () => {
    expect(formatUsdcStroops(10_000_000n)).toBe("1");
    expect(formatUsdcStroops(1n)).toBe("0.0000001");
    expect(formatUsdcStroops(123_456_789n)).toBe("12.3456789");
    expect(formatUsdcStroops(0n)).toBe("0");
    expect(formatUsdcUnits(150n, 2)).toBe("1.5");
    expect(formatUsdcUnits(-150n, 2)).toBe("-1.5");
    expect(formatUsdcAmount("1.2300000")).toBe("1.23");
    expect(formatUsdcAmount("not-a-number")).toBe("not-a-number");
  });
});

describe("address and hash display helpers", () => {
  const contract = "CC5DBXGR43JMNGZSKP2LJ5BXWASKQUZNXFMABAGWMSONFVTVCGEXFCOF";

  it("validates Stellar contract IDs", () => {
    expect(isLikelyContractId(contract)).toBe(true);
    expect(isLikelyContractId(` ${contract} `)).toBe(true);
    expect(isLikelyContractId("G" + contract.slice(1))).toBe(false);
    expect(isLikelyContractId("Cshort")).toBe(false);
  });

  it("shortens addresses and hashes predictably", () => {
    expect(shortAddress(contract, 6, 5)).toBe("CC5DBX…XFCOF");
    expect(shortAddress(undefined)).toBe("—");
    expect(shortAddress("short")).toBe("short");
    const hash = "a".repeat(64);
    expect(truncateHash(hash, 8, 6)).toBe("aaaaaaaa…aaaaaa");
    expect(truncateHash(undefined)).toBe("—");
    expect(truncateHash("abc")).toBe("abc");
  });

  it("builds testnet explorer links", () => {
    const hash = "b".repeat(64);
    expect(explorerUrl(hash)).toBe(`https://stellar.expert/explorer/testnet/tx/${hash}`);
  });
});
