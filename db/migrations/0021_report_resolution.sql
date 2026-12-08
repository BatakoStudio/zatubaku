ALTER TABLE reports ADD COLUMN resolution TEXT;
ALTER TABLE reports ADD COLUMN resolved_at INTEGER;

UPDATE reports
SET resolution = (
    SELECT CASE action WHEN 'hide_report' THEN 'accepted' ELSE 'rejected' END
    FROM audit
    WHERE (target = reports.id AND action IN ('hide_report', 'dismiss'))
       OR (target = reports.post_id AND action = 'publish')
    ORDER BY created_at DESC
    LIMIT 1
  ),
  resolved_at = (
    SELECT created_at
    FROM audit
    WHERE (target = reports.id AND action IN ('hide_report', 'dismiss'))
       OR (target = reports.post_id AND action = 'publish')
    ORDER BY created_at DESC
    LIMIT 1
  )
WHERE active = 0 AND EXISTS (
  SELECT 1 FROM audit
  WHERE (target = reports.id AND action IN ('hide_report', 'dismiss'))
     OR (target = reports.post_id AND action = 'publish')
);

CREATE INDEX reports_resolution ON reports(active, resolution, created_at);
