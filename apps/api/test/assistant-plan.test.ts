import { describe, expect, it } from "vitest";

import { readQuestion } from "../src/routes/assistant";

describe("readQuestion", () => {
  it("marks a device name on its own as bare", () => {
    for (const text of ["جهازي اي 155", "A155", "SM-A155", "honor x8"]) {
      const plan = readQuestion(text);
      expect(plan.bare, text).toBe(true);
    }
  });

  it("does not mark an explicit request as bare", () => {
    for (const text of ["مخططات A155", "توافقات شاشة A155", "بطارية A32"]) {
      const plan = readQuestion(text);
      expect(plan.bare, text).toBe(false);
    }
  });

  it("keeps the device in the tokens", () => {
    expect(readQuestion("مخططات هونر").tokens).toContain("honor");
    expect(readQuestion("A155").tokens.join(" ")).toContain("a155");
  });
});
