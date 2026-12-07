CREATE INDEX posts_restricted_body ON posts(body)
  WHERE hide_at IS NOT NULL OR moderation_reason IS NOT NULL;
--> statement-breakpoint
CREATE TRIGGER block_reposted_body_insert BEFORE INSERT ON posts
WHEN NEW.kind = 'member' AND NEW.status = 'public'
BEGIN
  SELECT RAISE(ABORT, 'blocked_repost')
    WHERE EXISTS (
      SELECT 1 FROM posts WHERE body = NEW.body AND (hide_at IS NOT NULL OR moderation_reason IS NOT NULL)
    );
END;
--> statement-breakpoint
CREATE TRIGGER block_reposted_body_update BEFORE UPDATE OF body, status ON posts
WHEN NEW.kind = 'member' AND NEW.status = 'public' AND (NEW.body != OLD.body OR NEW.status != OLD.status)
BEGIN
  SELECT RAISE(ABORT, 'blocked_repost')
    WHERE EXISTS (
      SELECT 1 FROM posts WHERE id != NEW.id AND body = NEW.body AND (hide_at IS NOT NULL OR moderation_reason IS NOT NULL)
    );
END;
