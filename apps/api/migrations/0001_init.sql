-- Fix Phone core schema (D1 / SQLite)
-- Timestamps are unix milliseconds (INTEGER).
--
-- Identity lives in better-auth's own tables (`user`, `session`, `account`,
-- `verification`, `jwks`), created by migration 0003. Columns pointing at a
-- user are plain TEXT ids so the auth schema can be regenerated independently.

CREATE TABLE plans (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  max_devices   INTEGER NOT NULL DEFAULT 1,
  quota_policy_id TEXT,
  is_active     INTEGER NOT NULL DEFAULT 1,
  created_at    INTEGER NOT NULL
);

CREATE TABLE subscriptions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  plan_id    TEXT NOT NULL REFERENCES plans (id),
  status     TEXT NOT NULL CHECK (status IN ('active', 'past_due', 'canceled', 'expired')),
  period_end INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX subscriptions_user_idx ON subscriptions (user_id, status);

CREATE TABLE sections (
  id        TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES sections (id) ON DELETE CASCADE,
  title     TEXT NOT NULL,
  sort      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX sections_parent_idx ON sections (parent_id, sort);

CREATE TABLE items (
  id            TEXT PRIMARY KEY,
  section_id    TEXT NOT NULL REFERENCES sections (id),
  title         TEXT NOT NULL,
  r2_key        TEXT NOT NULL,
  mime          TEXT NOT NULL,
  bytes         INTEGER NOT NULL,
  chunks        INTEGER NOT NULL,
  sensitivity   TEXT NOT NULL DEFAULT 'normal' CHECK (sensitivity IN ('normal', 'restricted')),
  is_honeytoken INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);
CREATE INDEX items_section_idx ON items (section_id, id);

CREATE TABLE plan_sections (
  plan_id    TEXT NOT NULL REFERENCES plans (id) ON DELETE CASCADE,
  section_id TEXT NOT NULL REFERENCES sections (id) ON DELETE CASCADE,
  PRIMARY KEY (plan_id, section_id)
);

CREATE TABLE item_grants (
  user_id TEXT NOT NULL,
  item_id TEXT NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  effect  TEXT NOT NULL CHECK (effect IN ('allow', 'deny')),
  PRIMARY KEY (user_id, item_id)
);

-- Envelope encryption material. Nothing here is usable without the KEK,
-- which lives in Cloudflare Secrets Store.
CREATE TABLE object_keys (
  item_id      TEXT PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  kek_version  INTEGER NOT NULL,
  wrapped_dek  TEXT NOT NULL,
  wrap_iv      TEXT NOT NULL,
  file_nonce   TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);

CREATE TABLE quota_policies (
  id                    TEXT PRIMARY KEY,
  distinct_items_per_day INTEGER NOT NULL,
  section_coverage_pct  INTEGER NOT NULL,
  max_concurrent        INTEGER NOT NULL,
  max_bytes_per_day     INTEGER NOT NULL
);

CREATE TABLE access_events (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id  TEXT NOT NULL,
  item_id  TEXT NOT NULL,
  action   TEXT NOT NULL CHECK (action IN ('view', 'download', 'denied')),
  bytes    INTEGER NOT NULL DEFAULT 0,
  sid      TEXT,
  ip       TEXT,
  ts       INTEGER NOT NULL
);
CREATE INDEX access_events_user_ts_idx ON access_events (user_id, ts);
CREATE INDEX access_events_item_idx ON access_events (item_id, ts);

CREATE TABLE security_alerts (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id  TEXT NOT NULL,
  rule     TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  evidence TEXT,
  status   TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ack', 'closed')),
  ts       INTEGER NOT NULL
);
CREATE INDEX security_alerts_status_idx ON security_alerts (status, ts);

CREATE TABLE admin_audit_log (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL,
  action   TEXT NOT NULL,
  target   TEXT,
  detail   TEXT,
  ts       INTEGER NOT NULL
);
CREATE INDEX admin_audit_log_actor_idx ON admin_audit_log (actor_id, ts);
