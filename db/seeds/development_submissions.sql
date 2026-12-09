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

-- BEGIN DEVELOPMENT MODERATION HISTORY SAMPLE
INSERT OR IGNORE INTO user (id, name, email, email_verified, created_at, updated_at)
VALUES
  ('development-moderation-author', '開発用投稿者', 'development-moderation-author@example.invalid', 1, unixepoch() * 1000 - 864000000, unixepoch() * 1000),
  ('development-moderation-reporter', '開発用通報者（処分履歴）', 'development-moderation-reporter@example.invalid', 1, unixepoch() * 1000 - 864000000, unixepoch() * 1000);

INSERT INTO posts (
  id, author_id, kind, status, title, body, category, tags, source, fingerprint, created_at, updated_at, reviewed_version
)
SELECT
  '4beac1b2-3b73-4e16-a3de-801c95b11201', 'development-moderation-author',
  'member', 'public', '【開発用】投稿者の違反・処分履歴を確認',
  '架空の投稿者と通報です。管理画面で通報を開くと、この投稿者の過去の違反記録を確認できます。',
  '科学', '["開発用"]', 'https://example.invalid/development-moderation', 'development-moderation-history',
  unixepoch() * 1000, unixepoch() * 1000, 0
WHERE NOT EXISTS (SELECT 1 FROM posts WHERE id = '4beac1b2-3b73-4e16-a3de-801c95b11201');

INSERT INTO reports (id, user_id, post_id, reason, active, created_at, notification_attempts)
SELECT '4beac1b2-3b73-4e16-a3de-801c95b11202', 'development-moderation-reporter',
  '4beac1b2-3b73-4e16-a3de-801c95b11201', 'privacy', 1, unixepoch() * 1000, 5
WHERE NOT EXISTS (SELECT 1 FROM reports WHERE id = '4beac1b2-3b73-4e16-a3de-801c95b11202');

UPDATE ai_reviews SET state = 'superseded', finished_at = unixepoch() * 1000
WHERE id = 'report-4beac1b2-3b73-4e16-a3de-801c95b11202' AND state = 'queued';

INSERT OR IGNORE INTO moderation_cases (
  id, author_id, post_id, post_created_at, state, rule, explanation, confirmed_at, notice_at
) VALUES (
  'db010000000000000000000000000001', 'development-moderation-author',
  '4beac1b2-3b73-4e16-a3de-801c95b11203', unixepoch() * 1000 - 777600000,
  'confirmed', 'spam', '開発用：別の投稿に対する確定済みの違反記録です。',
  unixepoch() * 1000 - 691200000, unixepoch() * 1000 - 691200000
);
-- END DEVELOPMENT MODERATION HISTORY SAMPLE

-- BEGIN DEVELOPMENT MODERATION SCENARIOS

-- ローカル専用。認証情報なし。再実行しても管理画面で変更した状態を初期化しない。

-- fixtureの時刻は投入時を基準にし、実在のユーザー・投稿には触れない。

