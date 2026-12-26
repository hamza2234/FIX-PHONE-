import type { D1Database } from "@cloudflare/workers-types";

const STAFF = new Set(["owner", "admin"]);

export type Scope = "all" | string[];

/**
 * Sections this account may browse. A plan carries its sections in plan_sections;
 * staff see everything, and an account without a live subscription sees nothing.
 */
export async function allowedSections(
  db: D1Database,
  userId: string,
  role: string,
): Promise<Scope> {
  if (STAFF.has(role)) return "all";
  const plan = await db
    .prepare(
      `SELECT p.id AS plan_id
         FROM subscriptions s
         JOIN plans p ON p.id = s.plan_id
        WHERE s.user_id = ? AND s.status = 'active' AND (s.period_end IS NULL OR s.period_end > ?)
        ORDER BY s.period_end DESC LIMIT 1`,
    )
    .bind(userId, Date.now())
    .first<{ plan_id: string }>();
  if (!plan) return [];
  const { results } = await db
    .prepare("SELECT section_id FROM plan_sections WHERE plan_id = ?")
    .bind(plan.plan_id)
    .all<{ section_id: string }>();
  return (results ?? []).map((row) => row.section_id);
}

/** The scope is part of a memo key: a cached list must never cross plans. */
export function scopeKey(scope: Scope): string {
  return scope === "all" ? "*" : scope.slice().sort().join(",");
}

export function inScope(scope: Scope, sectionId: string): boolean {
  return scope === "all" || scope.includes(sectionId);
}
