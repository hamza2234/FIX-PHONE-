import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";
import { catalogBudget } from "../lib/request-budget";

const STAFF = new Set(["owner", "admin"]);
const HOUR_MS = 3_600_000;

/**
 * The older routes answer straight from D1, so without this a single account
 * could pull the whole library one page at a time. Staff are exempt: the owner
 * inspects the catalogue from curl and the dashboard.
 */
export const meterCatalog: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get("user");
  if (STAFF.has(user.role)) return next();

  const bucket = Math.floor(Date.now() / HOUR_MS);
  const spent = await c.env.DB.prepare(
    `SELECT COALESCE(SUM(n), 0) AS day,
            COALESCE(MAX(CASE WHEN bucket = ? THEN n ELSE 0 END), 0) AS hour
       FROM request_buckets
      WHERE user_id = ? AND bucket > ?`,
  )
    .bind(bucket, user.id, bucket - 24)
    .first<{ day: number; hour: number }>();

  const verdict = catalogBudget({ hourCount: spent?.hour ?? 0, dayCount: spent?.day ?? 0 });
  if (!verdict.allowed) {
    c.header("retry-after", String(verdict.retryAfterSeconds ?? 600));
    return c.json(
      {
        error: "too_much_traffic",
        reason: verdict.reason,
        retry_after: verdict.retryAfterSeconds ?? 600,
      },
      429,
    );
  }

  // The count is a side cost, not part of the answer: the read must not wait on
  // it, and losing one tick only makes the budget slightly generous.
  c.executionCtx.waitUntil(
    c.env.DB.prepare(
      `INSERT INTO request_buckets (user_id, bucket, n) VALUES (?, ?, 1)
       ON CONFLICT (user_id, bucket) DO UPDATE SET n = n + 1`,
    )
      .bind(user.id, bucket)
      .run()
      .then(() =>
        bucket % 6 === 0
          ? c.env.DB.prepare("DELETE FROM request_buckets WHERE user_id = ? AND bucket < ?")
              .bind(user.id, bucket - 48)
              .run()
          : null,
      )
      .catch(() => null),
  );

  return next();
};
