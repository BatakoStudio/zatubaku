CREATE UNIQUE INDEX user_email_case_insensitive ON user (email COLLATE NOCASE);

CREATE TABLE registration_codes (
  email TEXT PRIMARY KEY NOT NULL,
  code_hash TEXT,
  sent_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  window_started_at INTEGER NOT NULL,
  sends INTEGER NOT NULL,
  failures INTEGER NOT NULL
);

CREATE TABLE registration_ip_limits (
  ip_hash TEXT PRIMARY KEY NOT NULL,
  window_started_at INTEGER NOT NULL,
  sends INTEGER NOT NULL
);

CREATE TABLE registration_grants (
  user_id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at INTEGER NOT NULL,
  claim TEXT,
  completed_at INTEGER
);

-- The verification hook stages the user because Better Auth reads it before
-- storing the credential. Activate it atomically with that credential.
CREATE TRIGGER registration_passkey_guard BEFORE INSERT ON passkey
WHEN EXISTS (SELECT 1 FROM registration_grants WHERE user_id = NEW.user_id)
BEGIN
  SELECT RAISE(ABORT, 'registration_grant_unavailable')
  WHERE EXISTS (
    SELECT 1 FROM registration_grants WHERE user_id = NEW.user_id
      AND completed_at IS NULL AND (claim IS NULL OR expires_at <= unixepoch('subsec') * 1000)
  );
END;

CREATE TRIGGER registration_passkey_activate AFTER INSERT ON passkey
BEGIN
  UPDATE registration_grants SET completed_at = unixepoch('subsec') * 1000
  WHERE user_id = NEW.user_id AND completed_at IS NULL;
END;

-- Email-only users need at least one credential to sign in again.
CREATE TRIGGER retain_last_login_passkey BEFORE DELETE ON passkey
WHEN EXISTS (SELECT 1 FROM user WHERE id = OLD.user_id)
  AND NOT EXISTS (SELECT 1 FROM account WHERE user_id = OLD.user_id AND provider_id = 'google')
  AND NOT EXISTS (SELECT 1 FROM passkey WHERE user_id = OLD.user_id AND id != OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'last_login_passkey');
END;
