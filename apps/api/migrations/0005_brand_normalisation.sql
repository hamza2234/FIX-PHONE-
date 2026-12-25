-- The compat import grouped devices by part family, so whole line-ups ended up
-- under a sibling brand (Oppo models under Realme, Tecno under Infinix...).
UPDATE device_models SET brand = 'OPPO'
 WHERE lower(brand) = 'realme' AND lower(substr(model, 1, instr(model || ' ', ' ') - 1)) = 'oppo';

UPDATE device_models SET brand = 'TECNO'
 WHERE lower(brand) = 'infinix' AND lower(substr(model, 1, instr(model || ' ', ' ') - 1)) = 'tecno';

UPDATE device_models SET brand = 'HONOR'
 WHERE lower(brand) = 'huawei' AND lower(substr(model, 1, instr(model || ' ', ' ') - 1)) = 'honor';

UPDATE device_models SET brand = 'REDMI'
 WHERE lower(brand) = 'xiaomi' AND lower(substr(model, 1, instr(model || ' ', ' ') - 1)) = 'redmi';

UPDATE device_models SET brand = 'POCO'
 WHERE lower(brand) = 'xiaomi' AND lower(substr(model, 1, instr(model || ' ', ' ') - 1)) = 'poco';

UPDATE device_models SET brand = 'UMIDIGI'
 WHERE lower(brand) = 'xiaomi' AND lower(substr(model, 1, instr(model || ' ', ' ') - 1)) = 'umidigi';
