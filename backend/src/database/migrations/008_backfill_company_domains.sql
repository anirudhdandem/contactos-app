-- One-time backfill: pull missing url/domain on companies from the most
-- recent contact's Apollo enrichment_data (organization.website_url /
-- organization.primary_domain). Skips rows where the domain would conflict
-- with another company.
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT DISTINCT ON (ct.company_id)
      ct.company_id,
      ct.enrichment_data->'enrichment'->'contact'->'rawResponse'->'organization'->>'website_url'  AS website_url,
      ct.enrichment_data->'enrichment'->'contact'->'rawResponse'->'organization'->>'primary_domain' AS primary_domain
    FROM contacts ct
    JOIN companies c ON c.id = ct.company_id
    WHERE ct.enrichment_data IS NOT NULL
      AND ct.enrichment_data->'enrichment'->'contact'->'rawResponse'->'organization' IS NOT NULL
      AND (c.url IS NULL OR c.url = '' OR c.domain IS NULL OR c.domain = '')
    ORDER BY ct.company_id, ct.updated_at DESC
  LOOP
    BEGIN
      UPDATE companies
      SET
        url    = COALESCE(NULLIF(url, ''),    rec.website_url),
        domain = COALESCE(NULLIF(domain, ''), rec.primary_domain),
        updated_at = NOW()
      WHERE id = rec.company_id;
    EXCEPTION WHEN unique_violation THEN
      -- Domain already taken by another company; leave this row alone.
      NULL;
    END;
  END LOOP;
END $$;
