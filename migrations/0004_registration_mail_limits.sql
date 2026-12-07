CREATE TABLE registration_mail_sends (
  id TEXT PRIMARY KEY NOT NULL,
  email_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);
CREATE INDEX registration_mail_sends_time ON registration_mail_sends (sent_at);
CREATE INDEX registration_mail_sends_email ON registration_mail_sends (email_hash, sent_at);
CREATE INDEX registration_mail_sends_ip ON registration_mail_sends (ip_hash, sent_at);

DROP TABLE registration_ip_limits;
ALTER TABLE registration_codes DROP COLUMN sends;
