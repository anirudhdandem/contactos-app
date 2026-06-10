-- Track how a company's domain was determined so we can:
--   1. Audit data quality per source
--   2. Avoid overwriting a stronger source (csv/manual) with a weaker one (resolved_ddg)
--   3. Re-resolve rows stuck in needs_review without re-resolving every company
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS domain_source VARCHAR(32);

CREATE INDEX IF NOT EXISTS idx_companies_domain_source ON companies(domain_source);
