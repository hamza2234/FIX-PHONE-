import { describe, expect, it } from "vitest";
import { decideEntitlement } from "../src/lib/entitlement";

const base = {
  role: "user",
  hasActiveSubscription: true,
  planSections: ["sch_samsung"],
  grants: [],
  itemId: "itm_1",
  sectionId: "sch_samsung",
};

describe("entitlement", () => {
  it("allows a subscriber whose plan covers the section", () => {
    expect(decideEntitlement(base)).toEqual({ allowed: true, via: "plan" });
  });

  it("rejects a subscriber when the section is outside the plan", () => {
    expect(decideEntitlement({ ...base, sectionId: "sch_apple" })).toEqual({
      allowed: false,
      reason: "section_not_in_plan",
    });
  });

  it("rejects users without an active subscription", () => {
    expect(decideEntitlement({ ...base, hasActiveSubscription: false })).toEqual({
      allowed: false,
      reason: "no_subscription",
    });
  });

  it("lets an explicit grant override a missing subscription", () => {
    expect(
      decideEntitlement({
        ...base,
        hasActiveSubscription: false,
        sectionId: "sch_apple",
        grants: [{ itemId: "itm_1", effect: "allow" }],
      }),
    ).toEqual({ allowed: true, via: "grant" });
  });

  it("lets an explicit deny beat everything, including staff", () => {
    const denied = { ...base, grants: [{ itemId: "itm_1", effect: "deny" as const }] };
    expect(decideEntitlement(denied)).toEqual({ allowed: false, reason: "explicit_deny" });
    expect(decideEntitlement({ ...denied, role: "owner" })).toEqual({
      allowed: false,
      reason: "explicit_deny",
    });
  });

  it("gives owners and admins full access", () => {
    expect(decideEntitlement({ ...base, role: "owner", hasActiveSubscription: false, sectionId: "x" })).toEqual({
      allowed: true,
      via: "staff",
    });
    expect(decideEntitlement({ ...base, role: "admin", planSections: [] })).toEqual({
      allowed: true,
      via: "staff",
    });
  });

  it("ignores grants that belong to another item", () => {
    expect(
      decideEntitlement({ ...base, grants: [{ itemId: "other", effect: "deny" }] }),
    ).toEqual({ allowed: true, via: "plan" });
  });
});
