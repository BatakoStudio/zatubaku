CREATE INDEX posts_created ON posts(created_at);
CREATE INDEX rights_created ON rights_claims(created_at);
--> statement-breakpoint
CREATE TRIGGER limit_member_posts BEFORE INSERT ON posts
WHEN NEW.kind = 'member'
BEGIN
  SELECT RAISE(ABORT, 'posts_disabled')
    WHERE EXISTS (SELECT 1 FROM settings WHERE name = 'member_posts' AND value = 0);
  SELECT RAISE(ABORT, 'post_daily_limit')
    WHERE (SELECT COUNT(*) FROM posts WHERE author_id = NEW.author_id AND created_at >= NEW.created_at - 86400000) >= 5;
  SELECT RAISE(ABORT, 'blocked_repost')
    WHERE NEW.status = 'public' AND EXISTS (
      SELECT 1 FROM posts WHERE fingerprint = NEW.fingerprint AND (hide_at IS NOT NULL OR moderation_reason IS NOT NULL)
    );
END;
--> statement-breakpoint
CREATE TRIGGER block_reported_repost BEFORE UPDATE OF fingerprint, status ON posts
WHEN NEW.kind = 'member' AND NEW.status = 'public' AND (NEW.fingerprint != OLD.fingerprint OR NEW.status != OLD.status)
BEGIN
  SELECT RAISE(ABORT, 'blocked_repost')
    WHERE EXISTS (
      SELECT 1 FROM posts
      WHERE id != NEW.id AND fingerprint = NEW.fingerprint AND (hide_at IS NOT NULL OR moderation_reason IS NOT NULL)
    );
END;
--> statement-breakpoint
CREATE TRIGGER check_report BEFORE INSERT ON reports
BEGIN
  SELECT RAISE(ABORT, 'report_ineligible')
    WHERE NOT EXISTS (
      SELECT 1 FROM posts JOIN user ON user.id = NEW.user_id
      WHERE posts.id = NEW.post_id AND posts.status = 'public' AND posts.author_id IS NOT NEW.user_id
        AND (posts.hide_at IS NULL OR posts.hide_at > NEW.created_at)
        AND user.created_at <= NEW.created_at - 86400000
        AND NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = NEW.user_id AND suspended = 1)
    );
  SELECT RAISE(ABORT, 'report_daily_limit')
    WHERE (SELECT COUNT(*) FROM reports WHERE user_id = NEW.user_id AND created_at >= NEW.created_at - 86400000) >= 5;
END;
--> statement-breakpoint
CREATE TRIGGER schedule_report_hiding AFTER INSERT ON reports
BEGIN
  UPDATE posts
    SET hide_at = min(coalesce(hide_at, 9223372036854775807), NEW.created_at + (
      SELECT CASE
        WHEN NEW.reason IN ('privacy', 'copyright', 'abuse') OR count(*) >= 3 THEN 0
        WHEN count(*) = 2 THEN 86400000
        ELSE 259200000
      END
      FROM reports WHERE post_id = NEW.post_id AND active = 1
    )),
    moderation_reason = CASE NEW.reason
      WHEN 'privacy' THEN '個人情報・プライバシー侵害の通報'
      WHEN 'copyright' THEN '著作権侵害の通報'
      WHEN 'abuse' THEN '誹謗中傷の通報'
      ELSE coalesce(moderation_reason, '利用者からの通報')
    END
    WHERE id = NEW.post_id;
END;
--> statement-breakpoint
CREATE TRIGGER anonymize_user_posts BEFORE DELETE ON user
BEGIN
  UPDATE posts SET status = 'deleted', title = '', body = '', tags = '[]', source = ''
    WHERE author_id = OLD.id;
END;
