-- Operator switches and the trial plan used for automatic trials and gifts.
CREATE TABLE IF NOT EXISTS app_config (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT OR IGNORE INTO app_config (key, value) VALUES ('lock_mode', 'off'), ('trial_days', '0');

INSERT OR IGNORE INTO plans (id, name, max_devices, quota_policy_id, is_active, created_at)
  VALUES ('trial', 'Trial', 1, 'free', 1, 0);
