CREATE TABLE ai_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  daily_count INTEGER NOT NULL DEFAULT 10 CHECK (daily_count BETWEEN 0 AND 24),
  generation_model TEXT NOT NULL DEFAULT '@cf/qwen/qwen3-30b-a3b-fp8',
  review_model TEXT NOT NULL DEFAULT '@cf/ibm-granite/granite-4.0-h-micro'
);
INSERT INTO ai_settings (id) VALUES (1);
-- The old switch enabled drafts only. Require explicit opt-in to auto-publication.
INSERT INTO settings (name, value) VALUES ('ai', 0)
ON CONFLICT(name) DO UPDATE SET value = 0;

INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
VALUES ('zatubaku-ai-system', '', 'zatubaku-ai-system@example.invalid', 0, 0, 0);

ALTER TABLE posts ADD COLUMN content_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN reviewed_version INTEGER;

CREATE TABLE ai_generations (
  id TEXT PRIMARY KEY,
  day INTEGER NOT NULL,
  slot INTEGER NOT NULL,
  model TEXT NOT NULL,
  review_model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued',
  created_at INTEGER NOT NULL,
  dispatch_at INTEGER NOT NULL DEFAULT 0,
  post_id TEXT,
  error TEXT
);
CREATE UNIQUE INDEX ai_generation_slot ON ai_generations(day, slot);

CREATE TABLE ai_reviews (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('member', 'ai', 'report')),
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  payload TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued',
  decision TEXT,
  categories TEXT,
  reason TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  finished_at INTEGER,
  published_at INTEGER,
  dispatch_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX ai_reviews_queue ON ai_reviews(state, kind, created_at);
CREATE INDEX ai_reviews_post ON ai_reviews(post_id, kind, created_at);
CREATE UNIQUE INDEX ai_review_active ON ai_reviews(post_id, (kind = 'report')) WHERE state IN ('queued', 'running');

CREATE TABLE ai_usage (
  id TEXT PRIMARY KEY,
  day INTEGER NOT NULL,
  model TEXT NOT NULL,
  kind TEXT NOT NULL,
  neurons INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX ai_usage_day ON ai_usage(day);

CREATE TRIGGER ai_content_changed AFTER UPDATE OF title, body, source, category, tags ON posts
BEGIN
  UPDATE posts SET content_version = OLD.content_version + 1 WHERE id = NEW.id;
  UPDATE ai_reviews SET state = 'superseded', finished_at = NEW.updated_at
  WHERE post_id = NEW.id AND state IN ('queued', 'running');
END;

CREATE TRIGGER ai_post_removed AFTER UPDATE OF status ON posts
WHEN NEW.status IN ('hidden', 'deleted')
BEGIN
  UPDATE ai_reviews SET state = 'superseded', finished_at = NEW.updated_at
  WHERE post_id = NEW.id AND state IN ('queued', 'running');
END;

CREATE TRIGGER ai_report_review AFTER INSERT ON reports
BEGIN
  INSERT OR IGNORE INTO ai_reviews (id, post_id, version, kind, model, prompt_version, payload, created_at)
  SELECT 'report-' || NEW.id, p.id, p.content_version, 'report', s.review_model, 'risk-v1',
    json_object('title',p.title,'body',p.body,'category',p.category,'tags',json(p.tags),'source',p.source), NEW.created_at
  FROM posts p CROSS JOIN ai_settings s WHERE p.id = NEW.post_id;
END;

-- Existing public or administratively restricted articles retain their current
-- moderation process. New draft content needs an approved version.
UPDATE posts SET reviewed_version = 0 WHERE status IN ('public', 'hidden');

CREATE TRIGGER ai_member_review_limit BEFORE INSERT ON ai_reviews
WHEN NEW.kind = 'member'
BEGIN
  SELECT RAISE(ABORT, 'review_submission_limit') WHERE (
    SELECT count(*) FROM ai_reviews r JOIN posts p ON p.id = r.post_id
    WHERE r.kind = 'member' AND p.author_id = (SELECT author_id FROM posts WHERE id = NEW.post_id)
      AND r.created_at > NEW.created_at - 86400000
  ) >= 5;
  SELECT RAISE(ABORT, 'review_submission_limit') WHERE EXISTS (
    SELECT 1 FROM ai_reviews r WHERE r.post_id = NEW.post_id AND r.kind = 'member'
      AND r.created_at > NEW.created_at - 60000
  );
END;


CREATE TABLE ai_review_ticks (slot INTEGER PRIMARY KEY);

-- A deleted account anonymizes its posts. Review history retains outcomes,
-- rather than the former author's submitted content or model-generated reason.
CREATE TRIGGER ai_anonymize_review_payloads BEFORE DELETE ON user
BEGIN
  UPDATE ai_reviews SET payload = '{}', reason = NULL
  WHERE post_id IN (SELECT id FROM posts WHERE author_id = OLD.id);
END;

CREATE INDEX ai_generations_queue ON ai_generations(state, dispatch_at);
CREATE INDEX ai_reviews_finished ON ai_reviews(finished_at);
CREATE INDEX ai_reviews_published ON ai_reviews(published_at);
