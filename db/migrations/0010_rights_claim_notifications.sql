ALTER TABLE rights_claims ADD COLUMN notified_at INTEGER;
ALTER TABLE rights_claims ADD COLUMN notification_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rights_claims ADD COLUMN notification_claimed_at INTEGER;

-- Existing claims predate notification delivery.
UPDATE rights_claims SET notification_attempts = 5;
