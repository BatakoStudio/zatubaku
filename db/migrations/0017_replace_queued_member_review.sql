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
  ) >= 5;
  SELECT RAISE(ABORT, 'review_submission_limit') WHERE EXISTS (
    SELECT 1 FROM ai_reviews r WHERE r.post_id = NEW.post_id AND r.kind = 'member'
      AND r.state != 'superseded' AND r.created_at > NEW.created_at - 60000
  );
END;
