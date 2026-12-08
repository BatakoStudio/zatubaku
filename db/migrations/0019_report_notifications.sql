ALTER TABLE reports ADD COLUMN notified_at INTEGER;
ALTER TABLE reports ADD COLUMN notification_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reports ADD COLUMN notification_claimed_at INTEGER;

UPDATE reports SET notification_attempts = 5;

CREATE INDEX reports_notification_queue ON reports(active, notified_at, created_at);
