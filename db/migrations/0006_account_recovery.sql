ALTER TABLE registration_codes ADD COLUMN purpose TEXT NOT NULL DEFAULT 'registration'
  CHECK (purpose IN ('registration', 'recovery'));
ALTER TABLE registration_grants ADD COLUMN purpose TEXT NOT NULL DEFAULT 'registration'
  CHECK (purpose IN ('registration', 'recovery'));
ALTER TABLE registration_grants ADD COLUMN recovery_credential_id TEXT;

DROP TRIGGER registration_passkey_guard;
DROP TRIGGER registration_passkey_activate;

CREATE TRIGGER registration_passkey_guard BEFORE INSERT ON passkey
WHEN EXISTS (
  SELECT 1 FROM registration_grants WHERE user_id = NEW.user_id AND purpose = 'registration'
    AND completed_at IS NULL AND (claim IS NULL OR expires_at <= unixepoch('subsec') * 1000)
)
BEGIN
  SELECT RAISE(ABORT, 'registration_grant_unavailable');
END;

CREATE TRIGGER registration_passkey_activate AFTER INSERT ON passkey
BEGIN
  UPDATE registration_grants SET completed_at = unixepoch('subsec') * 1000
  WHERE user_id = NEW.user_id AND purpose = 'registration' AND completed_at IS NULL;
END;

-- The reserved name marks a recovery write, even if its grant was deleted.
CREATE TRIGGER recovery_passkey_guard BEFORE INSERT ON passkey
WHEN NEW.name = '__zatubaku_recovery__'
BEGIN
  SELECT RAISE(ABORT, 'recovery_grant_unavailable') WHERE NOT EXISTS (
    SELECT 1 FROM registration_grants g JOIN user u ON u.id = g.user_id
    LEFT JOIN profiles p ON p.user_id = u.id
    WHERE g.user_id = NEW.user_id AND g.purpose = 'recovery' AND g.claim IS NOT NULL
      AND g.recovery_credential_id = NEW.credential_id AND g.completed_at IS NULL
      AND g.expires_at > unixepoch('subsec') * 1000
      AND u.email_verified = 1 AND u.email = g.email COLLATE NOCASE AND COALESCE(p.suspended, 0) = 0
  );
END;

CREATE TRIGGER recovery_passkey_activate AFTER INSERT ON passkey
WHEN NEW.name = '__zatubaku_recovery__'
BEGIN
  UPDATE passkey SET name = NULL WHERE id = NEW.id;
  UPDATE registration_grants SET completed_at = unixepoch('subsec') * 1000
  WHERE user_id = NEW.user_id AND recovery_credential_id = NEW.credential_id;
  DELETE FROM session WHERE user_id = NEW.user_id;
END;
