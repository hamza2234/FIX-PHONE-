import { describe, expect, it } from "vitest";
import {
  emptyUsage,
  evaluate,
  releaseStream,
  rollover,
  type QuotaPolicy,
} from "../src/lib/quota";

const DAY = "2026-12-24";

const policy = (overrides: Partial<QuotaPolicy> = {}): QuotaPolicy => ({
  distinctItemsPerDay: 3,
  sectionCoveragePct: 50,
  maxConcurrent: 2,
  maxBytesPerDay: 10 * 1024 * 1024,
  ...overrides,
});

const item = (id: string, sectionId = "s1", sectionTotal = 100, bytes = 1024) => ({
  itemId: id,
  sectionId,
  sectionTotal,
  bytes,
});

describe("quota evaluation", () => {
  it("allows requests inside every limit and records usage", () => {
    const decision = evaluate(policy(), emptyUsage(DAY), item("a"), DAY);
    expect(decision.allow).toBe(true);
    if (!decision.allow) return;
    expect(decision.usage.seenItems).toEqual(["a"]);
    expect(decision.usage.activeStreams).toBe(1);
    expect(decision.usage.bytesUsed).toBe(1024);
    expect(decision.usage.sectionDistinct["s1"]).toBe(1);
  });

  it("reopens of the same item do not consume the distinct budget", () => {
    const first = evaluate(policy(), emptyUsage(DAY), item("a"), DAY);
    if (!first.allow) throw new Error("expected allow");

    const second = evaluate(policy(), first.usage, item("a"), DAY);
    expect(second.allow).toBe(true);
    if (!second.allow) return;
    expect(second.usage.seenItems).toEqual(["a"]);
    expect(second.usage.sectionDistinct["s1"]).toBe(1);
  });

  it("denies once the distinct-item budget is exhausted", () => {
    let usage = emptyUsage(DAY);
    for (const id of ["a", "b", "c"]) {
      const decision = evaluate(policy(), usage, item(id), DAY);
      if (!decision.allow) throw new Error(`expected allow for ${id}`);
      usage = { ...decision.usage, activeStreams: 0 };
    }

    expect(evaluate(policy(), usage, item("d"), DAY)).toEqual({
      allow: false,
      reason: "distinct_items",
    });
  });

  it("denies beyond the concurrency limit", () => {
    const usage = { ...emptyUsage(DAY), activeStreams: 2 };
    expect(evaluate(policy(), usage, item("a"), DAY)).toEqual({
      allow: false,
      reason: "concurrent",
    });
  });

  it("denies beyond the daily byte budget", () => {
    const usage = { ...emptyUsage(DAY), bytesUsed: 10 * 1024 * 1024 - 100 };
    expect(evaluate(policy({ maxBytesPerDay: 1024 * 1024 }), usage, item("a", "s1", 100, 200), DAY)).toEqual({
      allow: false,
      reason: "bytes",
    });
  });

  it("denies when a section coverage threshold is crossed", () => {
    const usage = { ...emptyUsage(DAY), sectionDistinct: { s1: 5 } };
    expect(evaluate(policy(), usage, item("z", "s1", 10), DAY)).toEqual({
      allow: false,
      reason: "section_coverage",
    });
  });

  it("resets counters on a new day", () => {
    const yesterday = { ...emptyUsage("2026-12-23"), seenItems: ["a", "b", "c"], bytesUsed: 999 };
    const decision = evaluate(policy(), yesterday, item("d"), DAY);
    expect(decision.allow).toBe(true);
    if (!decision.allow) return;
    expect(decision.usage.day).toBe(DAY);
    expect(decision.usage.seenItems).toEqual(["d"]);
  });
});

describe("stream release", () => {
  it("never drops below zero", () => {
    expect(releaseStream({ ...emptyUsage(DAY), activeStreams: 0 }, DAY).activeStreams).toBe(0);
    expect(releaseStream({ ...emptyUsage(DAY), activeStreams: 2 }, DAY).activeStreams).toBe(1);
  });
});

describe("rollover", () => {
  it("keeps the snapshot for the same day and clears a stale one", () => {
    const usage = { ...emptyUsage(DAY), seenItems: ["a"] };
    expect(rollover(usage, DAY)).toBe(usage);
    expect(rollover(usage, "2026-12-25").seenItems).toEqual([]);
  });
});
