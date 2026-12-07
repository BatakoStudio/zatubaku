import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

const base = 1_800_000_000_000
const hour = 3_600_000
const day = 24 * hour

function fixture() {
  const database = new DatabaseSync(':memory:')
  const folder = new URL('../db/migrations/', import.meta.url)
  for (const file of readdirSync(folder).filter(file => file.endsWith('.sql')).sort()) {
    database.exec(readFileSync(new URL(file, folder), 'utf8'))
  }
  const user = database.prepare('INSERT INTO user VALUES (?, ?, ?, 1, NULL, ?, ?)')
  for (const id of ['writer', 'reader1', 'reader2', 'reader3', 'reader4']) {
    user.run(id, id, id + '@example.com', base - day * 2, base)
  }
  user.run('new', 'new', 'new@example.com', base, base)

  function publish(id, fingerprint = id, created = base, body = id) {
    return database.prepare(
      "INSERT INTO posts (id, author_id, kind, status, title, body, category, tags, source, fingerprint, created_at, updated_at) VALUES (?, 'writer', 'member', 'public', ?, ?, '科学', '[]', 'https://example.com/', ?, ?, ?)",
    ).run(id, id, body, fingerprint, created, created)
  }
  function report(post, who, at = base, reason = 'other') {
    return database.prepare('INSERT INTO reports (id, user_id, post_id, reason, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(crypto.randomUUID(), who, post, reason, at)
  }
  function hideAt(post) {
    return database.prepare('SELECT hide_at FROM posts WHERE id = ?').get(post)?.hide_at
  }
  return { database, publish, report, hideAt }
}

test('reports shorten the deadline and never extend an existing deadline', () => {
  const f = fixture()
  f.publish('a')
  f.report('a', 'reader1')
  assert.equal(f.hideAt('a'), base + 3 * day)
  f.report('a', 'reader2', base + hour)
  assert.equal(f.hideAt('a'), base + 25 * hour)
  f.report('a', 'reader3', base + 2 * hour)
  assert.equal(f.hideAt('a'), base + 2 * hour)

  f.publish('b')
  f.report('b', 'reader1')
  f.report('b', 'reader2', base + 66 * hour)
  assert.equal(f.hideAt('b'), base + 72 * hour)
})

test('serious reports hide immediately and a removed post cannot be re-posted with the same title', () => {
  const f = fixture()
  f.publish('a', 'duplicate-title', base, 'same body')
  f.report('a', 'reader1', base, 'privacy')
  assert.equal(f.hideAt('a'), base)
  f.database.exec("UPDATE posts SET status = 'deleted' WHERE id = 'a'")
  assert.throws(() => f.publish('b', 'duplicate-title'), /blocked_repost/)
  assert.throws(() => f.publish('c', 'different-title', base, 'same body'), /blocked_repost/)
  assert.throws(() => f.report('a', 'reader2'), /report_ineligible/)
})

test('report eligibility, uniqueness and rolling daily limits are enforced in SQLite', () => {
  const f = fixture()
  f.publish('post6', 'post6', base - day - 1)
  for (let i = 1; i <= 5; i++) f.publish(`post${i}`)
  assert.throws(() => f.report('post1', 'writer'), /report_ineligible/)
  assert.throws(() => f.report('post1', 'new'), /report_ineligible/)
  f.report('post1', 'reader1')
  assert.throws(() => f.report('post1', 'reader1'), /UNIQUE/)
  for (let i = 2; i <= 5; i++) f.report(`post${i}`, 'reader1')
  assert.throws(() => f.report('post6', 'reader1'), /report_daily_limit/)
  assert.throws(() => f.publish('post7'), /post_daily_limit/)
  f.report('post6', 'new', base + day)
})

test('deleting a user clears personal content while retaining a moderation record', () => {
  const f = fixture()
  f.publish('a')
  f.report('a', 'reader1')
  f.database.exec("DELETE FROM user WHERE id IN ('writer', 'reader1')")
  const post = f.database.prepare("SELECT status, title, body, author_id FROM posts WHERE id = 'a'").get()
  assert.deepEqual({ ...post }, { status: 'deleted', title: '', body: '', author_id: null })
  assert.equal(f.database.prepare("SELECT user_id FROM reports WHERE post_id = 'a'").get()?.user_id, null)
})