WITH fixture(id, name) AS (VALUES
  ('dev-moderation-scenario-author-01', '架空の投稿者 01'),
  ('dev-moderation-scenario-author-02', '架空の投稿者 02'),
  ('dev-moderation-scenario-author-03', '架空の投稿者 03'),
  ('dev-moderation-scenario-author-06', '架空の投稿者 06'),
  ('dev-moderation-scenario-author-07', '架空の投稿者 07'),
  ('dev-moderation-scenario-author-08', '架空の投稿者 08'),
  ('dev-moderation-scenario-author-09', '架空の投稿者 09'),
  ('dev-moderation-scenario-author-11', '架空の投稿者 11'),
  ('dev-moderation-scenario-author-12', '架空の投稿者 12'),
  ('dev-moderation-scenario-author-13', '架空の投稿者 13'),
  ('dev-moderation-scenario-reporter-01-01', '架空の通報者 01-01'),
  ('dev-moderation-scenario-reporter-02-01', '架空の通報者 02-01'),
  ('dev-moderation-scenario-reporter-03-01', '架空の通報者 03-01'),
  ('dev-moderation-scenario-reporter-03-02', '架空の通報者 03-02'),
  ('dev-moderation-scenario-reporter-03-03', '架空の通報者 03-03'),
  ('dev-moderation-scenario-reporter-04-01', '架空の通報者 04-01'),
  ('dev-moderation-scenario-reporter-05-01', '架空の通報者 05-01'),
  ('dev-moderation-scenario-reporter-06-01', '架空の通報者 06-01'),
  ('dev-moderation-scenario-reporter-07-01', '架空の通報者 07-01'),
  ('dev-moderation-scenario-reporter-08-01', '架空の通報者 08-01'),
  ('dev-moderation-scenario-reporter-09-01', '架空の通報者 09-01'),
  ('dev-moderation-scenario-reporter-09-02', '架空の通報者 09-02'),
  ('dev-moderation-scenario-reporter-10-01', '架空の通報者 10-01'),
  ('dev-moderation-scenario-reporter-11-01', '架空の通報者 11-01'),
  ('dev-moderation-scenario-reporter-12-01', '架空の通報者 12-01'),
  ('dev-moderation-scenario-reporter-13-01', '架空の通報者 13-01'),
  ('dev-moderation-scenario-reporter-14-01', '架空の通報者 14-01'),
  ('dev-moderation-scenario-reporter-15-01', '架空の通報者 15-01')
)
INSERT OR IGNORE INTO user (id, name, email, email_verified, created_at, updated_at)
SELECT id, name, id || '@example.invalid', 1, CAST(unixepoch('subsec') * 1000 AS INTEGER) - 864000000, CAST(unixepoch('subsec') * 1000 AS INTEGER) FROM fixture
WHERE NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1');

WITH fixture(id, author_id, kind, n, title) AS (VALUES
  ('4beac1b2-3b73-4e16-a3de-000000410001', 'dev-moderation-scenario-author-01', 'member', 1, '【開発用・通報 01】公開中・過去の違反なし'),
  ('4beac1b2-3b73-4e16-a3de-000000410002', 'dev-moderation-scenario-author-02', 'member', 2, '【開発用・通報 02】自動非表示・過去の違反あり'),
  ('4beac1b2-3b73-4e16-a3de-000000410003', 'dev-moderation-scenario-author-03', 'member', 3, '【開発用・通報 03】3件の通報を一括で判断'),
  ('4beac1b2-3b73-4e16-a3de-000000410004', NULL, 'official', 4, '【開発用・通報 04】公式投稿・受理済み（取り消し可）'),
  ('4beac1b2-3b73-4e16-a3de-000000410005', NULL, 'ai', 5, '【開発用・通報 05】AI生成・受理済み（取り消し可）'),
  ('4beac1b2-3b73-4e16-a3de-000000410006', 'dev-moderation-scenario-author-06', 'member', 6, '【開発用・通報 06】違反確定・投稿制限なし'),
  ('4beac1b2-3b73-4e16-a3de-000000410007', 'dev-moderation-scenario-author-07', 'member', 7, '【開発用・通報 07】違反確定・投稿制限中・異議確認待ち'),
  ('4beac1b2-3b73-4e16-a3de-000000410008', 'dev-moderation-scenario-author-08', 'member', 8, '【開発用・通報 08】違反確定・異議棄却済み'),
  ('4beac1b2-3b73-4e16-a3de-000000410009', 'dev-moderation-scenario-author-09', 'member', 9, '【開発用・通報 09】違反なし・2件を再確認に戻せる'),
  ('4beac1b2-3b73-4e16-a3de-000000410010', NULL, 'official', 10, '【開発用・通報 10】受理を取り消し済み・再確認待ち'),
  ('4beac1b2-3b73-4e16-a3de-000000410011', 'dev-moderation-scenario-author-11', 'member', 11, '【開発用・通報 11】異議認容でアウトと投稿制限を解除済み'),
  ('4beac1b2-3b73-4e16-a3de-000000410012', 'dev-moderation-scenario-author-12', 'member', 12, '【開発用・通報 12】違反を取り消しても別理由で非公開を維持'),
  ('4beac1b2-3b73-4e16-a3de-000000410013', 'dev-moderation-scenario-author-13', 'member', 13, '【開発用・通報 13】削除済み・確定した違反履歴あり'),
  ('4beac1b2-3b73-4e16-a3de-000000410014', NULL, 'ai', 14, '【開発用・通報 14】AI生成・管理者確認待ち'),
  ('4beac1b2-3b73-4e16-a3de-000000410015', NULL, 'official', 15, '【開発用・通報 15】公式投稿・自動非表示・管理者確認待ち')
)
INSERT INTO posts (id, author_id, kind, status, title, body, category, tags, source, fingerprint, created_at, updated_at, reviewed_version)
SELECT f.id, f.author_id, f.kind, 'public', f.title,
  printf('通報・処分の表示確認用の架空の本文 %02d。実在する投稿ではありません。', f.n),
  '科学', '["開発用", "通報シナリオ"]', 'https://example.invalid/development-moderation',
  printf('development-moderation-scenario-%02d', f.n), CAST(unixepoch('subsec') * 1000 AS INTEGER) - 259200000, CAST(unixepoch('subsec') * 1000 AS INTEGER) - 259200000, 0
