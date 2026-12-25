-- One phone per account. The row outlives sessions on purpose: signing out or
-- letting a session expire must not free the account for another device. Only
-- support releases it, by deleting the row.
CREATE TABLE IF NOT EXISTS device_bindings (
  user_id   TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  bound_at  INTEGER NOT NULL
);
