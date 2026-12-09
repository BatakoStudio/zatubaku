import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

test('development submission seed creates management samples without sending mail and is repeatable', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const migrations = new URL('../db/migrations/', import.meta.url)
  for (const file of readdirSync(migrations).filter(file => file.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(file, migrations), 'utf8'))
  }
  db.exec(readFileSync(new URL('../db/seeds/initial.sql', import.meta.url), 'utf8'))
  const seed = readFileSync(new URL('../db/seeds/development_submissions.sql', import.meta.url), 'utf8')
  db.exec(seed)
  db.exec(seed)

  const report = db.prepare(`
    SELECT r.reason, r.active, r.created_at, r.notification_attempts, r.notified_at,
      p.title, p.body, p.author_id, p.status, p.hide_at
    FROM reports r JOIN posts p ON p.id = r.post_id
    WHERE r.id = '4beac1b2-3b73-4e16-a3de-801c95b11102'
  `).get()
  assert.equal(report.reason, 'inappropriate')
  assert.equal(report.active, 1)
  assert.equal(report.notification_attempts, 5)
  assert.equal(report.notified_at, null)
  assert.match(report.title, /開発用/)
  assert.match(report.body, /開発用データ/)
  assert.equal(report.author_id, null)
  assert.equal(report.status, 'public')
  assert.equal(report.hide_at - report.created_at, 259200000)
  assert.equal(db.prepare(`
    SELECT count(*) AS count FROM user WHERE id = 'development-report-user'
  `).get().count, 1)
  const developmentContent = db.prepare(`
    SELECT p.id, p.status, p.hide_at, r.reason, r.active, r.created_at, r.notification_attempts, r.notified_at
    FROM posts p JOIN reports r ON r.post_id = p.id
    WHERE p.id IN (
      '4beac1b2-3b73-4e16-a3de-801c95b11101',
      '4beac1b2-3b73-4e16-a3de-801c95b11105',
      '4beac1b2-3b73-4e16-a3de-801c95b11107',
      '4beac1b2-3b73-4e16-a3de-801c95b11109'
    )
    ORDER BY p.id
  `).all()
  assert.equal(developmentContent.length, 4)
  const visibleSamples = developmentContent.filter(item => item.id !== '4beac1b2-3b73-4e16-a3de-801c95b11109')
  assert.equal(visibleSamples.length, 3)
  assert.ok(visibleSamples.every(item =>
    item.status === 'public' && item.hide_at > Date.now() && item.hide_at - item.created_at === 259200000 &&
    item.active === 1 && item.notification_attempts === 5 && item.notified_at === null))
  const expiredSample = developmentContent.find(item => item.id === '4beac1b2-3b73-4e16-a3de-801c95b11109')
  assert.equal(expiredSample.status, 'public')
  assert.ok(expiredSample.hide_at <= Date.now())
  assert.ok(expiredSample.active === 1 && expiredSample.notification_attempts === 5 && expiredSample.notified_at === null)
  assert.deepEqual(new Set(developmentContent.map(item => item.reason)), new Set(['inappropriate', 'misinformation', 'spam']))

  assert.equal(db.prepare(`
    SELECT count(*) AS count FROM rights_claims
    WHERE id = '4beac1b2-3b73-4e16-a3de-801c95b11103' AND notification_attempts = 5
  `).get().count, 1)
  assert.equal(db.prepare(`
    SELECT count(*) AS count FROM inquiries
    WHERE id = '4beac1b2-3b73-4e16-a3de-801c95b11104' AND notification_attempts = 5
  `).get().count, 1)
  assert.equal(db.prepare(`
    SELECT count(*) AS count FROM posts WHERE id = '4beac1b2-3b73-4e16-a3de-801c95b11101'
  `).get().count, 1)

  const authorSample = db.prepare(`
    SELECT p.author_id, p.kind, r.active, r.notification_attempts, r.notified_at
    FROM reports r JOIN posts p ON p.id = r.post_id
    WHERE r.id = '4beac1b2-3b73-4e16-a3de-801c95b11202'
  `).get()
  assert.equal(authorSample.author_id, 'development-moderation-author')
  assert.equal(authorSample.kind, 'member')
  assert.equal(authorSample.active, 1)
  assert.equal(authorSample.notification_attempts, 5)
  assert.equal(authorSample.notified_at, null)
  assert.equal(db.prepare("SELECT count(*) AS n FROM moderation_cases WHERE state = 'confirmed' AND author_id = ?")
    .get(authorSample.author_id).n, 1)
  assert.equal(db.prepare("SELECT state FROM ai_reviews WHERE id = 'report-4beac1b2-3b73-4e16-a3de-801c95b11202'").get().state, 'superseded')

  // The admin API reads 31 rows to decide whether another 30-row page exists.
  const paginationSamples = [
    ['posts', "fingerprint GLOB 'development-pagination-[0-9][0-9]'"],
    ['reports', "user_id GLOB 'development-pagination-reporter-[0-9][0-9]'"],
    ['rights_claims', "email GLOB 'development-pagination-claimant-*@example.invalid'"],
    ['inquiries', "email GLOB 'development-pagination-contact-*@example.invalid'"],
  ]
  for (const [table, predicate] of paginationSamples) {
    const select = db.prepare(`SELECT id FROM ${table} WHERE ${predicate} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`)
    const first = select.all(31, 0)
    const second = select.all(31, 30)
    assert.equal(first.length, 31, `${table}: first page advertises a next page`)
    const third = select.all(31, 60)
    assert.equal(second.length, 31, `${table}: middle page has both a previous and a next page`)
    assert.equal(third.length, 2, `${table}: the last page has exactly two samples after reseeding`)
    assert.equal(new Set([...first.slice(0, 30), ...second.slice(0, 30), ...third].map(row => row.id)).size, 62)
  }
  for (const [table, predicate] of paginationSamples.slice(1)) {
    assert.equal(db.prepare(`SELECT count(*) AS count FROM ${table}
      WHERE ${predicate} AND notification_attempts = 5 AND notified_at IS NULL`).get().count, 62)
  }
  assert.equal(db.prepare(`
    SELECT count(*) AS count FROM ai_reviews r JOIN posts p ON p.id = r.post_id
    WHERE p.fingerprint GLOB 'development-pagination-[0-9][0-9]' AND r.state = 'superseded'
  `).get().count, 62)

  const scenarioPost = n => `4beac1b2-3b73-4e16-a3de-${String(410000 + n).padStart(12, '0')}`
  const scenario = n => db.prepare(`SELECT p.kind, p.status, p.hide_at, p.hidden_reason, p.author_id,
    (SELECT count(*) FROM reports WHERE post_id = p.id AND active = 1) AS pending,
    (SELECT count(*) FROM reports WHERE post_id = p.id AND resolution = 'accepted') AS accepted,
    (SELECT count(*) FROM reports WHERE post_id = p.id AND resolution = 'rejected') AS rejected
    FROM posts p WHERE p.id = ?`).get(scenarioPost(n))
  assert.equal(db.prepare("SELECT count(*) AS n FROM posts WHERE fingerprint GLOB 'development-moderation-scenario-*'").get().n, 15)
  assert.equal(db.prepare("SELECT count(*) AS n FROM user WHERE id GLOB 'dev-moderation-scenario-author-*' AND email LIKE '%@example.invalid'").get().n, 10)
  assert.equal(db.prepare("SELECT count(*) AS n FROM session WHERE user_id GLOB 'dev-moderation-scenario-*'").get().n, 0)
  assert.equal(db.prepare("SELECT count(*) AS n FROM reports WHERE user_id GLOB 'dev-moderation-scenario-reporter-*' AND notification_attempts = 5 AND notified_at IS NULL").get().n, 18)
  assert.equal(db.prepare(`SELECT count(*) AS n FROM ai_reviews q JOIN posts p ON p.id = q.post_id
    WHERE p.fingerprint GLOB 'development-moderation-scenario-*' AND q.state IN ('queued', 'running')`).get().n, 0)

  assert.equal(scenario(1).status, 'public')
  assert.ok(scenario(1).hide_at > Date.now())
  assert.equal(scenario(2).hidden_reason, 'report_timeout')
  assert.equal(db.prepare("SELECT count(*) AS n FROM moderation_cases WHERE author_id = ? AND state = 'confirmed'").get(scenario(2).author_id).n, 2)
  assert.equal(db.prepare("SELECT count(*) AS n FROM moderation_cases WHERE author_id = ? AND state = 'confirmed' AND confirmed_at > ?")
    .get(scenario(2).author_id, Date.now() - 90 * 86400000).n, 1)
  assert.equal(scenario(3).pending, 3)
  assert.equal(scenario(3).hidden_reason, 'report_timeout')
  assert.equal(scenario(4).kind, 'official')
  assert.equal(scenario(4).accepted, 1)
  assert.equal(scenario(5).kind, 'ai')
  assert.equal(scenario(5).accepted, 1)
  assert.equal(scenario(6).kind, 'member')
  const violation = n => db.prepare(`SELECT m.state, m.appealed_at, m.appeal_result, m.appeal_resolved_at, m.revocation_source,
    (SELECT count(*) FROM moderation_posting_restrictions r WHERE r.case_id = m.id
      AND r.ended_at IS NULL AND r.expires_at > ?) AS restriction_active
    FROM moderation_cases m WHERE m.post_id = ? AND m.state IN ('confirmed', 'revoked')`).get(Date.now(), scenarioPost(n))
  assert.equal(violation(6).restriction_active, 0)
  assert.ok(violation(7).appealed_at)
  assert.equal(violation(7).appeal_resolved_at, null)
  assert.equal(violation(7).restriction_active, 1)
  assert.equal(violation(8).appeal_result, 'rejected')
  assert.equal(scenario(9).rejected, 2)
  assert.equal(db.prepare('SELECT count(DISTINCT decision_batch_id) AS n FROM reports WHERE post_id = ?').get(scenarioPost(9)).n, 1)
  assert.equal(scenario(10).pending, 1)
  assert.equal(db.prepare("SELECT count(*) AS n FROM report_decision_undos WHERE post_id = ? AND reason != ''").get(scenarioPost(10)).n, 1)
  assert.equal(violation(11).state, 'revoked')
  assert.equal(violation(11).revocation_source, 'appeal')
  assert.equal(violation(11).restriction_active, 0)
  assert.equal(scenario(12).hidden_reason, 'admin')
  assert.equal(scenario(13).status, 'deleted')
  assert.equal(scenario(14).kind, 'ai')
  assert.equal(scenario(14).pending, 1)
  assert.equal(scenario(15).kind, 'official')
  assert.equal(scenario(15).hidden_reason, 'report_timeout')

  // Reseeding must not put back a sample that the administrator already processed.
  db.prepare("UPDATE reports SET active = 0, resolution = 'rejected' WHERE post_id = ?").run(scenarioPost(3))
  db.exec(seed)
  assert.equal(scenario(3).pending, 0)
  assert.equal(scenario(3).rejected, 3)

})
