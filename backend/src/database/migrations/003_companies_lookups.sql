-- Pivot 1: rename "campaigns" to "lookups" everywhere.
ALTER TABLE IF EXISTS campaigns RENAME TO lookups;
ALTER TABLE IF EXISTS campaign_role_selections RENAME TO lookup_role_selections;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'lookup_role_selections' AND column_name = 'campaign_id'
  ) THEN
    EXECUTE 'ALTER TABLE lookup_role_selections RENAME COLUMN campaign_id TO lookup_id';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'queue_jobs' AND column_name = 'campaign_id'
  ) THEN
    EXECUTE 'ALTER TABLE queue_jobs RENAME COLUMN campaign_id TO lookup_id';
  END IF;
END $$;

-- Pivot 2: a global, shared companies table (deduped by domain) so that
-- enrichment done by any team becomes a cache for everyone.
CREATE TABLE IF NOT EXISTS companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  url VARCHAR(500),
  domain VARCHAR(255) UNIQUE,
  segment VARCHAR(100),
  industry VARCHAR(100),
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_companies_domain ON companies(domain);
CREATE INDEX IF NOT EXISTS idx_companies_name ON companies(name);

-- Pivot 3: contacts are global too. One company can have many contacts.
-- Dedup is (company_id, lower(email)) so the same email isn't added twice.
CREATE TABLE IF NOT EXISTS contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name VARCHAR(255),
  title VARCHAR(255),
  email VARCHAR(255),
  phone VARCHAR(50),
  linkedin_url VARCHAR(500),
  source_api VARCHAR(50) NOT NULL DEFAULT 'manual',
  confidence_score NUMERIC(3,2),
  enrichment_data JSONB,
  added_by_team_id UUID REFERENCES teams(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_contacts_company_email
  ON contacts(company_id, lower(email))
  WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_contacts_company ON contacts(company_id);
CREATE INDEX IF NOT EXISTS idx_contacts_email ON contacts(email);
CREATE INDEX IF NOT EXISTS idx_contacts_team ON contacts(added_by_team_id);

-- A lookup targets a set of companies. The waterfall only runs for companies
-- in this set that aren't already covered by contacts in the global DB.
CREATE TABLE IF NOT EXISTS lookup_companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lookup_id UUID NOT NULL REFERENCES lookups(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  matched_from_internal BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(lookup_id, company_id)
);
CREATE INDEX IF NOT EXISTS idx_lookup_companies_lookup ON lookup_companies(lookup_id);
CREATE INDEX IF NOT EXISTS idx_lookup_companies_company ON lookup_companies(company_id);