FROM fixture f WHERE NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1') AND NOT EXISTS (SELECT 1 FROM posts WHERE id = f.id);

WITH fixture(id, post_id, user_id, reason, age) AS (VALUES
  ('4beac1b2-3b73-4e16-a3de-000000420011', '4beac1b2-3b73-4e16-a3de-000000410001', 'dev-moderation-scenario-reporter-01-01', 'spam', 172739),
  ('4beac1b2-3b73-4e16-a3de-000000420021', '4beac1b2-3b73-4e16-a3de-000000410002', 'dev-moderation-scenario-reporter-02-01', 'privacy', 172679),
  ('4beac1b2-3b73-4e16-a3de-000000420031', '4beac1b2-3b73-4e16-a3de-000000410003', 'dev-moderation-scenario-reporter-03-01', 'spam', 172619),
  ('4beac1b2-3b73-4e16-a3de-000000420032', '4beac1b2-3b73-4e16-a3de-000000410003', 'dev-moderation-scenario-reporter-03-02', 'misinformation', 172618),
  ('4beac1b2-3b73-4e16-a3de-000000420033', '4beac1b2-3b73-4e16-a3de-000000410003', 'dev-moderation-scenario-reporter-03-03', 'inappropriate', 172617),
  ('4beac1b2-3b73-4e16-a3de-000000420041', '4beac1b2-3b73-4e16-a3de-000000410004', 'dev-moderation-scenario-reporter-04-01', 'spam', 172559),
  ('4beac1b2-3b73-4e16-a3de-000000420051', '4beac1b2-3b73-4e16-a3de-000000410005', 'dev-moderation-scenario-reporter-05-01', 'misinformation', 172499),
  ('4beac1b2-3b73-4e16-a3de-000000420061', '4beac1b2-3b73-4e16-a3de-000000410006', 'dev-moderation-scenario-reporter-06-01', 'copyright', 172439),
  ('4beac1b2-3b73-4e16-a3de-000000420071', '4beac1b2-3b73-4e16-a3de-000000410007', 'dev-moderation-scenario-reporter-07-01', 'privacy', 172379),
  ('4beac1b2-3b73-4e16-a3de-000000420081', '4beac1b2-3b73-4e16-a3de-000000410008', 'dev-moderation-scenario-reporter-08-01', 'abuse', 172319),
  ('4beac1b2-3b73-4e16-a3de-000000420091', '4beac1b2-3b73-4e16-a3de-000000410009', 'dev-moderation-scenario-reporter-09-01', 'spam', 172259),
  ('4beac1b2-3b73-4e16-a3de-000000420092', '4beac1b2-3b73-4e16-a3de-000000410009', 'dev-moderation-scenario-reporter-09-02', 'inappropriate', 172258),
  ('4beac1b2-3b73-4e16-a3de-000000420101', '4beac1b2-3b73-4e16-a3de-000000410010', 'dev-moderation-scenario-reporter-10-01', 'spam', 172199),
  ('4beac1b2-3b73-4e16-a3de-000000420111', '4beac1b2-3b73-4e16-a3de-000000410011', 'dev-moderation-scenario-reporter-11-01', 'copyright', 172139),
  ('4beac1b2-3b73-4e16-a3de-000000420121', '4beac1b2-3b73-4e16-a3de-000000410012', 'dev-moderation-scenario-reporter-12-01', 'privacy', 172079),
  ('4beac1b2-3b73-4e16-a3de-000000420131', '4beac1b2-3b73-4e16-a3de-000000410013', 'dev-moderation-scenario-reporter-13-01', 'spam', 172019),
  ('4beac1b2-3b73-4e16-a3de-000000420141', '4beac1b2-3b73-4e16-a3de-000000410014', 'dev-moderation-scenario-reporter-14-01', 'misinformation', 171959),
  ('4beac1b2-3b73-4e16-a3de-000000420151', '4beac1b2-3b73-4e16-a3de-000000410015', 'dev-moderation-scenario-reporter-15-01', 'privacy', 171899)
)
INSERT INTO reports (id, post_id, user_id, reason, active, created_at, notification_attempts)
SELECT f.id, f.post_id, f.user_id, f.reason, 1, CAST(unixepoch('subsec') * 1000 AS INTEGER) - f.age * 1000, 5 FROM fixture f
WHERE NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1') AND NOT EXISTS (SELECT 1 FROM reports WHERE id = f.id)
ORDER BY f.age DESC;

