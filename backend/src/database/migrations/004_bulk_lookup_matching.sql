-- Indexed normalized fields used by bulk lookup matching.
ALTER TABLE IF EXISTS companies
  ADD COLUMN IF NOT EXISTS normalized_name VARCHAR(255);

ALTER TABLE IF EXISTS contacts
  ADD COLUMN IF NOT EXISTS normalized_title VARCHAR(255);

ALTER TABLE IF EXISTS lookup_companies
  ADD COLUMN IF NOT EXISTS requested_role VARCHAR(255),
  ADD COLUMN IF NOT EXISTS normalized_requested_role VARCHAR(255);

UPDATE companies
SET normalized_name = trim(regexp_replace(
  regexp_replace(
    lower(regexp_replace(name, '[^a-zA-Z0-9]+', ' ', 'g')),
    '\m(incorporated|inc|llc|ltd|limited|corp|corporation|co|company|pvt|private|plc)\M',
    '',
    'g'
  ),
  '\s+',
  ' ',
  'g'
))
WHERE normalized_name IS NULL;

UPDATE contacts
SET normalized_title = CASE
  WHEN trim(lower(regexp_replace(title, '[^a-zA-Z0-9]+', ' ', 'g'))) IN
    ('chief technology officer', 'chief technical officer') THEN 'cto'
  WHEN trim(lower(regexp_replace(title, '[^a-zA-Z0-9]+', ' ', 'g'))) = 'chief executive officer' THEN 'ceo'
  WHEN trim(lower(regexp_replace(title, '[^a-zA-Z0-9]+', ' ', 'g'))) = 'chief financial officer' THEN 'cfo'
  WHEN trim(lower(regexp_replace(title, '[^a-zA-Z0-9]+', ' ', 'g'))) = 'chief operating officer' THEN 'coo'
  WHEN trim(lower(regexp_replace(title, '[^a-zA-Z0-9]+', ' ', 'g'))) = 'chief marketing officer' THEN 'cmo'
  WHEN trim(lower(regexp_replace(title, '[^a-zA-Z0-9]+', ' ', 'g'))) = 'vice president' THEN 'vp'
  WHEN trim(lower(regexp_replace(title, '[^a-zA-Z0-9]+', ' ', 'g'))) IN ('product mgr', 'pm') THEN 'product manager'
  ELSE trim(regexp_replace(lower(regexp_replace(title, '[^a-zA-Z0-9]+', ' ', 'g')), '\s+', ' ', 'g'))
END
WHERE title IS NOT NULL AND normalized_title IS NULL;

CREATE INDEX IF NOT EXISTS idx_companies_normalized_name
  ON companies(normalized_name);

CREATE INDEX IF NOT EXISTS idx_contacts_company_normalized_title
  ON contacts(company_id, normalized_title);

CREATE INDEX IF NOT EXISTS idx_lookup_companies_role
  ON lookup_companies(lookup_id, normalized_requested_role);

DROP INDEX IF EXISTS uq_lookup_companies_lookup_company_role;

CREATE UNIQUE INDEX IF NOT EXISTS uq_lookup_companies_lookup_company
  ON lookup_companies(lookup_id, company_id);
