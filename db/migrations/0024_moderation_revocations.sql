ALTER TABLE moderation_cases ADD COLUMN revoked_at INTEGER;
ALTER TABLE moderation_cases ADD COLUMN revocation_source TEXT CHECK (revocation_source IN ('appeal', 'admin'));
ALTER TABLE moderation_cases ADD COLUMN revocation_reason TEXT;

-- All earlier reversals were granted appeals.
UPDATE moderation_cases
SET revoked_at = appeal_resolved_at, revocation_source = 'appeal', revocation_reason = appeal_explanation
WHERE state = 'revoked' AND appeal_result = 'accepted';
