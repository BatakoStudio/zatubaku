import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { createTestHarness } from 'wrangler'

const origin = 'http://localhost:5173'
const turnstileURL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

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

test('the built Worker enforces access, moderation visibility, and contact form verification', async t => {
  const secret = randomBytes(32).toString('hex')
  const output = resolve('dist/zatubaku')
  const config = JSON.parse(await readFile(join(output, 'wrangler.json'), 'utf8'))
  const root = await mkdtemp(join(tmpdir(), 'zatubaku-worker-test-'))
  const server = createTestHarness({ root, workers: [{
    config: {
      name: 'zatubaku-integration',
      main: resolve(output, config.main),
      compatibility_date: config.compatibility_date,
      compatibility_flags: config.compatibility_flags,
      assets: { ...config.assets, directory: resolve(output, config.assets.directory) },
      // Exercise the build with fresh D1 storage and no Workers AI binding.
      d1_databases: config.d1_databases.map(database => ({
        ...database, database_id: crypto.randomUUID(), migrations_dir: resolve(output, database.migrations_dir),
      })),
      vars: {
        APP_ORIGIN: origin, ADMIN_USER_IDS: 'staff-fixture', TURNSTILE_SITE_KEY: 'site-key-fixture',
        BETTER_AUTH_SECRET: secret, TURNSTILE_SECRET: 'turnstile-secret-fixture',
        GOOGLE_CLIENT_ID: 'oauth-fixture.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'oauth-secret-fixture',
      },
    },
  }] })
  t.after(async () => {
    try { await server.close() } finally { await rm(root, { recursive: true, force: true }) }
  })

  const originalFetch = globalThis.fetch
  const tokens = new Map([['report-fixture', 'report'], ['rights-fixture', 'rights']])
  const verified = []
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url !== turnstileURL) return originalFetch(input, options)
    const request = new Request(input, options)
    assert.equal(request.method, 'POST')
    const body = new URLSearchParams(await request.text())
    assert.equal(body.get('secret'), 'turnstile-secret-fixture')
    const token = body.get('response')
    const action = tokens.get(token)
    tokens.delete(token)
    if (!action) return Response.json({ success: false })
    verified.push(action)
    return Response.json({ success: true, hostname: 'localhost', action })
  })

  await server.listen()
  const worker = server.getWorker()
  const page = await server.fetch(origin + '/')
  assert.equal(page.status, 200)
  assert.match(page.headers.get('Content-Security-Policy') ?? '', /frame-ancestors 'none'/)
  assert.match(await page.text(), /雑学を、バクバク。/)
  await worker.applyD1Migrations('DB')
  const { DB } = await worker.getEnv()
  const writer = await createLocalUser(DB, secret, 'writer-fixture')
  const reader = await createLocalUser(DB, secret, 'reader-fixture')
  const staff = await createLocalUser(DB, secret, 'staff-fixture')

  async function call(path, { method = 'GET', body, cookie, requestOrigin = origin } = {}) {
    const headers = new Headers()
    if (method !== 'GET') headers.set('Origin', requestOrigin)
    if (cookie) headers.set('Cookie', cookie)
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    return worker.fetch(origin + '/api/' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  async function items(path, options) {
    const response = await call(path, options)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    return (await response.json()).items
  }

  const draft = {
    title: '結合テストの雑学', body: '公開状態を通しで確認するための雑学です。', category: '科学',
    source: 'https://example.invalid/source', tags: [], status: 'draft',
  }
  assert.equal((await call('mine', { method: 'POST', body: draft })).status, 401)
  assert.equal((await call('mine', {
    method: 'POST', cookie: writer, body: draft, requestOrigin: 'https://example.invalid',
  })).status, 403)
  assert.equal((await call('admin', { cookie: reader })).status, 403)
  const signIn = await call('auth/sign-in/social', { method: 'POST', body: {
    provider: 'google', callbackURL: origin + '/#account', disableRedirect: true,
  } })
  assert.equal(signIn.status, 200)
  const redirect = new URL((await signIn.json()).url)
  assert.equal(redirect.origin, 'https://accounts.google.com')
  assert.equal(redirect.searchParams.get('redirect_uri'), origin + '/api/auth/callback/google')

  const profile = await call('me', { method: 'PATCH', cookie: reader, body: { name: '確認用プロフィール', avatar: 'lilac' } })
  assert.equal(profile.status, 200)
  const { user } = await (await call('me', { cookie: reader })).json()
  assert.equal(user.name, '確認用プロフィール')
  assert.equal(user.avatar, 'lilac')

  const created = await call('mine', { method: 'POST', cookie: writer, body: draft })
  assert.equal(created.status, 201)
  const { id } = await created.json()
  assert.equal((await call(`posts/${id}`)).status, 404)
  assert.equal((await call(`mine/${id}`, { method: 'PUT', cookie: reader, body: { ...draft, status: 'public' } })).status, 409)
  assert.equal((await call(`mine/${id}`, { method: 'PUT', cookie: writer, body: { ...draft, status: 'public' } })).status, 200)
  assert.equal((await call(`posts/${id}`)).status, 200)
  assert.equal((await items('feed')).some(post => post.id === id), true)
  assert.equal((await call(`history/${id}`, { method: 'PUT', cookie: reader })).status, 200)
  assert.equal((await items('feed', { cookie: reader })).some(post => post.id === id), false)
  assert.equal((await items('history', { cookie: reader })).some(post => post.id === id), true)

  const reported = await call(`posts/${id}/report`, {
    method: 'POST', cookie: reader, body: { reason: 'copyright', token: 'report-fixture' },
  })
  assert.equal(reported.status, 201)
  assert.equal((await call(`posts/${id}`)).status, 404)
  assert.equal((await items('feed')).some(post => post.id === id), false)
  assert.deepEqual(await items('guest-history', { method: 'POST', body: { ids: [id] } }), [])
  assert.deepEqual(await items('history', { cookie: reader }), [])

  assert.equal((await call('admin', { method: 'POST', cookie: staff, body: { action: 'publish', id } })).status, 200)
  assert.equal((await call(`posts/${id}`)).status, 200)
  assert.equal((await items('history', { cookie: reader })).some(post => post.id === id), true)

  const claim = { postLink: origin + '/#post/' + id, email: 'sender@example.invalid', details: '権利侵害の申出を検証するための本文です。' }
  assert.equal((await call('rights', { method: 'POST', body: { ...claim, token: 'report-fixture' } })).status, 403)
  assert.equal((await call('rights', { method: 'POST', body: { ...claim, token: 'rights-fixture' } })).status, 201)
  assert.deepEqual(verified, ['report', 'rights'])
  const admin = await call('admin', { cookie: staff })
  assert.equal(admin.status, 200)
  const { claims, reports } = await admin.json()
  assert.equal(claims.length, 1)
  assert.equal(reports.find(report => report.post_id === id)?.reason, 'copyright')
})
