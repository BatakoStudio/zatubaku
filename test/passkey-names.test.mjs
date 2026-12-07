import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

const seed = readFileSync(new URL('../db/seeds/passkey_authenticators.sql', import.meta.url), 'utf8')
const windows = '08987058-cadc-4b81-b6e1-30de50dcbe96'
const unknown = '00000000-0000-0000-0000-000000000000'

function fixture(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  for (const file of ['0000_initial.sql', '0005_passkey_names.sql']) {
    db.exec(readFileSync(new URL('../db/migrations/' + file, import.meta.url), 'utf8'))
  }
  const insertUser = db.prepare('INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, 1, 0, 0)')
  insertUser.run('alice', 'Alice', 'alice@example.invalid')
  insertUser.run('bob', 'Bob', 'bob@example.invalid')
  return db
}

function insertKey(db, id, user, aaguid) {
  db.prepare(`
    INSERT INTO passkey (id, user_id, aaguid, credential_id, public_key, counter, device_type, backed_up)
    VALUES (?, ?, ?, ?, 'fixture', 0, 'singleDevice', 0)
  `).run(id, user, aaguid, id)
  return db.prepare('SELECT name FROM passkey WHERE id = ?').get(id).name
}

test('default names distinguish authenticators and keep separate counters per user', t => {
  const db = fixture(t)
  assert.equal(insertKey(db, 'unseeded', 'alice', windows), 'Passkey 1')
  db.exec(seed)
  assert.equal(insertKey(db, 'unknown', 'alice', unknown), 'Passkey 2')
  assert.equal(insertKey(db, 'null', 'bob', null), 'Passkey 1')
  assert.equal(insertKey(db, 'win1', 'alice', windows.toUpperCase()), 'Windows Hello')
  assert.equal(insertKey(db, 'win2', 'alice', windows), 'Windows Hello (2)')
  assert.equal(insertKey(db, 'win-other', 'bob', windows), 'Windows Hello')
  db.exec("UPDATE passkey SET name = 'Personal key' WHERE id = 'win1'")
  db.exec("DELETE FROM passkey WHERE id IN ('win2', 'unknown')")
  assert.equal(insertKey(db, 'win3', 'alice', windows), 'Windows Hello (3)')
  assert.equal(insertKey(db, 'new-unknown', 'alice', null), 'Passkey 3')
  db.exec(seed)
  assert.equal(db.prepare("SELECT name FROM passkey WHERE id = 'win1'").get().name, 'Personal key')
  assert.equal(db.prepare("SELECT name FROM passkey WHERE id = 'unseeded'").get().name, 'Passkey 1')
})

test('synchronization replaces the master, preserves passkey names, and rolls back invalid seeds', t => {
  const db = fixture(t)
  db.exec(seed)
  assert.equal(insertKey(db, 'old', 'alice', windows), 'Windows Hello')
  const rows = () => db.prepare('SELECT aaguid, name FROM passkey_authenticators ORDER BY aaguid').all()
  const original = rows()
  const replace = db.prepare('INSERT INTO passkey_authenticator_seed (entries) VALUES (?)')
  assert.throws(() => replace.run(JSON.stringify([[windows, 'One'], [windows.toUpperCase(), 'Duplicate']])), /UNIQUE/)
  assert.deepEqual(rows(), original)
  replace.run(JSON.stringify([[windows, 'Updated authenticator'], [unknown, 'New authenticator']]))
  assert.equal(rows().length, 2)
  assert.equal(db.prepare('SELECT name FROM passkey_authenticators WHERE aaguid = ?').get(windows).name, 'Updated authenticator')
  assert.equal(db.prepare('SELECT name FROM passkey_authenticators WHERE aaguid = ?').get(unknown).name, 'New authenticator')
  assert.equal(db.prepare("SELECT name FROM passkey WHERE id = 'old'").get().name, 'Windows Hello')
  assert.equal(insertKey(db, 'new', 'alice', windows), 'Updated authenticator')
  db.exec(seed)
  assert.deepEqual(rows(), original)
})