-- 実際のAI審査や通知メールは動かさない。
UPDATE ai_reviews SET state = 'superseded', finished_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
WHERE state = 'queued' AND NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1') AND id IN (
  SELECT 'report-' || id FROM reports WHERE user_id GLOB 'dev-moderation-scenario-reporter-*'
);

DELETE FROM moderation_cases WHERE state = 'pending' AND NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1')
  AND post_id IN ('4beac1b2-3b73-4e16-a3de-000000410006', '4beac1b2-3b73-4e16-a3de-000000410007', '4beac1b2-3b73-4e16-a3de-000000410008', '4beac1b2-3b73-4e16-a3de-000000410011', '4beac1b2-3b73-4e16-a3de-000000410012', '4beac1b2-3b73-4e16-a3de-000000410013')
  AND author_id GLOB 'dev-moderation-scenario-author-*';

WITH fixture(post_id, batch_id, action, age) AS (VALUES
  ('4beac1b2-3b73-4e16-a3de-000000410004', '4beac1b2-3b73-4e16-a3de-000000430004', 'confirm_report_group', 6960),
  ('4beac1b2-3b73-4e16-a3de-000000410005', '4beac1b2-3b73-4e16-a3de-000000430005', 'confirm_report_group', 6900),
  ('4beac1b2-3b73-4e16-a3de-000000410006', '4beac1b2-3b73-4e16-a3de-000000430006', 'confirm_report_group', 6840),
  ('4beac1b2-3b73-4e16-a3de-000000410007', '4beac1b2-3b73-4e16-a3de-000000430007', 'confirm_report_group', 6780),
  ('4beac1b2-3b73-4e16-a3de-000000410008', '4beac1b2-3b73-4e16-a3de-000000430008', 'confirm_report_group', 6720),
  ('4beac1b2-3b73-4e16-a3de-000000410009', '4beac1b2-3b73-4e16-a3de-000000430009', 'clear_report_group', 6660),
  ('4beac1b2-3b73-4e16-a3de-000000410010', '4beac1b2-3b73-4e16-a3de-000000430010', 'confirm_report_group', 6600),
  ('4beac1b2-3b73-4e16-a3de-000000410011', '4beac1b2-3b73-4e16-a3de-000000430011', 'confirm_report_group', 6540),
  ('4beac1b2-3b73-4e16-a3de-000000410012', '4beac1b2-3b73-4e16-a3de-000000430012', 'confirm_report_group', 6480),
  ('4beac1b2-3b73-4e16-a3de-000000410013', '4beac1b2-3b73-4e16-a3de-000000430013', 'confirm_report_group', 6420)
)
INSERT OR IGNORE INTO audit (id, actor_id, action, target, created_at)
SELECT batch_id, NULL, action, post_id, CAST(unixepoch('subsec') * 1000 AS INTEGER) - age * 1000 FROM fixture WHERE NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1');

