import { describe, expect, it } from "vitest";
import { READS_PER_DAY, READS_PER_HOUR, catalogBudget } from "../src/lib/request-budget";

describe("catalog budget", () => {
  it("lets a normal session through", () => {
    expect(catalogBudget({ hourCount: 0, dayCount: 0 })).toEqual({ allowed: true });
    expect(catalogBudget({ hourCount: 120, dayCount: 600 }).allowed).toBe(true);
  });

  it("stops a burst inside one hour", () => {
    const verdict = catalogBudget({ hourCount: READS_PER_HOUR, dayCount: READS_PER_HOUR });
    expect(verdict).toMatchObject({ allowed: false, reason: "hour" });
    expect(verdict.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("stops a slow walk well before the whole catalogue", () => {
    // 1500 reads an hour apart is under the hourly cap every hour and still
    // cannot page the 16k library in a day.
    expect(catalogBudget({ hourCount: 10, dayCount: READS_PER_DAY })).toMatchObject({
      allowed: false,
      reason: "day",
    });
  });

  it("counts the day before the hour, so the retry hint matches", () => {
    const verdict = catalogBudget({ hourCount: READS_PER_HOUR, dayCount: READS_PER_DAY + 5 });
    expect(verdict.reason).toBe("day");
  });
});
