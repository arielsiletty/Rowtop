import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Address, StrKey, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { getPublicConfig, type PublicConfig } from "@/lib/config";
import {
  compareLoanEvents,
  eventsForLoan,
  eventsForWallet,
  normalizeRowtopEvent,
  rowtopEventIdentity,
  type StoredLoanEvent,
} from "@/lib/rowtop/events";
import {
  INDEX_ARCHIVE_SOURCE,
  getLoanIndexData,
  readIndexStore,
  syncLoanIndex,
  type IndexerEventsResponse,
  type IndexerRpc,
  type IndexerRpcEvent,
  type IndexerRpcHealth,
  type IndexerTransactionsResponse,
} from "@/lib/rowtop/indexer";
import { describeLoanIndexWarnings } from "@/lib/rowtop/index";

const CONTRACT_ID = "CDKWC5RSF4J6ZFL3II2ASPDE7WTPAEAQYKJQBRF3AU7N3733DCWOFULD";
const LENDER = "CBIJTFBQEE62QKJURFJP25ORBQFSW44HUJ4IALWLPNX4WH57X6GR7OK5";
const BORROWER = "CC5PTD3H4GHD4A4UEVKGCIFAXQMP2E4Z47YW4CRGTISZYQSJUB54UJQ4";
const TX_HASH = "a".repeat(64);
const LOOKED_UP_HASH = "b".repeat(64);

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function makeTempStorePath(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "rowtop-index-"));
  tempDirs.push(dir);
  return path.join(dir, "loan-index.json");
}

function testConfig(overrides: Record<string, string> = {}): PublicConfig {
  return getPublicConfig({
    NEXT_PUBLIC_DEPLOYMENT_LEDGER: "10",
    ...overrides,
  });
}

function mapEntry(key: string, val: xdr.ScVal): xdr.ScMapEntry {
  return new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val });
}

function addressVal(address: string): xdr.ScVal {
  return Address.fromString(address).toScVal();
}

function statusVal(status: string): xdr.ScVal {
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(status)]);
}

function repaidEventValue(overrides: Record<string, unknown> = {}): xdr.ScVal {
  const values = {
    lender: LENDER,
    borrower: BORROWER,
    ug_paid: 842_908n,
    remaining_ug: 4_157_092n,
    status: "Active",
    amount: 1_000_000_000n,
    price: 369_002_034_817_566_606n,
    price_decimals: 14,
    price_ts: 1_797_429_900n,
    ledger_ts: 1_797_430_019n,
    ...overrides,
  };
  return xdr.ScVal.scvMap([
    mapEntry("lender", addressVal(String(values.lender))),
    mapEntry("borrower", addressVal(String(values.borrower))),
    mapEntry("ug_paid", nativeToScVal(values.ug_paid, { type: "i128" })),
    mapEntry("remaining_ug", nativeToScVal(values.remaining_ug, { type: "i128" })),
    mapEntry("status", statusVal(String(values.status))),
    mapEntry("amount", nativeToScVal(values.amount, { type: "i128" })),
    mapEntry("price", nativeToScVal(values.price, { type: "i128" })),
    mapEntry("price_decimals", nativeToScVal(values.price_decimals, { type: "u32" })),
    mapEntry("price_ts", nativeToScVal(values.price_ts, { type: "u64" })),
    mapEntry("ledger_ts", nativeToScVal(values.ledger_ts, { type: "u64" })),
  ]);
}

function proposedEventValue(principal: bigint = 5_000_000n): xdr.ScVal {
  return xdr.ScVal.scvMap([
    mapEntry("lender", addressVal(LENDER)),
    mapEntry("borrower", addressVal(BORROWER)),
    mapEntry("principal_ug", nativeToScVal(principal, { type: "i128" })),
    mapEntry("remaining_ug", nativeToScVal(principal, { type: "i128" })),
    mapEntry("due_ts", nativeToScVal(1_800_000_000n, { type: "u64" })),
    mapEntry("status", statusVal("Proposed")),
    mapEntry("amount", nativeToScVal(0n, { type: "i128" })),
    mapEntry("ledger_ts", nativeToScVal(1_797_430_000n, { type: "u64" })),
  ]);
}

