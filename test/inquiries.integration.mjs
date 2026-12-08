import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { createTestHarness } from 'wrangler'
const origin = 'http://localhost:5173'
async function createLocalUser(db, secret, id) {
  const now = Date.now()
  const token = randomBytes(24).toString('base64url')
  await db.batch([
    db.prepare('INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)')
      .bind(id, id, id + '@example.invalid', now - 172_800_000, now),
    db.prepare('INSERT INTO session (id, token, expires_at, created_at, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), token, now + 3_600_000, now, now, id),
  ])
  const signature = createHmac('sha256', secret).update(token).digest('base64')
  return 'better-auth.session_token=' + encodeURIComponent(token + '.' + signature)
}

test('inquiry intake, management, limits and notification retries', async t => {
  const secret = randomBytes(32).toString('hex')
  const output = resolve('dist/zatubaku')
  const config = JSON.parse(await readFile(join(output, 'wrangler.json'), 'utf8'))
  const root = await mkdtemp(join(tmpdir(), 'zatubaku-inquiries-'))
  const server = createTestHarness({ root, workers: [{ config: {
    name: 'inquiries-integration', main: resolve(output, config.main),
    compatibility_date: config.compatibility_date, compatibility_flags: config.compatibility_flags,
    d1_databases: config.d1_databases.map(db => ({ ...db, database_id: crypto.randomUUID(), migrations_dir: resolve(output, db.migrations_dir) })),
    vars: { APP_ORIGIN: origin, BETTER_AUTH_SECRET: secret,
      TURNSTILE_SITE_KEY: 'fixture', TURNSTILE_SECRET: 'fixture', RESEND_API_KEY: 'fixture',
      MAIL_FROM: 'from@example.invalid', MAIL_REPLY_TO: 'reply@example.invalid', ADMIN_USER_EMAILS: 'staff@example.invalid, second@example.invalid, STAFF@example.invalid' },
  } }] })
  t.after(async () => { try { await server.close() } finally { await rm(root, { recursive: true, force: true }) } })
  const originalFetch = globalThis.fetch
  let mailFails = false
  const sent = []
  const tokens = new Set()
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = input instanceof Request ? input.url : String(input)
    const request = new Request(input, options)
    if (url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
      const token = new URLSearchParams(await request.text()).get('response')
      const action = token?.startsWith('rights-') ? 'rights' : token?.startsWith('report-') ? 'report' : 'contact'
      return Response.json({ success: tokens.delete(token), hostname: 'localhost', action })
    }
    if (url === 'https://api.resend.com/emails') {
      sent.push({ message: await request.json(), key: request.headers.get('idempotency-key') })
      return Response.json({ id: 'fixture' }, { status: mailFails ? 500 : 200 })
    }
    return originalFetch(input, options)
  })
  await server.listen()
  const worker = server.getWorker()
  await worker.applyD1Migrations('DB')
  const { DB } = await worker.getEnv()
  const staff = await createLocalUser(DB, secret, 'staff')
  const member = await createLocalUser(DB, secret, 'member')
  async function call(path, method = 'GET', data, cookie, ip = '192.0.2.1') {
    return server.fetch(origin + '/api/' + path, { method, headers: {
      Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip,
      ...(cookie ? { Cookie: cookie } : {}),
    }, ...(data ? { body: JSON.stringify(data) } : {}) })
  }
  function inquiry(email = 'person@example.invalid') {
    const token = crypto.randomUUID()
    tokens.add(token)
    return { id: crypto.randomUUID(), email, subject: 'Privacy inquiry', body: 'Please explain how my information is handled.', token }
  }
  const data = inquiry()
  assert.equal((await call('contact', 'POST', { ...data, token: 'bad' })).status, 403)
  assert.equal((await call('contact', 'POST', { ...data, body: '' })).status, 400)
  assert.equal((await call('contact', 'POST', data)).status, 201)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].message.to, ['staff@example.invalid', 'second@example.invalid'])
  assert.equal(sent[0].key, 'inquiry/' + data.id)
  assert.ok(!sent[0].message.text.includes(data.email))
  assert.equal((await DB.prepare('SELECT count(*) AS n FROM inquiries').first()).n, 1)
  data.token = crypto.randomUUID(); tokens.add(data.token)
  assert.equal((await call('contact', 'POST', data)).status, 201)
  assert.equal(sent.length, 1)
  assert.equal((await call('contact', 'POST', inquiry())).status, 429)
  assert.equal((await call('admin')).status, 401)
  assert.equal((await call('admin', 'GET', undefined, member)).status, 403)
  assert.equal((await call('admin', 'POST', { action: 'complete_inquiry', id: data.id }, member)).status, 403)
  const adminData = await (await call('admin', 'GET', undefined, staff)).json()
  assert.equal(adminData.inquiries[0].body, data.body)
  assert.equal((await call('admin', 'POST', { action: 'delete_inquiry', id: data.id }, staff)).status, 404)
  for (const action of ['complete_inquiry', 'reopen_inquiry', 'complete_inquiry', 'delete_inquiry']) {
    assert.equal((await call('admin', 'POST', { action, id: data.id }, staff)).status, 200)
  }
  assert.equal((await DB.prepare('SELECT count(*) AS n FROM inquiries').first()).n, 0)
  mailFails = true
  const failed = inquiry('failed@example.invalid')
  assert.equal((await call('contact', 'POST', failed)).status, 201)
  assert.equal((await DB.prepare('SELECT notified_at FROM inquiries WHERE id = ?').bind(failed.id).first()).notified_at, null)
  await DB.prepare('UPDATE inquiries SET notification_claimed_at = ? WHERE id = ?').bind(Date.now() - 1_000_000, failed.id).run()
  mailFails = false
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
  assert.ok((await DB.prepare('SELECT notified_at FROM inquiries WHERE id = ?').bind(failed.id).first()).notified_at)
  assert.equal(sent.at(-1).key, 'inquiry/' + failed.id)
  const concurrent = await Promise.all([call('contact', 'POST', inquiry('race@example.invalid')), call('contact', 'POST', inquiry('race@example.invalid'))])
  assert.deepEqual(concurrent.map(r => r.status).sort(), [201, 429])
  const beforeLimit = sent.length
  for (let i = 0; i < 10; i++) assert.equal((await call('contact', 'POST', inquiry(`limit${i}@example.invalid`), undefined, '192.0.2.9')).status, 201)
  assert.equal((await call('contact', 'POST', inquiry('over@example.invalid'), undefined, '192.0.2.9')).status, 429)
  assert.equal(sent.length, beforeLimit + 10)
  // Moving only the reservation clock past the cooldown keeps the hourly count intact.
  for (let i = 0; i < 5; i++) {
    await DB.prepare("UPDATE inquiry_sends SET created_at = created_at - 61000 WHERE email_hash = ?")
      .bind(createHmac('sha256', secret).update(JSON.stringify(['inquiry-email', 'hourly@example.invalid'])).digest('hex')).run()
    assert.equal((await call('contact', 'POST', inquiry('hourly@example.invalid'), undefined, '192.0.2.30')).status, 201)
  }
  await DB.prepare('UPDATE inquiry_sends SET created_at = created_at - 61000').run()
  assert.equal((await call('contact', 'POST', inquiry('hourly@example.invalid'), undefined, '192.0.2.30')).status, 429)
  mailFails = true
  await DB.prepare('UPDATE inquiries SET notified_at = NULL, notification_attempts = 4, notification_claimed_at = ? WHERE id = ?')
    .bind(Date.now() - 1_000_000, failed.id).run()
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
  assert.equal((await DB.prepare('SELECT notification_attempts FROM inquiries WHERE id = ?').bind(failed.id).first()).notification_attempts, 5)
  const afterLastAttempt = sent.length
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
  assert.equal(sent.length, afterLastAttempt)
  mailFails = false
  await DB.batch(Array.from({ length: 100 }, (_, i) => DB.prepare(
    'INSERT INTO inquiry_sends VALUES (?, ?, ?, ?)',
  ).bind('global-' + i, 'global-email-' + i, 'global-ip-' + i, Date.now())))
  assert.equal((await call('contact', 'POST', inquiry('global-limit@example.invalid'), undefined, '192.0.2.99')).status, 429)
  assert.equal(sent.length, afterLastAttempt)
  await DB.prepare('UPDATE inquiry_sends SET created_at = ?').bind(Date.now() - 3_700_000).run()
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
  assert.equal((await DB.prepare('SELECT count(*) AS n FROM inquiry_sends').first()).n, 0)
  function rightsRequest() {
    const token = 'rights-' + crypto.randomUUID()
    tokens.add(token)
    return { postLink: origin + '/#post/' + crypto.randomUUID(), email: 'claimant@example.invalid',
      details: 'This article contains private information.', token }
  }
  const rights = rightsRequest()
  const noticesBeforeRights = sent.length
  assert.equal((await call('rights', 'POST', { ...rights, token: 'invalid-rights' })).status, 403)
  assert.equal(sent.length, noticesBeforeRights)
  assert.equal((await call('rights', 'POST', rights)).status, 201)
  assert.deepEqual(sent.at(-1).message.to, ['staff@example.invalid', 'second@example.invalid'])
  assert.match(sent.at(-1).message.subject, /権利侵害の申出/)
  assert.ok(!sent.at(-1).message.text.includes(rights.email))
  let claim = await DB.prepare('SELECT * FROM rights_claims WHERE post_link = ?').bind(rights.postLink).first()
  assert.ok(claim.notified_at)
  assert.equal(sent.at(-1).key, 'rights_claim/' + claim.id)
  mailFails = true
  const failedRights = rightsRequest()
  assert.equal((await call('rights', 'POST', failedRights)).status, 201)
  claim = await DB.prepare('SELECT * FROM rights_claims WHERE post_link = ?').bind(failedRights.postLink).first()
  assert.equal(claim.notified_at, null)
  assert.equal(claim.details, failedRights.details)
  await DB.prepare('UPDATE rights_claims SET notification_claimed_at = ? WHERE id = ?').bind(Date.now() - 1_000_000, claim.id).run()
  mailFails = false
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
  assert.ok((await DB.prepare('SELECT notified_at FROM rights_claims WHERE id = ?').bind(claim.id).first()).notified_at)
  const lastNoticeCount = sent.length
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
  assert.equal(sent.length, lastNoticeCount)
  const claims = (await (await call('admin', 'GET', undefined, staff)).json()).claims
  assert.ok(claims.every(item => item.notified_at !== null))
  // An unsent claim can be completed without losing its contents or retrying its notification.
  mailFails = true
  const pendingRights = rightsRequest()
  assert.equal((await call('rights', 'POST', pendingRights)).status, 201)
  const pendingClaim = await DB.prepare('SELECT * FROM rights_claims WHERE post_link = ?').bind(pendingRights.postLink).first()
  assert.equal(pendingClaim.completed_at, null)
  assert.equal(pendingClaim.notified_at, null)
  assert.equal((await call('admin', 'POST', { action: 'close_claim', id: pendingClaim.id }, member)).status, 403)
  assert.equal((await call('admin', 'POST', { action: 'close_claim', id: pendingClaim.id }, staff)).status, 200)
  assert.equal((await call('admin', 'POST', { action: 'close_claim', id: pendingClaim.id }, staff)).status, 404)
  const completedClaim = await DB.prepare('SELECT * FROM rights_claims WHERE id = ?').bind(pendingClaim.id).first()
  assert.ok(completedClaim.completed_at)
  assert.deepEqual({ ...completedClaim, completed_at: null }, pendingClaim)
  await DB.prepare('UPDATE rights_claims SET notification_claimed_at = ? WHERE id = ?')
    .bind(Date.now() - 1_000_000, pendingClaim.id).run()
  mailFails = false
  const noticeCountAfterCompletion = sent.length
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
  assert.equal(sent.length, noticeCountAfterCompletion)
  assert.equal(await DB.prepare('SELECT notified_at FROM rights_claims WHERE id = ?').bind(pendingClaim.id).first('notified_at'), null)

  const reportPostId = crypto.randomUUID()
  await DB.prepare(`
    INSERT INTO posts (id, kind, status, title, body, category, tags, source, fingerprint, created_at, updated_at)
    VALUES (?, 'official', 'public', '通報通知テスト', '通報通知テスト本文', '科学', '[]', 'https://example.invalid', ?, ?, ?)
  `).bind(reportPostId, reportPostId, Date.now(), Date.now()).run()
  const reportToken = 'report-' + crypto.randomUUID()
  tokens.add(reportToken)
  mailFails = true
  const noticesBeforeReport = sent.length
  assert.equal((await call(`posts/${reportPostId}/report`, 'POST', {
    reason: 'copyright', token: reportToken,
  }, member, '192.0.2.77')).status, 201)
  assert.equal(sent.length, noticesBeforeReport + 1)
  assert.match(sent.at(-1).message.subject, /通報/)
  assert.ok(!sent.at(-1).message.text.includes('member@example.invalid'))
  let report = await DB.prepare('SELECT * FROM reports WHERE post_id = ?').bind(reportPostId).first()
  const reportId = report.id
  assert.equal(report.notification_attempts, 1)
  assert.equal(report.notified_at, null)
  assert.equal(sent.at(-1).key, 'report/' + reportId)
  await DB.prepare('UPDATE reports SET notification_claimed_at = ? WHERE id = ?')
    .bind(Date.now() - 1_000_000, reportId).run()
  mailFails = false
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
  report = await DB.prepare('SELECT notified_at, notification_attempts FROM reports WHERE id = ?')
    .bind(reportId).first()
  assert.ok(report.notified_at)
  assert.equal(report.notification_attempts, 2)
  assert.equal(sent.at(-1).key, 'report/' + reportId)
  const noticesAfterReport = sent.length
  await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
  assert.equal(sent.length, noticesAfterReport)
})
