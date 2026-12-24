-- Items can live in the legacy library bucket (served through the gate) or in
-- the encrypted bucket. The gate treats both identically for auth, quota and
-- audit; only the read path differs.
ALTER TABLE items ADD COLUMN storage TEXT NOT NULL DEFAULT 'encrypted';
ALTER TABLE items ADD COLUMN device TEXT;

CREATE INDEX items_device_idx ON items (section_id, device, title);