function rawEvent(overrides: Partial<IndexerRpcEvent> = {}): IndexerRpcEvent {
  return {
    id: "000000001234-0000000001",
    type: "contract",
    ledger: 20,
    ledgerClosedAt: "2026-12-17T00:00:00Z",
    transactionIndex: 1,
    operationIndex: 0,
    inSuccessfulContractCall: true,
    txHash: TX_HASH,
    contractId: CONTRACT_ID,
    topic: [xdr.ScVal.scvSymbol("repaid"), nativeToScVal(1n, { type: "u64" })],
    value: repaidEventValue(),
    ...overrides,
  };
}

function contractEventXdr(
  contractId: string,
  topics: xdr.ScVal[],
  data: xdr.ScVal,
): xdr.ContractEvent {
  return new xdr.ContractEvent({
    ext: new xdr.ExtensionPoint(0),
    contractId: StrKey.decodeContract(contractId) as unknown as xdr.Hash,
    type: xdr.ContractEventType.contract(),
    body: new xdr.ContractEventBody(0, new xdr.ContractEventV0({ topics, data })),
  });
}

function fakeRpc(handlers: {
  health: () => Promise<IndexerRpcHealth>;
  events: (request: { startLedger?: number; cursor?: string; limit: number }) => Promise<IndexerEventsResponse>;
  transactions?: (request: {
    startLedger?: number;
    cursor?: string;
    limit: number;
  }) => Promise<IndexerTransactionsResponse>;
}): IndexerRpc {
  return {
    getHealth: handlers.health,
    getEvents: (request) =>
      handlers.events({
        ...(request.startLedger !== undefined ? { startLedger: request.startLedger } : {}),
        ...(request.cursor !== undefined ? { cursor: request.cursor } : {}),
        limit: request.limit,
      }),
    ...(handlers.transactions ? { getTransactions: handlers.transactions } : {}),
  };
}

const NOW = Date.parse("2026-12-17T01:00:00Z");