WITH fixture(post_id, batch_id, outcome, reopened) AS (VALUES
  ('4beac1b2-3b73-4e16-a3de-000000410004', '4beac1b2-3b73-4e16-a3de-000000430004', 'accepted', 0),
  ('4beac1b2-3b73-4e16-a3de-000000410005', '4beac1b2-3b73-4e16-a3de-000000430005', 'accepted', 0),
  ('4beac1b2-3b73-4e16-a3de-000000410006', '4beac1b2-3b73-4e16-a3de-000000430006', 'accepted', 0),
  ('4beac1b2-3b73-4e16-a3de-000000410007', '4beac1b2-3b73-4e16-a3de-000000430007', 'accepted', 0),
  ('4beac1b2-3b73-4e16-a3de-000000410008', '4beac1b2-3b73-4e16-a3de-000000430008', 'accepted', 0),
  ('4beac1b2-3b73-4e16-a3de-000000410009', '4beac1b2-3b73-4e16-a3de-000000430009', 'rejected', 0),
  ('4beac1b2-3b73-4e16-a3de-000000410010', '4beac1b2-3b73-4e16-a3de-000000430010', 'accepted', 1),
  ('4beac1b2-3b73-4e16-a3de-000000410011', '4beac1b2-3b73-4e16-a3de-000000430011', 'accepted', 0),
  ('4beac1b2-3b73-4e16-a3de-000000410012', '4beac1b2-3b73-4e16-a3de-000000430012', 'accepted', 0),
  ('4beac1b2-3b73-4e16-a3de-000000410013', '4beac1b2-3b73-4e16-a3de-000000430013', 'accepted', 0)
)
UPDATE reports AS r SET
  active = (SELECT reopened FROM fixture f WHERE f.post_id = r.post_id),
  resolution = (SELECT CASE WHEN reopened = 0 THEN outcome END FROM fixture f WHERE f.post_id = r.post_id),
  resolved_at = (SELECT CASE WHEN f.reopened = 0 THEN a.created_at END FROM fixture f JOIN audit a ON a.id = f.batch_id WHERE f.post_id = r.post_id),
  decision_batch_id = (SELECT batch_id FROM fixture f WHERE f.post_id = r.post_id),
  clear_batch_id = (SELECT CASE WHEN outcome = 'rejected' THEN batch_id END FROM fixture f WHERE f.post_id = r.post_id)
WHERE NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1') AND r.post_id IN (SELECT post_id FROM fixture)
  AND r.user_id GLOB 'dev-moderation-scenario-reporter-*';

