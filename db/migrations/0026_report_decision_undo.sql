ALTER TABLE reports ADD COLUMN decision_batch_id TEXT;

-- Recover exact group/case links. If legacy provenance is unavailable, reopen that report alone.
UPDATE reports AS r SET decision_batch_id = COALESCE(
  r.clear_batch_id,
  (SELECT CASE WHEN count(*) = 1 THEN min(a.id) END
    FROM audit a WHERE a.action = 'confirm_report_group' AND a.target = r.post_id
      AND a.created_at = r.resolved_at AND r.resolution = 'accepted'),
  (SELECT CASE WHEN count(*) = 1 THEN min(m.confirmation_id) END
    FROM moderation_cases m WHERE m.post_id = r.post_id AND m.confirmed_at = r.resolved_at
      AND m.confirmation_id IS NOT NULL AND r.resolution = 'accepted'),
  r.id
)
WHERE r.active = 0;

CREATE INDEX reports_decision_batch ON reports(post_id, decision_batch_id) WHERE active = 0;

CREATE TABLE report_decision_undos (
  id TEXT PRIMARY KEY NOT NULL,
  post_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  accepted INTEGER NOT NULL,
  decided_at INTEGER,
  report_ids TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
