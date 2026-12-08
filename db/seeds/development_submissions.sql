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
  '【開発用】誤情報通報の確認用コンテンツ',
  '誤情報の通報表示を確認するための開発用データです。事実を主張する内容ではありません。',
  '科学',
  '["開発用", "誤情報"]',
  'https://example.invalid/development-misinformation',
  'development-submissions-misinformation',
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

INSERT OR IGNORE INTO posts (
  id, kind, status, title, body, category, tags, source, fingerprint, created_at, updated_at
) VALUES (
  '4beac1b2-3b73-4e16-a3de-801c95b11109',
  'official',
  'public',
  '【開発用】期限切れによる非表示の確認用コンテンツ',
  '通報から3日が経過した場合の公開期限による非表示を確認するための開発用データです。',
  '科学',
  '["開発用", "期限確認"]',
  'https://example.invalid/development-expiry',
  'development-submissions-expiry',
  CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 345600000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 345600000
);

INSERT OR IGNORE INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (
  'development-report-user',
  '開発用通報者',
  'development-reporter@example.invalid',
  1,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 172800000,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
);

UPDATE user
SET created_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 864000000
WHERE id = 'development-report-user';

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
  'misinformation',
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

INSERT INTO reports (id, user_id, post_id, reason, active, created_at, notified_at, notification_attempts)
SELECT
  '4beac1b2-3b73-4e16-a3de-801c95b11110',
  'development-report-user',
  '4beac1b2-3b73-4e16-a3de-801c95b11109',
  'inappropriate',
  1,
  CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 345600000,
  NULL,
  5
WHERE NOT EXISTS (
  SELECT 1 FROM reports WHERE id = '4beac1b2-3b73-4e16-a3de-801c95b11110'
);

UPDATE reports
SET reason = CASE id
    WHEN '4beac1b2-3b73-4e16-a3de-801c95b11102' THEN 'inappropriate'
    WHEN '4beac1b2-3b73-4e16-a3de-801c95b11106' THEN 'misinformation'
    WHEN '4beac1b2-3b73-4e16-a3de-801c95b11108' THEN 'spam'
    WHEN '4beac1b2-3b73-4e16-a3de-801c95b11110' THEN 'inappropriate'
  END,
  active = 1,
  resolution = NULL,
  resolved_at = NULL,
  created_at = CASE id
    WHEN '4beac1b2-3b73-4e16-a3de-801c95b11110'
      THEN CAST(strftime('%s', 'now') AS INTEGER) * 1000 - 345600000
    ELSE CAST(strftime('%s', 'now') AS INTEGER) * 1000
  END,
  notified_at = NULL,
  notification_attempts = 5,
  notification_claimed_at = NULL
WHERE id IN (
  '4beac1b2-3b73-4e16-a3de-801c95b11102',
  '4beac1b2-3b73-4e16-a3de-801c95b11106',
  '4beac1b2-3b73-4e16-a3de-801c95b11108',
  '4beac1b2-3b73-4e16-a3de-801c95b11110'
);

UPDATE posts
SET status = 'public',
  hide_at = (SELECT created_at + 259200000 FROM reports WHERE reports.post_id = posts.id AND reports.active = 1),
  moderation_reason = '開発用通報サンプル：公開期限確認用',
  updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE id IN (
  '4beac1b2-3b73-4e16-a3de-801c95b11101',
  '4beac1b2-3b73-4e16-a3de-801c95b11105',
  '4beac1b2-3b73-4e16-a3de-801c95b11107',
  '4beac1b2-3b73-4e16-a3de-801c95b11109'
);

UPDATE posts
SET title = '【開発用】誤情報通報の確認用コンテンツ',
  body = '誤情報の通報表示を確認するための開発用データです。事実を主張する内容ではありません。',
  category = '科学',
  tags = '["開発用", "誤情報"]',
  source = 'https://example.invalid/development-misinformation',
  fingerprint = 'development-submissions-misinformation',
  updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE id = '4beac1b2-3b73-4e16-a3de-801c95b11105'
  AND title = '【開発用】著作権通報の確認用コンテンツ';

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