WITH fixture(post_id, batch_id, new_status, hide_reason) AS (VALUES
  ('4beac1b2-3b73-4e16-a3de-000000410004', '4beac1b2-3b73-4e16-a3de-000000430004', 'hidden', 'report_violation'),
  ('4beac1b2-3b73-4e16-a3de-000000410005', '4beac1b2-3b73-4e16-a3de-000000430005', 'hidden', 'report_violation'),
  ('4beac1b2-3b73-4e16-a3de-000000410006', '4beac1b2-3b73-4e16-a3de-000000430006', 'hidden', 'report_violation'),
  ('4beac1b2-3b73-4e16-a3de-000000410007', '4beac1b2-3b73-4e16-a3de-000000430007', 'hidden', 'report_violation'),
  ('4beac1b2-3b73-4e16-a3de-000000410008', '4beac1b2-3b73-4e16-a3de-000000430008', 'hidden', 'report_violation'),
  ('4beac1b2-3b73-4e16-a3de-000000410009', '4beac1b2-3b73-4e16-a3de-000000430009', 'public', NULL),
  ('4beac1b2-3b73-4e16-a3de-000000410010', '4beac1b2-3b73-4e16-a3de-000000430010', 'public', NULL),
  ('4beac1b2-3b73-4e16-a3de-000000410011', '4beac1b2-3b73-4e16-a3de-000000430011', 'public', NULL),
  ('4beac1b2-3b73-4e16-a3de-000000410012', '4beac1b2-3b73-4e16-a3de-000000430012', 'hidden', 'admin'),
  ('4beac1b2-3b73-4e16-a3de-000000410013', '4beac1b2-3b73-4e16-a3de-000000430013', 'deleted', NULL)
)
UPDATE posts AS p SET
  status = (SELECT new_status FROM fixture f WHERE f.post_id = p.id),
  hide_at = NULL,
  hidden_reason = (SELECT hide_reason FROM fixture f WHERE f.post_id = p.id),
  moderation_reason = (SELECT CASE hide_reason WHEN 'admin' THEN '開発用：通報対応とは独立した非公開'
    WHEN 'report_violation' THEN '管理者が違反を確認' END FROM fixture f WHERE f.post_id = p.id),
  updated_at = (SELECT a.created_at FROM fixture f JOIN audit a ON a.id = f.batch_id WHERE f.post_id = p.id)
WHERE NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1') AND p.id IN (SELECT post_id FROM fixture);

UPDATE posts SET title = '', body = '', source = '', tags = '[]', reviewed_version = NULL
WHERE id = '4beac1b2-3b73-4e16-a3de-000000410013' AND NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1');

WITH fixture(id, post_id, author_id, batch_id, rule, appeal, revoked) AS (VALUES
  ('db020000000000000000000000000006', '4beac1b2-3b73-4e16-a3de-000000410006', 'dev-moderation-scenario-author-06', '4beac1b2-3b73-4e16-a3de-000000430006', 'copyright', NULL, 0),
  ('db020000000000000000000000000007', '4beac1b2-3b73-4e16-a3de-000000410007', 'dev-moderation-scenario-author-07', '4beac1b2-3b73-4e16-a3de-000000430007', 'privacy', 'open', 0),
  ('db020000000000000000000000000008', '4beac1b2-3b73-4e16-a3de-000000410008', 'dev-moderation-scenario-author-08', '4beac1b2-3b73-4e16-a3de-000000430008', 'abuse', 'rejected', 0),
  ('db020000000000000000000000000011', '4beac1b2-3b73-4e16-a3de-000000410011', 'dev-moderation-scenario-author-11', '4beac1b2-3b73-4e16-a3de-000000430011', 'copyright', 'accepted', 1),
  ('db020000000000000000000000000012', '4beac1b2-3b73-4e16-a3de-000000410012', 'dev-moderation-scenario-author-12', '4beac1b2-3b73-4e16-a3de-000000430012', 'privacy', NULL, 0),
  ('db020000000000000000000000000013', '4beac1b2-3b73-4e16-a3de-000000410013', 'dev-moderation-scenario-author-13', '4beac1b2-3b73-4e16-a3de-000000430013', 'spam', NULL, 0)
)
INSERT OR IGNORE INTO moderation_cases
  (id, post_id, author_id, post_created_at, state, rule, explanation, confirmed_at, confirmation_id,
   appealed_at, appeal_text, appeal_result, appeal_explanation, appeal_resolved_at,
   revoked_at, revocation_source, revocation_reason, notice_at, seen_at)
