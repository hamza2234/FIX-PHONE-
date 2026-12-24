export type DenyReason = "no_subscription" | "section_not_in_plan" | "explicit_deny";

export interface EntitlementInput {
  role: string;
  hasActiveSubscription: boolean;
  planSections: readonly string[];
  grants: ReadonlyArray<{ itemId: string; effect: "allow" | "deny" }>;
  itemId: string;
  sectionId: string;
}

export type Entitlement =
  | { allowed: true; via: "staff" | "grant" | "plan" }
  | { allowed: false; reason: DenyReason };

const STAFF_ROLES = new Set(["owner", "admin"]);

export function decideEntitlement(input: EntitlementInput): Entitlement {
  const grant = input.grants.find((g) => g.itemId === input.itemId);

  if (grant?.effect === "deny") return { allowed: false, reason: "explicit_deny" };

  if (STAFF_ROLES.has(input.role)) return { allowed: true, via: "staff" };

  if (grant?.effect === "allow") return { allowed: true, via: "grant" };

  if (!input.hasActiveSubscription) return { allowed: false, reason: "no_subscription" };

  if (!input.planSections.includes(input.sectionId)) {
    return { allowed: false, reason: "section_not_in_plan" };
  }

  return { allowed: true, via: "plan" };
}