-- ページ送り確認用。番号を固定し、再実行しても同じサンプルを増やさない。
WITH RECURSIVE sample(n) AS (
  VALUES (1) UNION ALL SELECT n + 1 FROM sample WHERE n < 62
)
INSERT OR IGNORE INTO posts (
  id, kind, status, title, body, category, tags, source, fingerprint,
  created_at, updated_at, reviewed_version
)
SELECT
  printf('4beac1b2-3b73-4e16-a3de-%012d', 200000 + n),
  'official', 'public', printf('【開発用】ページ送り確認用の雑学 %02d', n),
  '管理画面のページ送りを確認するためのサンプルです。実際の雑学ではありません。',
  '科学', '["開発用", "ページ送り"]', 'https://example.invalid/development-pagination',
  printf('development-pagination-%02d', n), unixepoch() * 1000 - n * 1000,
  unixepoch() * 1000 - n * 1000, 0
FROM sample;

-- 1アカウントあたりの通報件数を超えないよう、サンプルごとに通報者を分ける。
WITH RECURSIVE sample(n) AS (
  VALUES (1) UNION ALL SELECT n + 1 FROM sample WHERE n < 62
)
INSERT OR IGNORE INTO user (id, name, email, email_verified, created_at, updated_at)
SELECT printf('development-pagination-reporter-%02d', n),
  printf('開発用ページ送り通報者 %02d', n),
  printf('development-pagination-reporter-%02d@example.invalid', n),
  1, unixepoch() * 1000 - 172800000, unixepoch() * 1000
FROM sample;

WITH RECURSIVE sample(n) AS (
  VALUES (1) UNION ALL SELECT n + 1 FROM sample WHERE n < 62
)
INSERT INTO reports (id, user_id, post_id, reason, active, created_at, notification_attempts)
SELECT
  printf('4beac1b2-3b73-4e16-a3de-%012d', 210000 + n),
  printf('development-pagination-reporter-%02d', n),
  printf('4beac1b2-3b73-4e16-a3de-%012d', 200000 + n),
  'inappropriate', 1, unixepoch() * 1000 - n * 1000, 5
FROM sample
WHERE NOT EXISTS (
  SELECT 1 FROM reports WHERE id = printf('4beac1b2-3b73-4e16-a3de-%012d', 210000 + n)
);

-- 一覧用データは管理者確認待ちのままにし、追加分のAI再審査だけ止める。
UPDATE ai_reviews SET state = 'superseded', finished_at = unixepoch() * 1000
WHERE state = 'queued'
  AND id IN (
    SELECT 'report-' || id FROM reports WHERE user_id GLOB 'development-pagination-reporter-[0-9][0-9]'
  );

WITH RECURSIVE sample(n) AS (
  VALUES (1) UNION ALL SELECT n + 1 FROM sample WHERE n < 62
)
INSERT OR IGNORE INTO rights_claims (
  id, post_link, email, details, created_at, notification_attempts
)
SELECT
  printf('4beac1b2-3b73-4e16-a3de-%012d', 220000 + n),
  printf('http://localhost:5173/#post/4beac1b2-3b73-4e16-a3de-%012d', 200000 + n),
  printf('development-pagination-claimant-%02d@example.invalid', n),
  printf('【開発用】ページ送り確認用の権利侵害の申出 %02d。実際の申出ではありません。', n),
  unixepoch() * 1000 - n * 1000, 5
FROM sample;

WITH RECURSIVE sample(n) AS (
  VALUES (1) UNION ALL SELECT n + 1 FROM sample WHERE n < 62
)
INSERT OR IGNORE INTO inquiries (
  id, email, subject, body, created_at, notification_attempts
)
SELECT
  printf('4beac1b2-3b73-4e16-a3de-%012d', 230000 + n),
  printf('development-pagination-contact-%02d@example.invalid', n),
  printf('【開発用】ページ送り確認用のお問い合わせ %02d', n),
  '管理画面のページ送りを確認するためのサンプルです。実際のお問い合わせではありません。',
  unixepoch() * 1000 - n * 1000, 5
FROM sample;