SELECT f.id, f.post_id, f.author_id, p.created_at,
  CASE WHEN f.revoked = 1 THEN 'revoked' ELSE 'confirmed' END,
  f.rule, '開発用：選択したルールに違反していると判断した架空の記録です。', a.created_at, f.batch_id,
  CASE WHEN f.appeal IS NOT NULL THEN a.created_at + 60000 END,
  CASE WHEN f.appeal IS NOT NULL THEN '開発用：判断の見直しをお願いします。' END,
  CASE WHEN f.appeal != 'open' THEN f.appeal END,
  CASE f.appeal WHEN 'accepted' THEN '開発用：再確認して違反を取り消しました。' WHEN 'rejected' THEN '開発用：確認の結果、違反判定を維持します。' END,
  CASE WHEN f.appeal != 'open' THEN a.created_at + 120000 END,
  CASE WHEN f.revoked = 1 THEN a.created_at + 120000 END,
  CASE WHEN f.revoked = 1 THEN 'appeal' END,
  CASE WHEN f.revoked = 1 THEN '開発用：再確認して違反を取り消しました。' END,
  a.created_at + CASE WHEN f.appeal IN ('accepted', 'rejected') THEN 120000 ELSE 0 END,
  CASE WHEN f.revoked = 1 THEN a.created_at + 180000 END
FROM fixture f JOIN audit a ON a.id = f.batch_id JOIN posts p ON p.id = f.post_id
WHERE NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1');

WITH fixture(id, post_id, age) AS (VALUES
  ('db020000000000000000000000000020', '4beac1b2-3b73-4e16-a3de-000000410020', 777600),
  ('db020000000000000000000000000021', '4beac1b2-3b73-4e16-a3de-000000410021', 8640000)
)
-- 同じ投稿者の直近90日と全期間のカウントを比較できる、過去の確定違反。
INSERT OR IGNORE INTO moderation_cases (id, post_id, author_id, post_created_at, state, rule, explanation, confirmed_at, notice_at, seen_at)
SELECT id, post_id, 'dev-moderation-scenario-author-02', CAST(unixepoch('subsec') * 1000 AS INTEGER) - age * 1000 - 86400000, 'confirmed', 'spam',
  '開発用：削除済みの別投稿に対する過去の違反です。',
  CAST(unixepoch('subsec') * 1000 AS INTEGER) - age * 1000, CAST(unixepoch('subsec') * 1000 AS INTEGER) - age * 1000, CAST(unixepoch('subsec') * 1000 AS INTEGER) - age * 1000
FROM fixture WHERE NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1');

INSERT OR IGNORE INTO moderation_posting_restrictions
  (id, case_id, author_id, explanation, starts_at, expires_at, ended_at)
SELECT 'dev-moderation-scenario-restriction-' || id, id, author_id,
  '開発用：期限付き投稿制限の確認。', confirmed_at, confirmed_at + 604800000,
  CASE WHEN state = 'revoked' THEN revoked_at END
FROM moderation_cases WHERE id IN ('db020000000000000000000000000007', 'db020000000000000000000000000011') AND NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1');

INSERT OR IGNORE INTO report_decision_undos
  (id, post_id, batch_id, actor_id, reason, accepted, decided_at, report_ids, created_at)
SELECT 'dev-moderation-scenario-undo-10', '4beac1b2-3b73-4e16-a3de-000000410010', a.id, 'dev-moderation-scenario-admin',
  '開発用：公式投稿を誤って受理したため、対応を取り消して再確認します。', 1, a.created_at,
  json_array('4beac1b2-3b73-4e16-a3de-000000420101'), a.created_at + 120000
FROM audit a WHERE a.id = '4beac1b2-3b73-4e16-a3de-000000430010' AND NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1');

UPDATE posts SET status = 'hidden', hidden_reason = 'report_timeout', updated_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
WHERE id IN ('4beac1b2-3b73-4e16-a3de-000000410002', '4beac1b2-3b73-4e16-a3de-000000410003', '4beac1b2-3b73-4e16-a3de-000000410015')
  AND status = 'public' AND hide_at <= CAST(unixepoch('subsec') * 1000 AS INTEGER) AND NOT EXISTS (SELECT 1 FROM audit WHERE id = 'dev-moderation-scenarios-v1');

INSERT OR IGNORE INTO audit (id, actor_id, action, target, created_at)
VALUES ('dev-moderation-scenarios-v1', NULL, 'development_seed', 'moderation_scenarios', CAST(unixepoch('subsec') * 1000 AS INTEGER));
-- END DEVELOPMENT MODERATION SCENARIOS
