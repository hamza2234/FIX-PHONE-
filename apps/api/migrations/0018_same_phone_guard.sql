-- A reinstall that emptied app storage also forgets the device id, so the
-- "one account per phone" rule has to recognise the phone by more than that id.
-- The pair (hardware fingerprint, network address) stands in: it is the same
-- handset on the same connection, which is what "delete the app and sign up
-- again" looks like from here.
ALTER TABLE device_bindings ADD COLUMN fp_hash TEXT;
ALTER TABLE device_bindings ADD COLUMN ip_hash TEXT;

CREATE INDEX IF NOT EXISTS device_bindings_fp_idx ON device_bindings (fp_hash, ip_hash);
