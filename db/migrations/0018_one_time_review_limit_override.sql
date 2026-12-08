CREATE TABLE ai_review_limit_overrides (
  review_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

DROP TRIGGER ai_member_review_limit;

CREATE TRIGGER ai_member_review_limit BEFORE INSERT ON ai_reviews
WHEN NEW.kind = 'member'
BEGIN
  SELECT RAISE(ABORT, 'review_in_progress') WHERE EXISTS (
    SELECT 1 FROM ai_reviews r
    WHERE r.post_id = NEW.post_id AND r.kind = 'member' AND r.state = 'running'
  );
  SELECT RAISE(ABORT, 'review_submission_limit') WHERE (
    SELECT count(*) FROM ai_reviews r JOIN posts p ON p.id = r.post_id
    WHERE r.kind = 'member' AND r.state != 'superseded'
      AND p.author_id = (SELECT author_id FROM posts WHERE id = NEW.post_id)
      AND r.created_at > NEW.created_at - 86400000
  ) >= 5 AND NOT EXISTS (
    SELECT 1 FROM ai_review_limit_overrides o
    WHERE o.review_id = NEW.id AND o.post_id = NEW.post_id
      AND o.user_id = (SELECT author_id FROM posts WHERE id = NEW.post_id)
      AND o.expires_at >= NEW.created_at
  );
  SELECT RAISE(ABORT, 'review_submission_limit') WHERE EXISTS (
    SELECT 1 FROM ai_reviews r WHERE r.post_id = NEW.post_id AND r.kind = 'member'
      AND r.state != 'superseded' AND r.created_at > NEW.created_at - 60000
  ) AND NOT EXISTS (
    SELECT 1 FROM ai_review_limit_overrides o
    WHERE o.review_id = NEW.id AND o.post_id = NEW.post_id
      AND o.user_id = (SELECT author_id FROM posts WHERE id = NEW.post_id)
      AND o.expires_at >= NEW.created_at
  );
  DELETE FROM ai_review_limit_overrides WHERE review_id = NEW.id;
END;
