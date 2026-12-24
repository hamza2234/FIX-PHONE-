-- Catalog for phone repair: device models, spare parts and their compatibility.

CREATE TABLE device_models (
  id            TEXT PRIMARY KEY,
  brand         TEXT NOT NULL,
  model         TEXT NOT NULL,
  aliases       TEXT,
  released_year INTEGER,
  created_at    INTEGER NOT NULL
);
CREATE UNIQUE INDEX device_models_brand_model_idx ON device_models (lower(brand), lower(model));

CREATE TABLE parts (
  id         TEXT PRIMARY KEY,
  category   TEXT NOT NULL,
  name       TEXT NOT NULL,
  sku        TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX parts_category_idx ON parts (category, name);

CREATE TABLE compatibilities (
  part_id  TEXT NOT NULL REFERENCES parts (id) ON DELETE CASCADE,
  model_id TEXT NOT NULL REFERENCES device_models (id) ON DELETE CASCADE,
  fit      TEXT NOT NULL CHECK (fit IN ('exact', 'compatible', 'requires_modification')),
  note     TEXT,
  PRIMARY KEY (part_id, model_id)
);
CREATE INDEX compatibilities_model_idx ON compatibilities (model_id, fit);

INSERT INTO quota_policies (id, distinct_items_per_day, section_coverage_pct, max_concurrent, max_bytes_per_day)
VALUES
  ('free', 10, 5, 1, 52428800),
  ('pro', 60, 25, 2, 209715200);

INSERT INTO plans (id, name, max_devices, quota_policy_id, is_active, created_at)
VALUES
  ('free', 'Free', 1, 'free', 1, 0),
  ('pro', 'Pro', 3, 'pro', 1, 0);
