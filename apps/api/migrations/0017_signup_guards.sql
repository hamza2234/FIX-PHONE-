-- The sign-up throttle queried a table nothing created, so every new account
-- failed with a 500. Attempts are recorded per address and per phone, and the
-- window lives in the query.
CREATE TABLE IF NOT EXISTS signup_attempts (
  ip        TEXT NOT NULL,
  device_id TEXT NOT NULL DEFAULT '',
  ts        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS signup_attempts_ip_ts_idx ON signup_attempts (ip, ts);
CREATE INDEX IF NOT EXISTS signup_attempts_device_ts_idx ON signup_attempts (device_id, ts);

-- "Is this phone already claimed?" runs on every sign-up and must not scan.
CREATE INDEX IF NOT EXISTS device_bindings_device_idx ON device_bindings (device_id);

-- Full-library snapshot pulls are metered per account like media views.
CREATE INDEX IF NOT EXISTS access_events_user_action_ts_idx ON access_events (user_id, action, ts);

-- The old table only allowed 'view'/'denied', so every refusal looked alike and
-- five ordinary "not in your plan" answers could ban a paying customer. The
-- reason tells an expired account apart from a probe.
ALTER TABLE access_events ADD COLUMN reason TEXT;

-- A new install ships with the trial switch at 0, which made every fresh sign-up
-- land on "expired" immediately. Give the first launch a real trial; an operator
-- who wants none sets it back to 0 in the dashboard.
UPDATE app_config SET value = '3' WHERE key = 'trial_days' AND value = '0';
