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
})
