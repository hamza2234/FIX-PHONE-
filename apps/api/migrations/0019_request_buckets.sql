-- Reads of the library cost nothing today, so one account can walk the whole
-- catalogue in a loop. A per-hour and per-day budget per account leaves a
-- person's browsing untouched and turns a scrape into a slow, visible drip.
CREATE TABLE IF NOT EXISTS request_buckets (
  user_id TEXT NOT NULL,
  bucket  INTEGER NOT NULL, -- hours since the epoch
  n       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, bucket)
);

CREATE INDEX IF NOT EXISTS request_buckets_user_idx ON request_buckets (user_id, bucket);
