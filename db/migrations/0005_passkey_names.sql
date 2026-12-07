CREATE TABLE passkey_authenticators (
  aaguid TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  CONSTRAINT passkey_authenticators_lowercase CHECK (aaguid = lower(aaguid)),
  CONSTRAINT passkey_authenticators_name CHECK (length(trim(name)) > 0)
);

CREATE VIEW passkey_provider_names AS
SELECT passkey.id, passkey_authenticators.name
FROM passkey
LEFT JOIN passkey_authenticators ON passkey_authenticators.aaguid = lower(passkey.aaguid);

-- SQLite rolls back the trigger's delete if inserting any replacement fails.
CREATE VIEW passkey_authenticator_seed AS SELECT NULL AS entries WHERE 0;

CREATE TRIGGER replace_passkey_authenticators INSTEAD OF INSERT ON passkey_authenticator_seed
BEGIN
  SELECT RAISE(ABORT, 'Expected an array of authenticators')
  WHERE NEW.entries IS NULL OR json_type(NEW.entries) IS NOT 'array';
  DELETE FROM passkey_authenticators;
  INSERT INTO passkey_authenticators (aaguid, name)
  SELECT lower(json_extract(value, '$[0]')), json_extract(value, '$[1]')
  FROM json_each(NEW.entries);
END;

CREATE TABLE passkey_name_sequence (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  base_name TEXT NOT NULL,
  last_number INTEGER NOT NULL,
  PRIMARY KEY (user_id, base_name)
);

CREATE TRIGGER assign_passkey_display_name AFTER UPDATE OF name ON passkey
WHEN NEW.name IS NULL
BEGIN
  -- Count already occupied names, including names chosen by the user.
  INSERT INTO passkey_name_sequence (user_id, base_name, last_number)
  SELECT NEW.user_id, COALESCE(provider.name, ''), 1 + COALESCE(MAX(
    CASE
      WHEN provider.name IS NOT NULL AND existing.name = provider.name THEN 1
      WHEN provider.name IS NOT NULL
        AND substr(existing.name, 1, length(provider.name) + 2) = provider.name || ' ('
        AND substr(existing.name, -1) = ')'
        AND substr(existing.name, length(provider.name) + 3, length(existing.name) - length(provider.name) - 3)
          NOT GLOB '*[^0-9]*'
        AND length(existing.name) <= length(provider.name) + 12
      THEN CAST(substr(existing.name, length(provider.name) + 3) AS INTEGER)
      WHEN provider.name IS NULL AND existing.name GLOB 'Passkey [1-9]*'
        AND substr(existing.name, 9) NOT GLOB '*[^0-9]*' AND length(existing.name) <= 17
      THEN CAST(substr(existing.name, 9) AS INTEGER)
    END
  ), 0)
  FROM passkey_provider_names AS provider
  LEFT JOIN passkey AS existing ON existing.user_id = NEW.user_id AND existing.name IS NOT NULL
  WHERE provider.id = NEW.id
  GROUP BY provider.name
  ON CONFLICT (user_id, base_name) DO UPDATE SET
    last_number = max(last_number + 1, excluded.last_number);

  UPDATE passkey SET name = (
    SELECT CASE
      WHEN base_name = '' THEN 'Passkey ' || last_number
      WHEN last_number = 1 THEN base_name
      ELSE base_name || ' (' || last_number || ')'
    END
    FROM passkey_name_sequence
    WHERE user_id = NEW.user_id AND base_name = COALESCE(
      (SELECT name FROM passkey_provider_names WHERE id = NEW.id), ''
    )
  ) WHERE id = NEW.id;
END;

CREATE TRIGGER initialize_passkey_display_name AFTER INSERT ON passkey
WHEN NEW.name IS NULL
BEGIN
  UPDATE passkey SET name = NULL WHERE id = NEW.id;
END;
