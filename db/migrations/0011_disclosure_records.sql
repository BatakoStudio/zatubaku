CREATE TABLE disclosure_records (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  ip_address TEXT,
  connection_port INTEGER,
  occurred_at INTEGER NOT NULL,
  user_agent TEXT,
  cf_ray TEXT,
  action TEXT NOT NULL CHECK (action IN (
    'account_registered', 'login_succeeded', 'account_recovered', 'email_changed',
    'account_deleted', 'post_created', 'post_edited', 'post_deleted'
  )),
  post_id TEXT
);

CREATE INDEX disclosure_records_user_time ON disclosure_records (user_id, occurred_at);
CREATE INDEX disclosure_records_post_time ON disclosure_records (post_id, occurred_at);
