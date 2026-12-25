-- Scraped placeholders like "[669*c*d]" sit in the phone lists as if they were models.
-- Drop only those tokens; the row itself and the rest of its list stay untouched.
UPDATE compat_rows
   SET models = (
         SELECT json_group_array(value) FROM json_each(compat_rows.models)
          WHERE value NOT LIKE '%[%' AND value NOT LIKE '%*%')
 WHERE EXISTS (
         SELECT 1 FROM json_each(compat_rows.models)
          WHERE value LIKE '%[%' OR value LIKE '%*%');
