-- Play requires self-service deletion, but an instant wipe lets one phone mint
-- a new account every minute. A request therefore parks the account for a week:
-- the row stays (so the phone is still claimed and the account still banned)
-- and a daily cron removes it once purge_after has passed.
CREATE TABLE IF NOT EXISTS account_deletions (
  user_id      TEXT PRIMARY KEY,
  email        TEXT NOT NULL,
  device_id    TEXT,
  requested_at INTEGER NOT NULL,
  purge_after  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS account_deletions_purge_idx ON account_deletions (purge_after);
