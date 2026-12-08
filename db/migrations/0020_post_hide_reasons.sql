ALTER TABLE posts ADD COLUMN hidden_reason TEXT;

UPDATE posts SET hidden_reason = 'admin' WHERE status = 'hidden';

CREATE INDEX posts_due_hiding ON posts(status, hide_at);