describe("Rowtop event normalization", () => {
  it("normalizes a repaid event using the published ABI schema", () => {
    const normalized = normalizeRowtopEvent(
      {
        id: rawEvent().id,
        ledger: 20,
        ledgerClosedAt: "2026-12-17T00:00:00Z",
        transactionIndex: 1,
        operationIndex: 0,
        inSuccessfulContractCall: true,
        txHash: TX_HASH.toUpperCase(),
        contractId: CONTRACT_ID,
        topic: rawEvent().topic,
        value: repaidEventValue(),
      },
      CONTRACT_ID,
    );
    expect(normalized.schemaVersion).toBe(1);
    expect(normalized.type).toBe("repaid");
    expect(normalized.loanId).toBe("1");
    expect(normalized.lender).toBe(LENDER);
    expect(normalized.borrower).toBe(BORROWER);
    expect(normalized.status).toBe("Active");
    expect(normalized.remainingUg).toBe("4157092");
    expect(normalized.amount).toBe("1000000000");
    expect(normalized.ugPaid).toBe("842908");
    expect(normalized.price).toBe("369002034817566606");
    expect(normalized.priceDecimals).toBe(14);
    expect(normalized.priceTs).toBe("1797429900");
    expect(normalized.ledgerTs).toBe("1797430019");
    expect(normalized.txHash).toBe(TX_HASH);
    expect(normalized.hashSource).toBe("rpc-metadata");
  });

  it("normalizes every Rowtop event type from the v1 ABI map", () => {
    const common = (status: string, remaining: bigint = 4_000_000n): xdr.ScMapEntry[] => [
      mapEntry("lender", addressVal(LENDER)),
      mapEntry("borrower", addressVal(BORROWER)),
      mapEntry("remaining_ug", nativeToScVal(remaining, { type: "i128" })),
      mapEntry("status", statusVal(status)),
      mapEntry("amount", nativeToScVal(status === "Active" ? 1_000_000_000n : 0n, { type: "i128" })),
      mapEntry("ledger_ts", nativeToScVal(1_797_430_019n, { type: "u64" })),
    ];
    const cases: Array<{
      type: string;
      entries: xdr.ScMapEntry[];
      check: (event: StoredLoanEvent) => void;
    }> = [
      {
        type: "accepted",
        entries: common("Accepted"),
        check: (event) => {
          expect(event.status).toBe("Accepted");
          expect(event.price).toBeUndefined();
        },
      },
      {
        type: "funded",
        entries: [
          ...common("Active", 5_000_000n),
          mapEntry("principal_ug", nativeToScVal(5_000_000n, { type: "i128" })),
          mapEntry("price", nativeToScVal(369_002_034_817_566_606n, { type: "i128" })),
          mapEntry("price_decimals", nativeToScVal(14, { type: "u32" })),
          mapEntry("price_ts", nativeToScVal(1_797_429_900n, { type: "u64" })),
        ],
        check: (event) => {
          expect(event.type).toBe("funded");
          expect(event.principalUg).toBe("5000000");
          expect(event.price).toBe("369002034817566606");
          expect(event.priceDecimals).toBe(14);
        },
      },
      {
        type: "forgiven",
        entries: [
          ...common("Repaid", 0n),
          mapEntry("ug_forgiven", nativeToScVal(4_157_092n, { type: "i128" })),
        ],
        check: (event) => {
          expect(event.status).toBe("Repaid");
          expect(event.ugForgiven).toBe("4157092");
          expect(event.price).toBeUndefined();
        },
      },
      {
        type: "cancelled",
        entries: [
          ...common("Cancelled", 10_000n),
          mapEntry("principal_ug", nativeToScVal(10_000n, { type: "i128" })),
        ],
        check: (event) => {
          expect(event.status).toBe("Cancelled");
          expect(event.principalUg).toBe("10000");
        },
      },
    ];
    for (const item of cases) {
      const normalized = normalizeRowtopEvent(
        {
          ...rawEvent(),
          topic: [xdr.ScVal.scvSymbol(item.type), nativeToScVal(7n, { type: "u64" })],
          value: xdr.ScVal.scvMap(item.entries),
        },
        CONTRACT_ID,
      );
      expect(normalized.type).toBe(item.type);
      expect(normalized.loanId).toBe("7");
      item.check(normalized);
    }
  });

  it("leaves missing/invalid hashes empty instead of guessing", () => {
    const base = {
      id: "evt-2",
      ledger: 21,
      ledgerClosedAt: "2026-12-17T00:00:05Z",
      transactionIndex: 0,
      operationIndex: 0,
      contractId: CONTRACT_ID,
      topic: [xdr.ScVal.scvSymbol("proposed"), nativeToScVal(2n, { type: "u64" })],
      value: proposedEventValue(),
    };
    expect(normalizeRowtopEvent({ ...base, txHash: undefined }).txHash).toBeNull();
    expect(normalizeRowtopEvent({ ...base, txHash: "not-a-hash" }).hashSource).toBeNull();
  });

  it("rejects malformed events instead of storing guessed values", () => {
    expect(() =>
      normalizeRowtopEvent(
        {
          ...rawEvent(),
          topic: [xdr.ScVal.scvSymbol("unknown"), nativeToScVal(1n, { type: "u64" })],
        },
        CONTRACT_ID,
      ),
    ).toThrow();
    expect(() =>
      normalizeRowtopEvent(
        { ...rawEvent(), contractId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" },
        CONTRACT_ID,
      ),
    ).toThrow();
    expect(() =>
      normalizeRowtopEvent({ ...rawEvent(), inSuccessfulContractCall: false }, CONTRACT_ID),
    ).toThrow();
    expect(() =>
      normalizeRowtopEvent(
        { ...rawEvent(), value: repaidEventValue({ status: "Unknown" }) },
        CONTRACT_ID,
      ),
    ).toThrow();
  });

  it("sorts stably by ledger then transaction/operation order and filters by parties", () => {
    const mk = (id: string, ledger: number, tx: number, op: number, loanId = "1"): StoredLoanEvent => ({
      schemaVersion: 1,
      id,
      contractId: CONTRACT_ID,
      type: "accepted",
      ledger,
      ledgerClosedAt: "2026-12-17T00:00:00Z",
      ledgerTs: "1797430000",
      transactionIndex: tx,
      operationIndex: op,
      txHash: TX_HASH,
      hashSource: "rpc-metadata",
      loanId,
      lender: LENDER,
      borrower: BORROWER,
      status: "Accepted",
      remainingUg: "5000000",
      amount: "0",
    });
    const events = [
      mk("b", 2, 1, 0),
      mk("a", 2, 1, 0),
      mk("c", 2, 0, 5),
      mk("d", 1, 9, 9),
      mk("e", 3, 0, 0, "2"),
    ];
    const sorted = [...events].sort(compareLoanEvents).map((event) => event.id);
    expect(sorted).toEqual(["d", "c", "a", "b", "e"]);
    expect(eventsForLoan(events, "1").map((event) => event.id)).toEqual(["d", "c", "a", "b"]);
    expect(eventsForWallet(events, LENDER)).toHaveLength(5);
    expect(eventsForWallet(events, BORROWER).map((event) => event.id)).toEqual(["d", "c", "a", "b", "e"]);
    // Identity ignores IDs and hashes so validated tx lookup can match.
    const target = events[0]!;
    expect(rowtopEventIdentity({ ...target, id: "different", txHash: null })).toBe(
      rowtopEventIdentity(target),
    );
  });
});

describe("persistent event indexer", () => {
  it("backfills from deployment, dedupes by event ID, and keeps state across restart", async () => {
    const storagePath = await makeTempStorePath();
    const config = testConfig();
    const raw = rawEvent();
    const proposed = rawEvent({
      id: "000000001234-0000000002",
      ledger: 25,
      transactionIndex: 0,
      topic: [xdr.ScVal.scvSymbol("proposed"), nativeToScVal(2n, { type: "u64" })],
      value: proposedEventValue(),
    });
    let availableEvents = [raw, raw, proposed];
    const calls: Array<number | undefined> = [];
    const rpc = fakeRpc({
      health: async () => ({ latestLedger: 100, oldestLedger: 1, ledgerRetentionWindow: 120_960 }),
      events: async (request) => {
        calls.push(request.startLedger);
        const events =
          request.startLedger === undefined
            ? []
            : availableEvents.filter((event) => event.ledger >= request.startLedger!);
        return { events, cursor: "cur-1", latestLedger: 100, oldestLedger: 1 };
      },
    });

    const first = await syncLoanIndex({
      config,
      storagePath,
      rpc,
      now: () => NOW,
      pageLimit: 100,
    });
    expect(calls[0]).toBe(10);
    expect(first.events.map((event) => event.id)).toEqual([
      raw.id,
      proposed.id,
    ]);
    expect(first.checkpoint).toMatchObject({
      lastScannedLedger: 100,
      coverageStartLedger: 10,
      latestLedger: 100,
      oldestLedger: 1,
      retentionWindow: 120_960,
      gaps: [],
      skippedInvalidEvents: 0,
      lastSyncedAt: new Date(NOW).toISOString(),
    });

    // Simulate restart + RPC dedupe/duplicate redelivery + a new event later.
    availableEvents = [
      raw,
      raw,
      proposed,
      rawEvent({
        id: "000000001234-0000000003",
        ledger: 150,
        transactionIndex: 0,
        topic: [xdr.ScVal.scvSymbol("proposed"), nativeToScVal(3n, { type: "u64" })],
        value: proposedEventValue(2_000_000n),
      }),
    ];
    const rpcAfterRestart = fakeRpc({
      health: async () => ({ latestLedger: 160, oldestLedger: 1, ledgerRetentionWindow: 120_960 }),
      events: async (request) => {
        expect(request.startLedger).toBe(101);
        const events = availableEvents.filter(
          (event) => request.startLedger !== undefined && event.ledger >= request.startLedger,
        );
        return { events, cursor: "cur-2", latestLedger: 160, oldestLedger: 1 };
      },
    });
    const second = await syncLoanIndex({
      config,
      storagePath,
      rpc: rpcAfterRestart,
      now: () => NOW + 60_000,
      pageLimit: 100,
    });
    expect(second.events).toHaveLength(3);
    expect(new Set(second.events.map((event) => event.id)).size).toBe(3);
    expect(second.events.map((event) => event.ledger)).toEqual([20, 25, 150]);
    expect(second.checkpoint.lastScannedLedger).toBe(160);

    const onDisk = JSON.parse(await readFile(storagePath, "utf8")) as {
      events: StoredLoanEvent[];
      checkpoint: { lastScannedLedger: number };
    };
    expect(onDisk.events).toHaveLength(3);
    expect(onDisk.checkpoint.lastScannedLedger).toBe(160);
    const reloaded = await readIndexStore(storagePath, config);
    expect(reloaded.events).toHaveLength(3);
  });

  it("preserves stored events and documents retention gaps after RPC drops old events", async () => {
    const storagePath = await makeTempStorePath();
    const config = testConfig();
    const oldEvent = rawEvent();
    const rpcFirst = fakeRpc({
      health: async () => ({ latestLedger: 100, oldestLedger: 1, ledgerRetentionWindow: 120_960 }),
      events: async () => ({
        events: [oldEvent],
        cursor: "cur",
        latestLedger: 100,
        oldestLedger: 1,
      }),
    });
    await syncLoanIndex({ config, storagePath, rpc: rpcFirst, now: () => NOW, pageLimit: 100 });

    let storedStillEvent = oldEvent;
    const rpcSecond = fakeRpc({
      health: async () => ({ latestLedger: 110, oldestLedger: 105, ledgerRetentionWindow: 120_960 }),
      events: async (request) => {
        if (request.startLedger === 101 && storedStillEvent) {
          storedStillEvent = null as unknown as IndexerRpcEvent;
          return {
            events: [],
            cursor: "cur",
            latestLedger: 110,
            oldestLedger: 105,
          };
        }
        return { events: [], cursor: "cur", latestLedger: 110, oldestLedger: 105 };
      },
    });
    const second = await syncLoanIndex({
      config,
      storagePath,
      rpc: rpcSecond,
      now: () => NOW + 60_000,
      pageLimit: 100,
    });
    expect(second.events).toHaveLength(1);
    expect(second.events[0]!.id).toBe(oldEvent.id);
    expect(second.checkpoint.gaps).toEqual([
      {
        fromLedger: 101,
        toLedger: 104,
        reason: "retention",
        archiveSource: INDEX_ARCHIVE_SOURCE,
      },
    ]);

    // A stored copy remains readable through the API even when RPC is down.
    const failingRpc = fakeRpc({
      health: async () => {
        throw new Error("RPC down");
      },
      events: async () => {
        throw new Error("RPC down");
      },
    });
    const data = await getLoanIndexData({
      config,
      storagePath,
      rpc: failingRpc,
      force: true,
      now: () => NOW + 120_000,
    });
    expect(data.events).toHaveLength(1);
    expect(data.sync.error).toBe("RPC_UNAVAILABLE");
    expect(data.sync.stale).toBe(true);
    expect(data.checkpoint.gaps).toHaveLength(1);
    const noWarnings = describeLoanIndexWarnings(data.checkpoint, { ...data.sync, error: null, stale: false, lagLedgers: 0 }, "en");
    expect(noWarnings.some((warning) => warning.includes(INDEX_ARCHIVE_SOURCE))).toBe(true);
  });

  it("resolves a missing event hash only through a validated successful ledger transaction", async () => {
    const storagePath = await makeTempStorePath();
    const config = testConfig();
    const eventWithoutHash = rawEvent({ txHash: undefined });
    const eventNoLookup = rawEvent({
      id: "000000001234-0000000009",
      ledger: 30,
      txHash: undefined,
      transactionIndex: 0,
      topic: [xdr.ScVal.scvSymbol("proposed"), nativeToScVal(2n, { type: "u64" })],
      value: proposedEventValue(),
    });
    const contractEvent = contractEventXdr(
      CONTRACT_ID,
      eventWithoutHash.topic as xdr.ScVal[],
      eventWithoutHash.value as xdr.ScVal,
    );
    const transactionMessages: Array<{ startLedger?: number }> = [];
    const rpc = fakeRpc({
      health: async () => ({ latestLedger: 100, oldestLedger: 1, ledgerRetentionWindow: 120_960 }),
      events: async () => ({
        events: [eventWithoutHash, eventNoLookup],
        cursor: "cur",
        latestLedger: 100,
        oldestLedger: 1,
      }),
      transactions: async (request) => {
        transactionMessages.push({
          ...(request.startLedger !== undefined ? { startLedger: request.startLedger } : {}),
        });
        if (request.startLedger === 20) {
          return {
            transactions: [
              {
                status: "SUCCESS",
                ledger: 20,
                txHash: LOOKED_UP_HASH,
                events: { contractEventsXdr: [[contractEvent]] },
              },
            ],
            cursor: "tx-cur",
          };
        }
        return { transactions: [], cursor: "tx-cur" };
      },
    });
    const synced = await syncLoanIndex({
      config,
      storagePath,
      rpc,
      now: () => NOW,
      pageLimit: 100,
    });
    const matched = synced.events.find((event) => event.id === eventWithoutHash.id)!;
    expect(matched.txHash).toBe(LOOKED_UP_HASH);
    expect(matched.hashSource).toBe("validated-tx-lookup");
    const unresolved = synced.events.find((event) => event.id === eventNoLookup.id)!;
    expect(unresolved.txHash).toBeNull();
    expect(unresolved.hashSource).toBeNull();
    // Missing hash was also visible from RPC metadata before lookup.
    expect(contractEvent.contractId()).toBeTruthy();
  });

  it("filters timeline by loan ID and lists by wallet role from the stored index", async () => {
    const storagePath = await makeTempStorePath();
    const config = testConfig();
    const loan1 = rawEvent();
    const loan2 = rawEvent({
      id: "000000001234-0000000010",
      ledger: 40,
      transactionIndex: 0,
      topic: [xdr.ScVal.scvSymbol("repaid"), nativeToScVal(2n, { type: "u64" })],
    });
    const rpc = fakeRpc({
      health: async () => ({ latestLedger: 100, oldestLedger: 1, ledgerRetentionWindow: 120_960 }),
      events: async () => ({
        events: [loan2, loan1],
        cursor: "cur",
        latestLedger: 100,
        oldestLedger: 1,
      }),
    });
    const base = { config, storagePath, rpc, now: () => NOW };
    await getLoanIndexData({ ...base, force: true });
    const loanOne = await getLoanIndexData({ ...base, loanId: "1" });
    expect(loanOne.events.map((event) => event.id)).toEqual([loan1.id]);
    expect(loanOne.sync.hashMissingCount).toBe(0);
    const forLender = await getLoanIndexData({ ...base, address: LENDER });
    expect(forLender.events).toHaveLength(2);
    const forStranger = await getLoanIndexData({
      ...base,
      address: "CC5DBXGR43JMNGZSKP2LJ5BXWASKQUZNXFMABAGWMSONFVTVCGEXFCOF",
    });
    expect(forStranger.events).toHaveLength(0);
  });

  it("reports corrupt storage instead of silently dropping history", async () => {
    const storagePath = await makeTempStorePath();
    const config = testConfig();
    await writeFile(storagePath, "{not json", "utf8");
    await expect(readIndexStore(storagePath, config)).rejects.toMatchObject({
      code: "INDEX_STORE_INVALID",
    });
  });

  it("does not advance the checkpoint past an interrupted page scan", async () => {
    const storagePath = await makeTempStorePath();
    const config = testConfig();
    const fullPage = Array.from({ length: 2 }, (_, index) =>
      rawEvent({
        id: `evt-${index}`,
        ledger: 20 + index,
        transactionIndex: index,
      }),
    );
    const calls: number[] = [];
    const rpc = fakeRpc({
      health: async () => ({ latestLedger: 100, oldestLedger: 1, ledgerRetentionWindow: 120_960 }),
      events: async (request) => {
        calls.push(request.startLedger ?? -1);
        return { events: fullPage, cursor: "cur", latestLedger: 100, oldestLedger: 1 };
      },
    });
    // pageLimit=2 forces MAX pages >1 but our response always returns 2 events
    // with the same cursor, which triggers safe resume rather than skipping.
    const synced = await syncLoanIndex({
      config,
      storagePath,
      rpc,
      now: () => NOW,
      pageLimit: 2,
    });
    expect(calls.length).toBeGreaterThan(1);
    expect(synced.events).toHaveLength(2);
    // The last event ledger may have been split mid-page, so the checkpoint
    // stays one ledger behind to re-read it safely on the next sync.
    expect(synced.checkpoint.lastScannedLedger).toBe(20);
  });
});
