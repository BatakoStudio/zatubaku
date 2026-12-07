ALTER TABLE registration_grants ADD COLUMN disclosure_id TEXT;
ALTER TABLE registration_grants ADD COLUMN disclosure_ip TEXT;
ALTER TABLE registration_grants ADD COLUMN disclosure_user_agent TEXT;
ALTER TABLE registration_grants ADD COLUMN disclosure_cf_ray TEXT;

-- The passkey activation trigger updates completed_at in the same statement
-- that stores the credential and revokes the previous sessions.
CREATE TRIGGER record_account_recovery AFTER UPDATE OF completed_at ON registration_grants
WHEN NEW.purpose = 'recovery' AND OLD.completed_at IS NULL AND NEW.completed_at IS NOT NULL
  AND NEW.disclosure_id IS NOT NULL
BEGIN
  INSERT INTO disclosure_records (id, user_id, email, ip_address, occurred_at, user_agent, cf_ray, action)
  VALUES (NEW.disclosure_id, NEW.user_id, NEW.email, NEW.disclosure_ip, NEW.completed_at,
    NEW.disclosure_user_agent, NEW.disclosure_cf_ray, 'account_recovered');
  UPDATE registration_grants SET disclosure_id = NULL, disclosure_ip = NULL,
    disclosure_user_agent = NULL, disclosure_cf_ray = NULL WHERE user_id = NEW.user_id;
END;
