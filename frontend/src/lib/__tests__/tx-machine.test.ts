import { describe, expect, it } from "vitest";
import {
  canTransition,
  describeTxStage,
  initialTxState,
  isTerminalStage,
  TERMINAL_STAGES,
  transitionTx,
  type TxError,
  type TxState,
} from "@/lib/passkey/tx-machine";

const err: TxError = {
  kind: "validation",
  code: "TEST_ERROR",
  title: "Error",
  message: "Test error",
  retryable: false,
};

describe("transaction state machine", () => {
  it("walks the full happy path", () => {
    let state = initialTxState(1);
    expect(state).toEqual({ stage: "idle", updatedAt: 1 });

    state = transitionTx(state, { type: "START_SIMULATION", at: 2 });
    expect(state.stage).toBe("simulating");
    state = transitionTx(state, { type: "SIMULATION_OK", at: 3 });
    expect(state.stage).toBe("awaiting_signature");
    state = transitionTx(state, { type: "SIGNED", at: 4 });
    expect(state.stage).toBe("submitting");
    state = transitionTx(state, { type: "SUBMITTED", hash: "h1", at: 5 });
    expect(state).toEqual({ stage: "submitted", hash: "h1", updatedAt: 5 });
    state = transitionTx(state, { type: "CONFIRMED", hash: "h1", ledger: 99, at: 6 });
    expect(state).toEqual({ stage: "confirmed", hash: "h1", ledger: 99, updatedAt: 6 });
  });

  it("handles rejected prompts without marking the transaction failed", () => {
    let state: TxState = { stage: "awaiting_signature", updatedAt: 1 };
    state = transitionTx(state, { type: "SIGN_REJECTED", error: err, at: 2 });
    expect(state.stage).toBe("rejected");
    expect(state.error).toEqual(err);
    expect(isTerminalStage(state.stage)).toBe(true);
    expect(transitionTx(state, { type: "RESET", at: 3 })).toEqual({ stage: "idle", updatedAt: 3 });
  });

  it("handles signing failures and simulation failures", () => {
    const signing = transitionTx(
      { stage: "awaiting_signature", updatedAt: 1 },
      { type: "SIGN_FAILED", error: err, at: 2 },
    );
    expect(signing.stage).toBe("failed");
    expect(signing.error).toBe(err);

    const simulation = transitionTx(
      { stage: "simulating", updatedAt: 1 },
      { type: "SIMULATION_FAILED", error: err, at: 2 },
    );
    expect(simulation.stage).toBe("failed");
    expect(simulation.error).toBe(err);
  });

  it("treats uncertain outcomes as distinct and allows only final resolution", () => {
    const uncertain = transitionTx(
      { stage: "submitting", updatedAt: 1 },
      { type: "UNCERTAIN", hash: "h2", error: err, at: 2 },
    );
    expect(uncertain).toEqual({ stage: "uncertain", hash: "h2", error: err, updatedAt: 2 });
    expect(isTerminalStage("uncertain")).toBe(true);

    expect(
      transitionTx(uncertain, { type: "CONFIRMED", hash: "h2", ledger: 10, at: 3 }).stage,
    ).toBe("confirmed");
    expect(
      transitionTx(uncertain, { type: "FAILED", error: err, at: 3 }).stage,
    ).toBe("failed");
    expect(() => transitionTx(uncertain, { type: "SUBMITTED", hash: "h2", at: 3 })).toThrow(
      /Invalid transaction transition/,
    );
  });

  it("handles expired envelopes from signing or submission", () => {
    const fromSign = transitionTx(
      { stage: "awaiting_signature", updatedAt: 1 },
      { type: "EXPIRED", error: err, at: 2 },
    );
    expect(fromSign.stage).toBe("expired");
    const fromSubmit = transitionTx(
      { stage: "submitting", updatedAt: 1 },
      { type: "EXPIRED", error: err, at: 2 },
    );
    expect(fromSubmit.stage).toBe("expired");
  });

  it("blocks out-of-order transitions", () => {
    expect(canTransition("idle", "simulating")).toBe(true);
    expect(canTransition("idle", "awaiting_signature")).toBe(false);
    expect(canTransition("idle", "submitted")).toBe(false);
    expect(canTransition("simulating", "submitting")).toBe(false);
    expect(canTransition("awaiting_signature", "submitted")).toBe(false);
    expect(canTransition("submitting", "awaiting_signature")).toBe(false);
    expect(canTransition("submitted", "submitting")).toBe(false);
    expect(canTransition("confirmed", "failed")).toBe(false);
    expect(canTransition("failed", "submitted")).toBe(false);

    expect(() =>
      transitionTx({ stage: "idle", updatedAt: 1 }, { type: "SIGNED", at: 2 }),
    ).toThrow(/Invalid transaction transition/);
    expect(() =>
      transitionTx({ stage: "simulating", updatedAt: 1 }, { type: "START_SIMULATION", at: 2 }),
    ).toThrow(/Invalid transaction transition/);
    expect(() =>
      transitionTx({ stage: "awaiting_signature", updatedAt: 1 }, { type: "RESET", at: 2 }),
    ).not.toThrow();
    expect(() =>
      transitionTx({ stage: "idle", updatedAt: 1 }, { type: "RESET", at: 2 }),
    ).toThrow(/Invalid transaction transition/);
  });

  it("allows reset from any non-idle stage", () => {
    for (const stage of ["simulating", "submitted", "confirmed", "failed", "rejected", "uncertain", "expired"] as const) {
      expect(canTransition(stage, "idle")).toBe(true);
      expect(transitionTx({ stage, updatedAt: 1 }, { type: "RESET", at: 7 })).toEqual({
        stage: "idle",
        updatedAt: 7,
      });
    }
    expect(canTransition("idle", "idle")).toBe(false);
  });

  it("keeps existing hash/ledger when omitted in events", () => {
    const state = transitionTx(
      { stage: "submitted", hash: "abc", ledger: 5, updatedAt: 1 },
      { type: "CONFIRMED", at: 2 },
    );
    expect(state).toEqual({ stage: "confirmed", hash: "abc", ledger: 5, updatedAt: 2 });

    const failed = transitionTx(
      { stage: "submitted", hash: "abc", updatedAt: 1 },
      { type: "FAILED", error: err, at: 2 },
    );
    expect(failed.hash).toBe("abc");
  });

  it("exposes terminal stages and localized copy for every stage", () => {
    expect(TERMINAL_STAGES).toEqual(["confirmed", "failed", "rejected", "uncertain", "expired"]);
    for (const stage of [
      "idle",
      "simulating",
      "awaiting_signature",
      "submitting",
      "submitted",
      "confirmed",
      "failed",
      "rejected",
      "uncertain",
      "expired",
    ] as const) {
      const id = describeTxStage(stage, "id");
      const en = describeTxStage(stage, "en");
      expect(id.label.length).toBeGreaterThan(0);
      expect(en.label.length).toBeGreaterThan(0);
      expect(id.detail.length).toBeGreaterThan(0);
      expect(en.detail.length).toBeGreaterThan(0);
    }
    expect(describeTxStage("confirmed", "id").label).toBe("Berhasil");
    expect(describeTxStage("submitted", "id").label).toBe("Dikirim");
    expect(describeTxStage("uncertain", "id").tone).toBe("warning");
  });
});
