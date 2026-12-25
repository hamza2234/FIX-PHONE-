-- The app exposes six sub-brands derived from the shared brand files (Redmi and
-- Poco inside Xiaomi, Oppo inside Realme, Honor inside Huawei, iQOO inside Vivo,
-- Tecno inside Infinix) and groups Xiaomi/Infinix with them. Browsing a parent
-- brand hides the sub-brand rows; browsing a sub-brand shows only its own.
ALTER TABLE compat_brands ADD COLUMN kind TEXT NOT NULL DEFAULT 'base';
ALTER TABLE compat_brands ADD COLUMN keyword TEXT NOT NULL DEFAULT '';
ALTER TABLE compat_brands ADD COLUMN group_key TEXT NOT NULL DEFAULT '';
ALTER TABLE compat_brands ADD COLUMN group_label TEXT NOT NULL DEFAULT '';

UPDATE compat_brands SET group_key = 'xiaomi', group_label = 'Xiaomi' WHERE key = 'xiaomi';
UPDATE compat_brands SET group_key = 'infinix', group_label = 'Infinix' WHERE key = 'infinix';

INSERT OR REPLACE INTO compat_brands (key, label, members, brand_file, sort, kind, keyword, group_key, group_label) VALUES
  ('redmi',  'Redmi',  '[]', '01xiaomi.json',  100, 'virtual', 'redmi', 'xiaomi',  'Xiaomi'),
  ('poco',   'Poco',   '[]', '01xiaomi.json',  101, 'virtual', 'poco',  'xiaomi',  'Xiaomi'),
  ('oppo',   'Oppo',   '[]', '02realme.json',  102, 'virtual', 'oppo',  '',        ''),
  ('honor',  'Honor',  '[]', '03huawei.json',  103, 'virtual', 'honor', '',        ''),
  ('iqoo',   'iQOO',   '[]', '14vivo.json',    104, 'virtual', 'iqoo',  '',        ''),
  ('tecno',  'Tecno',  '[]', '05infinix.json', 105, 'virtual', 'tecno', 'infinix', 'Infinix');
