-- Track titles the waterfall saw at each company but rejected because they
-- didn't match the requested role. The frontend surfaces these as "other
-- roles available at this company" chips so the user can pick a real title
-- and re-trigger enrichment for it without spending more search credits than
-- necessary.
ALTER TABLE IF EXISTS lookup_companies
  ADD COLUMN IF NOT EXISTS discovered_titles JSONB;
