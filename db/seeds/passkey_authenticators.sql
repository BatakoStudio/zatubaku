-- Selected factual AAGUID and English product-name pairs, checked against
-- https://passkeydeveloper.github.io/passkey-authenticator-aaguids/explorer/
-- The upstream registry has no explicit license. No icons or source file are copied.
-- The insert invokes one SQLite statement that replaces the entire master.
INSERT INTO passkey_authenticator_seed (entries)
SELECT json_group_array(json_array(column1, column2))
FROM (VALUES
  ('bada5566-a7aa-401f-bd96-45619a55120d', '1Password'),
  ('d548826e-79b4-db40-a3d8-11116f7e8349', 'Bitwarden'),
  ('531126d6-e717-415c-9320-3d9aa6981239', 'Dashlane'),
  ('ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4', 'Google Password Manager'),
  ('dd4ec289-e01d-41c9-bb89-70fa845d4bf2', 'iCloud Keychain'),
  ('fbfc3007-154e-4ecc-8c0b-6e020557d7bd', 'iCloud Keychain'),
  ('0ea242b4-43c4-4a1b-8b17-dd6d0b6baec6', 'Keeper'),
  ('b78a0a55-6ef8-d246-a042-ba0f6d55050c', 'LastPass'),
  ('de1e552d-db1d-4423-a619-566b625cdc84', 'Microsoft Authenticator'),
  ('d3452668-01fd-4c12-926c-83a4204853aa', 'Microsoft Password Manager'),
  ('b84e4048-15dc-4dd0-8640-f4f60813c8af', 'NordPass'),
  ('50726f74-6f6e-5061-7373-50726f746f6e', 'Proton Pass'),
  ('53414d53-554e-4700-0000-000000000000', 'Samsung Pass'),
  ('08987058-cadc-4b81-b6e1-30de50dcbe96', 'Windows Hello'),
  ('9ddd1817-af5a-4672-a2b9-3e3dd95000a9', 'Windows Hello')
);
