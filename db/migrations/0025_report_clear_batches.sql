-- Link a report to the administrator decision that most recently cleared it.
ALTER TABLE reports ADD COLUMN clear_batch_id TEXT;

-- Older grouped decisions recorded the same resolution time on every affected report.
UPDATE reports AS r SET clear_batch_id = (
  SELECT CASE WHEN count(*) = 1 THEN min(a.id) END FROM audit a
  WHERE a.action = 'clear_report_group' AND a.target = r.post_id AND a.created_at = r.resolved_at
)
WHERE r.active = 0 AND r.resolution = 'rejected' AND r.resolved_at IS NOT NULL;

CREATE INDEX reports_clear_batch ON reports(clear_batch_id) WHERE clear_batch_id IS NOT NULL;

CREATE INDEX audit_report_clear_group ON audit(target, created_at DESC) WHERE action = 'clear_report_group';
