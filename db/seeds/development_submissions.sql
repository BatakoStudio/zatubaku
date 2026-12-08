INSERT OR IGNORE INTO posts (
  id, kind, status, title, body, category, tags, source, fingerprint, created_at, updated_at
) VALUES (
  '4beac1b2-3b73-4e16-a3de-801c95b11101',
  'official',
  'public',
  '【開発用】通報・申出確認用の雑学',
  'これは管理画面の通報と権利侵害の申出を確認するための開発用データです。実際の雑学ではありません。',
  '科学',
  '["開発用"]',
  'https://example.invalid/development-seed',
  'development-submissions-post',
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
);

INSERT OR IGNORE INTO posts (
  id, kind, status, title, body, category, tags, source, fingerprint, created_at, updated_at
) VALUES (
  '4beac1b2-3b73-4e16-a3de-801c95b11105',
  'official',
  'public',
  '【開発用】著作権通報の確認用コンテンツ',
  '著作権侵害の通報表示を確認するための開発用データです。実際の作品や記事を参照していません。',
  '文化',
  '["開発用", "著作権"]',
  'https://example.invalid/development-copyright',
  'development-submissions-copyright',
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
);

INSERT OR IGNORE INTO posts (
  id, kind, status, title, body, category, tags, source, fingerprint, created_at, updated_at
) VALUES (
  '4beac1b2-3b73-4e16-a3de-801c95b11107',
  'official',
  'public',
  '【開発用】スパム通報の確認用コンテンツ',
  'スパム・宣伝の通報表示を確認するための開発用データです。実際の宣伝ではありません。',
  '日常',
  '["開発用", "通報"]',
  'https://example.invalid/development-spam',
  'development-submissions-spam',
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
);

INSERT OR IGNORE INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (
  'development-report-user',
  '開発用通報者',
  'development-reporter@example.invalid',
  1,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 172800000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
);

INSERT INTO reports (id, user_id, post_id, reason, active, created_at, notified_at, notification_attempts)
SELECT
  '4beac1b2-3b73-4e16-a3de-801c95b11102',
  'development-report-user',
  '4beac1b2-3b73-4e16-a3de-801c95b11101',
  'inappropriate',
  1,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  NULL,
  5
WHERE NOT EXISTS (
  SELECT 1 FROM reports WHERE id = '4beac1b2-3b73-4e16-a3de-801c95b11102'
);

INSERT INTO reports (id, user_id, post_id, reason, active, created_at, notified_at, notification_attempts)
SELECT
  '4beac1b2-3b73-4e16-a3de-801c95b11106',
  'development-report-user',
  '4beac1b2-3b73-4e16-a3de-801c95b11105',
  'copyright',
  1,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  NULL,
  5
WHERE NOT EXISTS (
  SELECT 1 FROM reports WHERE id = '4beac1b2-3b73-4e16-a3de-801c95b11106'
);

INSERT INTO reports (id, user_id, post_id, reason, active, created_at, notified_at, notification_attempts)
SELECT
  '4beac1b2-3b73-4e16-a3de-801c95b11108',
  'development-report-user',
  '4beac1b2-3b73-4e16-a3de-801c95b11107',
  'spam',
  1,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  NULL,
  5
WHERE NOT EXISTS (
  SELECT 1 FROM reports WHERE id = '4beac1b2-3b73-4e16-a3de-801c95b11108'
);

UPDATE posts
SET status = 'hidden', moderation_reason = '開発用サンプルデータ',
  updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE id IN (
  '4beac1b2-3b73-4e16-a3de-801c95b11101',
  '4beac1b2-3b73-4e16-a3de-801c95b11105',
  '4beac1b2-3b73-4e16-a3de-801c95b11107'
);

INSERT OR IGNORE INTO rights_claims (
  id, post_link, email, details, created_at, notified_at, notification_attempts
) VALUES (
  '4beac1b2-3b73-4e16-a3de-801c95b11103',
  'http://localhost:5173/#post/4beac1b2-3b73-4e16-a3de-801c95b11101',
  'development-claimant@example.invalid',
  '【開発用データ】申出内容と対象コンテンツへのリンクの表示確認用です。実際の権利侵害の申出ではありません。',
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  NULL,
  5
);

INSERT OR IGNORE INTO inquiries (
  id, email, subject, body, created_at, completed_at, notified_at, notification_attempts
) VALUES (
  '4beac1b2-3b73-4e16-a3de-801c95b11104',
  'development-contact@example.invalid',
  '【開発用】お問い合わせ表示確認',
  '管理画面のお問い合わせ表示を確認するための開発用データです。実際のお問い合わせではありません。',
  CAST(strftime('%s', 'now') AS INTEGER) * 1000,
  NULL,
  NULL,
  5
);
