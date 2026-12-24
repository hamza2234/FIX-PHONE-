-- Development seed: a small slice of the catalog so the API returns real data.

INSERT INTO sections (id, parent_id, title, sort) VALUES
  ('sch_samsung', NULL, 'مخططات سامسونج', 1),
  ('sch_apple', NULL, 'مخططات آيفون', 2),
  ('sch_xiaomi', NULL, 'مخططات شاومي', 3),
  ('sch_huawei', NULL, 'مخططات هواوي', 4);

INSERT INTO device_models (id, brand, model, aliases, released_year, created_at) VALUES
  ('mdl_a52', 'Samsung', 'Galaxy A52', 'SM-A525,A52 5G', 2021, 0),
  ('mdl_a53', 'Samsung', 'Galaxy A53', 'SM-A536', 2022, 0),
  ('mdl_ip12', 'Apple', 'iPhone 12', 'A2172,A2402', 2020, 0),
  ('mdl_ip13', 'Apple', 'iPhone 13', 'A2482,A2633', 2021, 0),
  ('mdl_rn10', 'Xiaomi', 'Redmi Note 10', 'M2101K7AG', 2021, 0),
  ('mdl_p30', 'Huawei', 'P30 Lite', 'MAR-LX1A', 2019, 0);

INSERT INTO parts (id, category, name, sku, created_at) VALUES
  ('prt_a52_lcd', 'display', 'شاشة Galaxy A52', 'GH82-25749A', 0),
  ('prt_a53_lcd', 'display', 'شاشة Galaxy A53', 'GH82-28509A', 0),
  ('prt_a52_bat', 'battery', 'بطارية Galaxy A52', 'EB-BA525ABY', 0),
  ('prt_ip12_bat', 'battery', 'بطارية iPhone 12', '616-00655', 0),
  ('prt_rn10_lcd', 'display', 'شاشة Redmi Note 10', '56000-0000', 0);

INSERT INTO compatibilities (part_id, model_id, fit, note) VALUES
  ('prt_a52_lcd', 'mdl_a52', 'exact', 'نسخة 4G'),
  ('prt_a52_lcd', 'mdl_a53', 'requires_modification', 'يحتاج تعديل حامل الشاشة'),
  ('prt_a52_bat', 'mdl_a52', 'exact', 'سعة 4500mAh'),
  ('prt_a53_lcd', 'mdl_a53', 'exact', NULL),
  ('prt_a53_lcd', 'mdl_a52', 'compatible', 'يعمل مع فرق في السماكة'),
  ('prt_ip12_bat', 'mdl_ip12', 'exact', 'سعة 2815mAh'),
  ('prt_ip12_bat', 'mdl_ip13', 'requires_modification', 'يحتاج تغيير موصل البطارية'),
  ('prt_rn10_lcd', 'mdl_rn10', 'exact', NULL),
  ('prt_rn10_lcd', 'mdl_p30', 'compatible', 'تجربة ناجحة على P30 Lite');

INSERT INTO items (id, section_id, title, r2_key, mime, bytes, chunks, sensitivity, is_honeytoken, created_at) VALUES
  ('itm_a52_power', 'sch_samsung', 'Galaxy A52 — مسار الطاقة', 'dev/a52-power.pdf', 'application/pdf', 204800, 1, 'normal', 0, 0),
  ('itm_ip12_nand', 'sch_apple', 'iPhone 12 — مسار NAND', 'dev/ip12-nand.pdf', 'application/pdf', 409600, 1, 'normal', 0, 0),
  ('itm_rn10_charge', 'sch_xiaomi', 'Redmi Note 10 — دائرة الشحن', 'dev/rn10-charge.pdf', 'application/pdf', 102400, 1, 'normal', 0, 0);
