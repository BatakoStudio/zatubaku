CREATE TABLE inquiries (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  notified_at INTEGER,
  notification_attempts INTEGER NOT NULL DEFAULT 0,
  notification_claimed_at INTEGER
);
CREATE INDEX inquiries_created ON inquiries(created_at);

CREATE TABLE inquiry_sends (
  id TEXT PRIMARY KEY NOT NULL,
  email_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX inquiry_sends_email ON inquiry_sends(email_hash, created_at);
CREATE INDEX inquiry_sends_ip ON inquiry_sends(ip_hash, created_at);
CREATE INDEX inquiry_sends_created ON inquiry_sends(created_at);
