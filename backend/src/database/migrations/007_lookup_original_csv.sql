-- Store the original CSV headers and raw row data on each lookup so we can
-- reconstruct the exact input format when exporting enriched results.
ALTER TABLE lookups ADD COLUMN IF NOT EXISTS original_csv_headers JSONB;
ALTER TABLE lookups ADD COLUMN IF NOT EXISTS original_csv_data JSONB;
