-- Keep profiles for account suspension controls.
ALTER TABLE profiles DROP COLUMN avatar;

-- Better Auth requires these fields in its user schema.
-- Remove previously stored profile values.
UPDATE user SET name = '', image = NULL;
