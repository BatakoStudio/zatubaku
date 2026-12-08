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
})
