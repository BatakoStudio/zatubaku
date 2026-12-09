-- No post foreign key: the author must still see the decision after deletion.
CREATE TABLE moderation_cases (
  id TEXT PRIMARY KEY NOT NULL,
  author_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  post_id TEXT NOT NULL,
  post_created_at INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'cleared', 'confirmed', 'revoked')),
  auto_hidden_at INTEGER,
  rule TEXT,
  explanation TEXT,
  confirmed_at INTEGER,
  confirmation_id TEXT UNIQUE,
  appeal_text TEXT,
  appealed_at INTEGER,
  appeal_result TEXT CHECK (appeal_result IN ('accepted', 'rejected')),
  appeal_explanation TEXT,
  appeal_resolved_at INTEGER,
  notice_at INTEGER NOT NULL,
  seen_at INTEGER
);
CREATE UNIQUE INDEX moderation_open_post ON moderation_cases(post_id) WHERE state IN ('pending', 'confirmed');
CREATE INDEX moderation_author_history ON moderation_cases(author_id, notice_at DESC, id);
CREATE INDEX moderation_open_appeals ON moderation_cases(appealed_at) WHERE appealed_at IS NOT NULL AND appeal_resolved_at IS NULL;

-- Keep the notification in the same transaction as the automatic visibility change.
-- Immediate hides change hide_at; scheduled hides are materialized by the existing cron.
CREATE TRIGGER moderation_notice_auto_hide
AFTER UPDATE OF status, hide_at ON posts
WHEN NEW.author_id IS NOT NULL AND (
  (NEW.status = 'public' AND NEW.hide_at <= CAST(unixepoch('subsec') * 1000 AS INTEGER))
  OR (NEW.status = 'hidden' AND NEW.hidden_reason = 'report_timeout')
)
BEGIN
  INSERT OR IGNORE INTO moderation_cases(id, author_id, post_id, post_created_at, state, auto_hidden_at, notice_at)
  VALUES (lower(hex(randomblob(16))), NEW.author_id, NEW.id, NEW.created_at, 'pending',
    COALESCE(NEW.hide_at, NEW.updated_at), COALESCE(NEW.hide_at, NEW.updated_at));
END;

CREATE TRIGGER moderation_notice_auto_clear
AFTER UPDATE OF status, hide_at ON posts
WHEN NEW.status = 'public' AND NEW.hide_at IS NULL
BEGIN
  UPDATE moderation_cases SET state = 'cleared', notice_at = NEW.updated_at, seen_at = NULL,
    appeal_result = CASE WHEN appealed_at IS NOT NULL AND appeal_resolved_at IS NULL THEN 'accepted' ELSE appeal_result END,
    appeal_explanation = CASE WHEN appealed_at IS NOT NULL AND appeal_resolved_at IS NULL THEN '通報による一時非表示が解除されました。' ELSE appeal_explanation END,
    appeal_resolved_at = CASE WHEN appealed_at IS NOT NULL AND appeal_resolved_at IS NULL THEN NEW.updated_at ELSE appeal_resolved_at END
  WHERE post_id = NEW.id AND state = 'pending';
END;

INSERT OR IGNORE INTO moderation_cases(id, author_id, post_id, post_created_at, state, auto_hidden_at, notice_at)
SELECT lower(hex(randomblob(16))), author_id, id, created_at, 'pending', COALESCE(hide_at, updated_at), COALESCE(hide_at, updated_at)
FROM posts
WHERE author_id IS NOT NULL AND ((status = 'hidden' AND hidden_reason = 'report_timeout')
  OR (status = 'public' AND hide_at <= CAST(unixepoch('subsec') * 1000 AS INTEGER)));

CREATE INDEX moderation_unread_author ON moderation_cases(author_id) WHERE seen_at IS NULL;

CREATE TABLE moderation_posting_restrictions (
  id TEXT PRIMARY KEY NOT NULL,
  case_id TEXT NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  explanation TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ended_at INTEGER
);
CREATE INDEX moderation_restriction_author ON moderation_posting_restrictions(author_id, expires_at)
  WHERE ended_at IS NULL;
CREATE INDEX moderation_restriction_case ON moderation_posting_restrictions(case_id, starts_at);

-- Check at the write, not only before it: a concurrent submission cannot skip a restriction.
CREATE TRIGGER moderation_gate_member_submission
BEFORE INSERT ON ai_reviews
WHEN NEW.kind = 'member' AND EXISTS (
  SELECT 1 FROM posts p JOIN moderation_posting_restrictions m ON m.author_id = p.author_id
  WHERE p.id = NEW.post_id AND m.ended_at IS NULL
    AND m.expires_at > CAST(unixepoch('subsec') * 1000 AS INTEGER)
)
BEGIN
  SELECT RAISE(ABORT, 'moderation_posting_restricted');
END;
