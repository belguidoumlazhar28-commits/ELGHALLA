ALTER TABLE reports ADD COLUMN ref TEXT;

UPDATE reports
SET ref = COALESCE(NULLIF(json_extract(payload, '$.ref'), ''), 'LEGACY') || '-' || id,
    payload = json_set(
      payload,
      '$.ref',
      COALESCE(NULLIF(json_extract(payload, '$.ref'), ''), 'LEGACY') || '-' || id
    );

CREATE UNIQUE INDEX IF NOT EXISTS reports_ref_unique ON reports(ref);
