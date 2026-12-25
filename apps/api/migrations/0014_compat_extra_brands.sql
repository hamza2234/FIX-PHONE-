-- Lenovo and LG ship models only in the per-model compat catalog
-- (compatibility_search), with no part-row file of their own.
INSERT OR REPLACE INTO compat_brands (key, label, members, brand_file, kind, keyword, group_key, group_label, sort)
VALUES
  ('lenovo','Lenovo','[]','','base','','','',15),
  ('lg','LG','[]','','base','','','',16);
