import { aiFixture, processReview } from './editorial-fixture.mjs'
import assert from 'node:assert/strict'
import { createHash, createHmac, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { encodeCBOR } from '@levischuck/tiny-cbor'
import { createTestHarness } from 'wrangler'

const origin = 'http://localhost:5173'
const turnstileURL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

function cookies(response) {
  return response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ')
}

function testAuthenticator(aaguid = '00000000-0000-0000-0000-000000000000') {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = publicKey.export({ format: 'jwk' })
  const idBytes = randomBytes(32)
  const id = idBytes.toString('base64url')
  const rpHash = createHash('sha256').update('localhost').digest()
  const coseKey = encodeCBOR(new Map([
    [1, 2], [3, -7], [-1, 1],
    [-2, Buffer.from(jwk.x, 'base64url')], [-3, Buffer.from(jwk.y, 'base64url')],
  ]))
  function clientData(type, challenge, clientOrigin) {
    return Buffer.from(JSON.stringify({ type, challenge, origin: clientOrigin, crossOrigin: false }))
  }
  return {
    registration(challenge, clientOrigin = origin) {
      const data = clientData('webauthn.create', challenge, clientOrigin)
      const authData = Buffer.concat([
        rpHash, Buffer.from([0x45]), Buffer.alloc(4), Buffer.from(aaguid.replaceAll('-', ''), 'hex'),
        Buffer.from([0, idBytes.length]), idBytes, coseKey,
      ])
      const attestation = encodeCBOR(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))
      return {
        id, rawId: id, type: 'public-key', clientExtensionResults: {},
        response: { clientDataJSON: data.toString('base64url'),
          attestationObject: Buffer.from(attestation).toString('base64url'), transports: ['internal'] },
      }
    },
    authentication(challenge) {
      const data = clientData('webauthn.get', challenge, origin)
      const authData = Buffer.concat([rpHash, Buffer.from([0x05, 0, 0, 0, 1])])
      const signature = sign('sha256', Buffer.concat([authData, createHash('sha256').update(data).digest()]), privateKey)
      return {
        id, rawId: id, type: 'public-key', clientExtensionResults: {},
        response: { clientDataJSON: data.toString('base64url'), authenticatorData: authData.toString('base64url'),
          signature: signature.toString('base64url') },
      }
    },
  }
}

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
      workflows: config.workflows,
      // Exercise the build with fresh D1 storage and no Workers AI binding.
      d1_databases: config.d1_databases.map(database => ({
        ...database, database_id: crypto.randomUUID(), migrations_dir: resolve(output, database.migrations_dir),
      })),
      vars: {
        APP_ORIGINS: origin + ',https://ipad.fixture.example.invalid', ADMIN_USER_EMAILS: 'staff-fixture@example.invalid', TURNSTILE_SITE_KEY: 'site-key-fixture',
        DEV_REVIEW_LIMIT_OVERRIDE: '1',
        BETTER_AUTH_SECRET: secret, TURNSTILE_SECRET: 'turnstile-secret-fixture',
        REGISTRATION_MAIL_HOURLY_LIMIT: '40', RESEND_API_KEY: 'resend-fixture', MAIL_FROM: 'sender@example.invalid', MAIL_REPLY_TO: 'reply@example.invalid',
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
  const codes = new Map()
  const googleProfiles = new Map()
  const recoveryNotices = new Map()
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url === 'https://api.resend.com/emails') {
      const request = new Request(input, options)
      assert.equal(request.headers.get('authorization'), 'Bearer resend-fixture')
      const message = await request.json()
      assert.equal(message.from, 'sender@example.invalid')
      assert.equal(message.reply_to, 'reply@example.invalid')
      if (message.to === 'mail-error@example.invalid') return new Response(null, { status: 500 })
      if (message.subject.includes('復旧が完了')) {
        recoveryNotices.set(message.to, message)
        return new Response(null, { status: 500 })
      }
      codes.set(message.to, message.text.match(/\b[0-9]{6}\b/)[0])
      return Response.json({ id: 'mail-fixture' })
    }
    if (url === 'https://oauth2.googleapis.com/token') {
      const request = new Request(input, options)
      const profile = googleProfiles.get(new URLSearchParams(await request.text()).get('code'))
      if (!profile) return Response.json({ error: 'invalid_grant' }, { status: 400 })
      const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
      return Response.json({ access_token: 'google-token-fixture', token_type: 'Bearer',
        id_token: [encode({ alg: 'RS256' }), encode(profile), 'fixture-signature'].join('.') })
    }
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
  const { DB, ARTICLE_REVIEW } = await worker.getEnv()
  const seedAuthenticators = await readFile(new URL('../db/seeds/passkey_authenticators.sql', import.meta.url), 'utf8')
  await DB.prepare(seedAuthenticators).run()
  const writer = await createLocalUser(DB, secret, 'writer-fixture')
  const reader = await createLocalUser(DB, secret, 'reader-fixture')
  const staff = await createLocalUser(DB, secret, 'staff-fixture')

  async function call(path, { method = 'GET', body, cookie, ip, userAgent, cfRay, requestOrigin = origin, acceptLanguage } = {}) {
    const headers = new Headers()
    if (method !== 'GET') headers.set('Origin', requestOrigin)
    if (cookie) headers.set('Cookie', cookie)
    if (ip) headers.set('CF-Connecting-IP', ip)
    if (userAgent) headers.set('User-Agent', userAgent)
    if (cfRay) headers.set('CF-Ray', cfRay)
    if (acceptLanguage) headers.set('Accept-Language', acceptLanguage)
    if (body !== undefined) headers.set('Content-Type', 'application/json')
    return worker.fetch(origin + '/api/' + path, {
      method, headers, redirect: 'manual', body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  await t.test('production build ignores additional development origins', async () => {
    const alternate = 'https://ipad.fixture.example.invalid'
    const response = await worker.fetch(alternate + '/api/registration/send', {
      method: 'POST', headers: { Origin: alternate, 'Content-Type': 'application/json' }, body: '{}',
    })
    assert.equal(response.status, 403)
    assert.deepEqual(await response.json(), { error: '操作元を確認できませんでした。' })
  })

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
  const minuteLimitWriter = await createLocalUser(DB, secret, 'minute-limit-fixture')
  const minuteLimitPostId = crypto.randomUUID()
  const minuteLimitPost = await call('mine', {
    method: 'POST', cookie: minuteLimitWriter, ip: '198.51.100.230',
    body: { ...draft, status: 'public', requestId: minuteLimitPostId },
  })
  assert.equal(minuteLimitPost.status, 201)
  await DB.prepare("UPDATE ai_reviews SET state = 'failed' WHERE id = ?").bind(minuteLimitPostId).run()
  const tooSoonReview = { ...draft, status: 'public', requestId: crypto.randomUUID() }
  const minuteLimitResponse = await call(`mine/${minuteLimitPostId}`, {
    method: 'PUT', cookie: minuteLimitWriter, ip: '198.51.100.230', body: tooSoonReview,
  })
  assert.equal(minuteLimitResponse.status, 429)
  assert.deepEqual(await minuteLimitResponse.json(), {
    error: '審査の提出上限に達しました。時間をおいてお試しください。',
    code: 'REVIEW_SUBMISSION_LIMIT',
    canOverrideReviewLimit: true,
  })
  const minuteOverride = await call(`mine/${minuteLimitPostId}`, {
    method: 'PUT', cookie: minuteLimitWriter, ip: '198.51.100.230',
    body: { ...tooSoonReview, devReviewLimitOverride: true },
  })
  assert.equal(minuteOverride.status, 200)
  assert.equal(await DB.prepare('SELECT count(*) AS n FROM ai_review_limit_overrides').first('n'), 0)
  const minuteLimitAgain = await call(`mine/${minuteLimitPostId}`, {
    method: 'PUT', cookie: minuteLimitWriter, ip: '198.51.100.230',
    body: { ...tooSoonReview, requestId: crypto.randomUUID() },
  })
  assert.equal(minuteLimitAgain.status, 429)

  const dailyLimitWriter = await createLocalUser(DB, secret, 'daily-limit-fixture')
  const dailyLimitPostIds = Array.from({ length: 7 }, () => crypto.randomUUID())
  for (let index = 0; index < dailyLimitPostIds.length; index++) {
    const id = dailyLimitPostIds[index]
    const createdAt = Date.now() - (dailyLimitPostIds.length - index) * 86_400_001
    await DB.prepare(`
      INSERT INTO posts (id, author_id, kind, status, title, body, category, tags, source, fingerprint, created_at, updated_at)
      VALUES (?, 'daily-limit-fixture', 'member', 'draft', ?, ?, ?, '[]', ?, ?, ?, ?)
    `).bind(id, `上限テスト ${index}`, draft.body, draft.category, draft.source, `fingerprint-${id}`, createdAt, createdAt).run()
  }
  for (const id of dailyLimitPostIds.slice(0, 5)) {
    const response = await call(`mine/${id}`, {
      method: 'PUT', cookie: dailyLimitWriter, ip: '198.51.100.231',
      body: { ...draft, status: 'public', requestId: crypto.randomUUID() },
    })
    assert.equal(response.status, 200)
  }
  const dailyLimitRequestId = crypto.randomUUID()
  const dailyLimitSubmission = {
    ...draft, title: '上限後の投稿', status: 'public', requestId: dailyLimitRequestId,
  }
  const dailyLimitResponse = await call(`mine/${dailyLimitPostIds[5]}`, {
    method: 'PUT', cookie: dailyLimitWriter, ip: '198.51.100.231', body: dailyLimitSubmission,
  })
  assert.equal(dailyLimitResponse.status, 429)
  assert.equal((await dailyLimitResponse.json()).code, 'REVIEW_SUBMISSION_LIMIT')
  const dailyOverride = await call(`mine/${dailyLimitPostIds[5]}`, {
    method: 'PUT', cookie: dailyLimitWriter, ip: '198.51.100.231',
    body: { ...dailyLimitSubmission, devReviewLimitOverride: true },
  })
  assert.equal(dailyOverride.status, 200)
  assert.equal(await DB.prepare('SELECT count(*) AS n FROM ai_review_limit_overrides').first('n'), 0)
  const dailyLimitAgain = await call(`mine/${dailyLimitPostIds[6]}`, {
    method: 'PUT', cookie: dailyLimitWriter, ip: '198.51.100.231',
    body: { ...dailyLimitSubmission, title: 'さらに次の投稿', requestId: crypto.randomUUID() },
  })
  assert.equal(dailyLimitAgain.status, 429)

  const postsBeforeFilter = await DB.prepare('SELECT count(*) AS n FROM posts WHERE author_id = ?')
    .bind('writer-fixture').first('n')
  const reviewsBeforeFilter = await DB.prepare("SELECT count(*) AS n FROM ai_reviews WHERE kind = 'member'")
    .first('n')
  const blockedJapanese = await call('mine', {
    method: 'POST', cookie: writer,
    body: { ...draft, title: '不適切な投稿', body: '死ね', status: 'public' },
  })
  assert.equal(blockedJapanese.status, 400)
  assert.deepEqual(await blockedJapanese.json(), {
    error: '不適切な表現が含まれています。投稿内容を見直してください。',
    code: 'POST_TEXT_MODERATION',
    matches: [{ field: 'body', start: 0, end: 2 }],
  })
  const repeatedBody = '死ね'.repeat(9)
  const blockedRepeated = await call('mine', {
    method: 'POST', cookie: writer,
    body: { ...draft, body: repeatedBody, status: 'public' },
  })
  assert.equal(blockedRepeated.status, 400)
  assert.deepEqual((await blockedRepeated.json()).matches, Array.from({ length: 9 }, (_, index) => ({
    field: 'body', start: index * 2, end: index * 2 + 2,
  })))
  const romanizedBody = '山田shine死ねeeeeeeeeee'
  const blockedRomanized = await call('mine', {
    method: 'POST', cookie: writer,
    body: { ...draft, body: romanizedBody, status: 'public' },
  })
  assert.equal(blockedRomanized.status, 400)
  assert.deepEqual((await blockedRomanized.json()).matches[0], {
    field: 'body', start: 2, end: 7,
  })
  const blockedEnglish = await call('mine', {
    method: 'POST', cookie: writer,
    body: { ...draft, title: 'Inappropriate post', body: 'KYS', status: 'public' },
    acceptLanguage: 'en-US,en;q=0.9',
  })
  assert.equal(blockedEnglish.status, 400)
  assert.deepEqual(await blockedEnglish.json(), {
    error: 'The post contains inappropriate wording. Please revise the content.',
    code: 'POST_TEXT_MODERATION',
    matches: [{ field: 'body', start: 0, end: 3 }],
  })
  const blockedTitle = await call('mine', {
    method: 'POST', cookie: writer,
    body: { ...draft, title: 'shine', status: 'public' },
  })
  assert.deepEqual(await blockedTitle.json(), {
    error: '不適切な表現が含まれています。投稿内容を見直してください。',
    code: 'POST_TEXT_MODERATION',
    matches: [{ field: 'title', start: 0, end: 5 }],
  })
  const blockedTag = await call('mine', {
    method: 'POST', cookie: writer,
    body: { ...draft, tags: ['通常', 'KYS'], status: 'public' },
  })
  assert.deepEqual(await blockedTag.json(), {
    error: '不適切な表現が含まれています。投稿内容を見直してください。',
    code: 'POST_TEXT_MODERATION',
    matches: [{ field: 'tags', tagIndex: 1, start: 0, end: 3 }],
  })
  assert.equal(await DB.prepare('SELECT count(*) AS n FROM posts WHERE author_id = ?')
    .bind('writer-fixture').first('n'), postsBeforeFilter)
  assert.equal(await DB.prepare("SELECT count(*) AS n FROM ai_reviews WHERE kind = 'member'")
    .first('n'), reviewsBeforeFilter)
  const roundTripText = 'ＡＢＣ\u200Bは無害です。'
  const roundTripRequestId = crypto.randomUUID()
  const normalizedOnly = await call('mine', {
    method: 'POST', cookie: writer,
    body: { ...draft, title: '正規化検査', body: roundTripText, requestId: roundTripRequestId },
  })
  assert.equal(normalizedOnly.status, 201)
  const normalizedOnlyId = (await normalizedOnly.json()).id
  assert.equal(await DB.prepare('SELECT body FROM posts WHERE id = ?').bind(normalizedOnlyId).first('body'), roundTripText)
  const blockedIdempotentCreate = await call('mine', {
    method: 'POST', cookie: writer,
    body: { ...draft, title: '正規化検査', body: '死ね', requestId: roundTripRequestId },
  })
  assert.equal(blockedIdempotentCreate.status, 400)
  await call(`mine/${normalizedOnlyId}`, { method: 'DELETE', cookie: writer })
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

  const created = await call('mine', {
    method: 'POST', cookie: writer, body: draft,
    ip: '192.0.2.41', userAgent: 'post-create-agent', cfRay: 'post-create-ray-NRT',
  })
  assert.equal(created.status, 201)
  const { id } = await created.json()
  const blockedEdit = await call(`mine/${id}`, {
    method: 'PUT', cookie: writer,
    body: { ...draft, body: '56す', status: 'public', requestId: crypto.randomUUID() },
  })
  assert.equal(blockedEdit.status, 400)
  assert.deepEqual(await blockedEdit.json(), {
    error: '不適切な表現が含まれています。投稿内容を見直してください。',
    code: 'POST_TEXT_MODERATION',
    matches: [{ field: 'body', start: 0, end: 3 }],
  })
  assert.equal(await DB.prepare('SELECT body FROM posts WHERE id = ?').bind(id).first('body'), draft.body)
  const createdRecord = await DB.prepare(
    "SELECT user_id, email, ip_address, connection_port, occurred_at, user_agent, cf_ray, action, post_id FROM disclosure_records WHERE post_id = ? AND action = 'post_created'",
  ).bind(id).first()
  assert.deepEqual(createdRecord, {
    user_id: 'writer-fixture', email: 'writer-fixture@example.invalid', ip_address: '192.0.2.41',
    connection_port: null, occurred_at: createdRecord.occurred_at, user_agent: 'post-create-agent',
    cf_ray: 'post-create-ray-NRT', action: 'post_created', post_id: id,
  })
  assert.ok(Number.isInteger(createdRecord.occurred_at))
  const missingIp = await call('mine', {
    method: 'POST', cookie: writer, body: draft,
  })
  assert.equal(missingIp.status, 201)
  const missingIpRecord = await DB.prepare(
    "SELECT ip_address, connection_port FROM disclosure_records WHERE post_id = ?",
  ).bind((await missingIp.json()).id).first()
  assert.equal(missingIpRecord.connection_port, null)
  assert.ok(missingIpRecord.ip_address === null || typeof missingIpRecord.ip_address === 'string')
  assert.equal((await call(`posts/${id}`)).status, 404)
  assert.equal((await call(`mine/${id}`, { method: 'PUT', cookie: reader, body: { ...draft, status: 'public' } })).status, 409)
  assert.equal((await call(`mine/${id}`, {
    method: 'PUT', cookie: writer, body: { ...draft, status: 'public' },
    ip: '2001:db8::41', userAgent: 'post-edit-agent', cfRay: 'post-edit-ray-NRT',
  })).status, 200)
  const reviewRequestId = await DB.prepare(
    "SELECT id FROM ai_reviews WHERE post_id = ? AND state = 'queued'",
  ).bind(id).first('id')
  const idempotentBlockedEdit = await call(`mine/${id}`, {
    method: 'PUT', cookie: writer,
    body: { ...draft, body: '殺◯', status: 'public', requestId: reviewRequestId },
  })
  assert.equal(idempotentBlockedEdit.status, 400)
  assert.equal(await DB.prepare('SELECT body FROM posts WHERE id = ?').bind(id).first('body'), draft.body)
  const editedRecord = await DB.prepare(
    "SELECT ip_address, user_agent, cf_ray, action, post_id FROM disclosure_records WHERE post_id = ? AND action = 'post_edited'",
  ).bind(id).first()
  assert.deepEqual(editedRecord, {
    ip_address: '2001:db8::41', user_agent: 'post-edit-agent', cf_ray: 'post-edit-ray-NRT',
    action: 'post_edited', post_id: id,
  })
  assert.equal((await call(`posts/${id}`)).status, 404)
  assert.equal((await call('admin', { method: 'POST', cookie: staff, body: { action: 'publish', id } })).status, 409)
  const queued = await DB.prepare("SELECT id FROM ai_reviews WHERE post_id = ? AND state = 'queued'").bind(id).first()
  await processReview(aiFixture(DB).env, queued.id)
  assert.equal((await call(`posts/${id}`)).status, 200)
  assert.equal((await items('feed')).some(post => post.id === id), true)
  assert.equal((await call(`history/${id}`, { method: 'PUT', cookie: reader })).status, 200)
  assert.equal((await items('feed', { cookie: reader })).some(post => post.id === id), false)
  assert.equal((await items('history', { cookie: reader })).some(post => post.id === id), true)

  const draftChange = { ...draft, body: '審査を通過するまで公開されない編集内容です。', status: 'public', requestId: crypto.randomUUID() }
  await DB.prepare('UPDATE ai_reviews SET created_at = created_at - 61000').run()
  assert.equal((await call(`mine/${id}`, { method: 'PUT', cookie: writer, body: draftChange })).status, 200)
  assert.equal((await call(`mine/${id}`, { method: 'PUT', cookie: writer, body: draftChange })).status, 200)
  const correctedChange = { ...draftChange, body: '提出後に修正した内容です。', requestId: crypto.randomUUID() }
  assert.equal((await call(`mine/${id}`, { method: 'PUT', cookie: writer, body: correctedChange })).status, 200)
  assert.equal((await (await call(`posts/${id}`)).json()).body, draft.body)
  assert.equal(await DB.prepare("SELECT count(*) AS n FROM ai_reviews WHERE post_id = ?").bind(id).first('n'), 3)
  const ownPost = await (await call('mine?offset=0', { cookie: writer })).json()
  const pendingPost = ownPost.items.find(post => post.id === id)
  assert.ok(pendingPost.review)
  assert.equal(pendingPost.review.state, 'queued')
  assert.equal(pendingPost.review.payload.body, correctedChange.body)
  assert.equal(await DB.prepare("SELECT count(*) AS n FROM ai_reviews WHERE post_id = ? AND state = 'superseded'").bind(id).first('n'), 1)
  const queuedReview = await DB.prepare("SELECT id FROM ai_reviews WHERE post_id = ? AND state = 'queued'").bind(id).first('id')
  await DB.prepare("UPDATE ai_reviews SET state = 'running' WHERE id = ?").bind(queuedReview).run()
  assert.equal((await call(`mine/${id}`, {
    method: 'PUT', cookie: writer, body: {
      ...correctedChange, body: '審査中には更新できない内容です。',
      requestId: crypto.randomUUID(), devReviewLimitOverride: true,
    },
  })).status, 409)
  await DB.prepare("UPDATE ai_reviews SET state = 'queued' WHERE id = ?").bind(queuedReview).run()
  const generationId = crypto.randomUUID()
  await DB.prepare(`
    INSERT INTO ai_generations (id, day, slot, model, review_model, prompt_version, state, created_at)
    VALUES (?, ?, -999, 'model', 'model', 'fixture', 'queued', ?)
  `).bind(generationId, Math.floor(Date.now() / 86_400_000), Date.now()).run()
  async function groupedAdminIds(state) {
    const response = await call(`admin?kind=all&state=${state}`, { cookie: staff })
    assert.equal(response.status, 200)
    return (await response.json()).posts.map(post => post.id)
  }
  assert.ok((await groupedAdminIds('publication_all')).includes(id))
  assert.ok((await groupedAdminIds('review_all')).includes(id))
  assert.ok((await groupedAdminIds('generation_all')).includes(generationId))
  await DB.prepare('DELETE FROM ai_generations WHERE id = ?').bind(generationId).run()
  assert.equal((await call('admin/ai', { cookie: reader })).status, 403)
  assert.equal((await call('admin/ai/probe', { method: 'POST', cookie: reader,
    body: { model: '@cf/ibm-granite/granite-4.0-h-micro', purpose: 'review' } })).status, 403)
  const unavailableProbe = await call('admin/ai/probe', { method: 'POST', cookie: staff,
    body: { model: '@cf/ibm-granite/granite-4.0-h-micro', purpose: 'review' } })
  assert.deepEqual(await unavailableProbe.json(), { result: 'binding_unavailable' })
  assert.equal((await call('admin/ai/probe', { method: 'POST', cookie: staff,
    body: { model: 'unknown-model', purpose: 'review' } })).status, 400)
  const forbiddenSettings = { action: 'save', config: {
    daily_count: 6, generation_model: '@cf/qwen/qwen3-30b-a3b-fp8',
    review_model: '@cf/ibm-granite/granite-4.0-h-micro',
  } }
  assert.equal((await call('admin/ai', { method: 'POST', cookie: reader, body: forbiddenSettings })).status, 403)
  const settingsBefore = (await (await call('admin/ai', { cookie: staff })).json()).config
  assert.equal((await call('admin/ai', { method: 'POST', cookie: staff, body: {
    action: 'save', config: { ...settingsBefore, daily_count: 25 },
  } })).status, 400)
  assert.equal((await call('admin/ai', { method: 'POST', cookie: staff, body: {
    action: 'save', config: { ...settingsBefore, review_model: '@cf/qwen/qwen3-30b-a3b-fp8' },
  } })).status, 409)
  assert.deepEqual((await (await call('admin/ai', { cookie: staff })).json()).config, settingsBefore)
  const availableModels = (await (await call('admin/ai', { cookie: staff })).json()).models
  const settingsAfter = {
    daily_count: 6,
    generation_model: availableModels.generation[0],
    review_model: availableModels.review[0],
  }
  assert.equal((await call('admin/ai', { method: 'POST', cookie: staff, body: {
    action: 'save', config: settingsAfter,
  } })).status, 200)
  assert.deepEqual((await (await call('admin/ai', { cookie: staff })).json()).config, settingsAfter)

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

  const oldAiDraft = crypto.randomUUID()
  await DB.prepare(`
    INSERT INTO posts(id, kind, status, title, body, category, tags, source, fingerprint, created_at, updated_at)
    VALUES (?, 'ai', 'draft', '旧AI下書き', '審査に提出する本文。', '科学', '[]', '', ?, 0, 0)
  `).bind(oldAiDraft, oldAiDraft).run()
  assert.equal((await call('admin', { method: 'POST', cookie: staff, body: { action: 'publish', id: oldAiDraft } })).status, 200)
  assert.equal((await call(`posts/${oldAiDraft}`)).status, 404)
  const aiOnly = await (await call('admin?kind=ai', { cookie: staff })).json()
  assert.deepEqual(aiOnly.posts.map(post => post.id), [oldAiDraft])
  const humanOnly = await (await call('admin?kind=member', { cookie: staff })).json()
  assert.ok(humanOnly.posts.every(post => post.kind === 'member'))
  const managedPost = humanOnly.posts.find(post => post.id === id)
  assert.equal(managedPost.category, draft.category)
  assert.equal(managedPost.tags, JSON.stringify(draft.tags))

  const claim = { postLink: origin + '/#post/' + id, email: 'sender@example.invalid', details: '権利侵害の申出を検証するための本文です。' }
  assert.equal((await call('rights', { method: 'POST', body: { ...claim, token: 'report-fixture' } })).status, 403)
  assert.equal((await call('rights', { method: 'POST', body: { ...claim, token: 'rights-fixture' } })).status, 201)
  assert.deepEqual(verified, ['report', 'rights'])
  const admin = await call('admin', { cookie: staff })
  assert.equal(admin.status, 200)
  const { claims, reports } = await admin.json()
  assert.equal(claims.length, 1)
  const reportedPost = reports.find(report => report.post_id === id)
  assert.equal(reportedPost.reason, 'copyright')
  assert.equal(reportedPost.resolution, 'rejected')
  assert.ok(reportedPost.resolved_at)
  assert.equal(reportedPost.post_title, draft.title)
  assert.equal(reportedPost.post_body, draft.body)
  assert.equal(reportedPost.post_category, draft.category)
  assert.equal(reportedPost.post_tags, JSON.stringify(draft.tags))
  assert.equal(reportedPost.post_source, draft.source)
  assert.equal(reportedPost.author_id, 'writer-fixture')
  assert.equal(reportedPost.post_status, 'public')
  assert.equal(reportedPost.post_hide_at, null)
  const scheduledAt = Date.now() + 86_400_000
  await DB.prepare('UPDATE posts SET hide_at = ? WHERE id = ?').bind(scheduledAt, id).run()
  const scheduledContent = await (await call('admin?kind=member&state=report_scheduled', { cookie: staff })).json()
  assert.equal(scheduledContent.posts.find(post => post.id === id).status, 'public')
  const scheduledReports = await (await call('admin?reportState=report_scheduled', { cookie: staff })).json()
  assert.equal(scheduledReports.reports.find(report => report.post_id === id).post_status, 'public')
  const reviewedReports = await (await call('admin?reportHandling=reviewed', { cookie: staff })).json()
  assert.equal(reviewedReports.reports.find(report => report.post_id === id).active, 0)
  const expiredAt = Date.now() - 60_000
  await DB.prepare('UPDATE posts SET hide_at = ? WHERE id = ?').bind(expiredAt, id).run()
  const expiredAdmin = await call('admin', { cookie: staff })
  const expiredReport = (await expiredAdmin.json()).reports.find(report => report.post_id === id)
  assert.equal(expiredReport.post_status, 'report_hidden')
  assert.equal(expiredReport.post_hide_at, expiredAt)
  assert.equal((await call(`posts/${id}`)).status, 404)
  await worker.scheduled({ cron: '* * * * *', scheduledTime: new Date() })
  assert.deepEqual(await DB.prepare('SELECT status, hidden_reason FROM posts WHERE id = ?').bind(id).first(),
    { status: 'hidden', hidden_reason: 'report_timeout' })
  const reportHiddenContent = await (await call('admin?kind=member&state=report_hidden', { cookie: staff })).json()
  assert.equal(reportHiddenContent.posts.find(post => post.id === id).status, 'report_hidden')
  const reportHiddenReports = await (await call('admin?reportState=report_hidden', { cookie: staff })).json()
  const hiddenReport = reportHiddenReports.reports.find(report => report.post_id === id)
  assert.equal(hiddenReport.post_status, 'report_hidden')
  assert.equal(hiddenReport.active, 0)
  await worker.scheduled({ cron: '* * * * *', scheduledTime: new Date() })
  assert.equal(await DB.prepare("SELECT COUNT(*) AS count FROM audit WHERE action = 'report_auto_hide' AND target = ?")
    .bind(id).first('count'), 1)
  await DB.prepare('UPDATE reports SET active = 1, resolution = NULL, resolved_at = NULL WHERE id = ?').bind(reportedPost.id).run()
  const awaitingReview = await (await call('admin?reportHandling=needs_review', { cookie: staff })).json()
  assert.equal(awaitingReview.reports.find(report => report.id === reportedPost.id).active, 1)
  assert.equal((await call('admin', {
    method: 'POST', cookie: staff, body: { action: 'dismiss', id: reportedPost.id },
  })).status, 200)
  const rejectedReport = await DB.prepare('SELECT active, resolution FROM reports WHERE id = ?').bind(reportedPost.id).first()
  assert.deepEqual(rejectedReport, { active: 0, resolution: 'rejected' })
  const rejectedFilter = await (await call('admin?reportHandling=rejected', { cookie: staff })).json()
  assert.equal(rejectedFilter.reports.find(report => report.id === reportedPost.id).resolution, 'rejected')
  assert.deepEqual(await DB.prepare('SELECT status, hidden_reason, hide_at FROM posts WHERE id = ?').bind(id).first(),
    { status: 'public', hidden_reason: null, hide_at: null })
  await DB.prepare('UPDATE reports SET active = 1, resolution = NULL, resolved_at = NULL WHERE id = ?').bind(reportedPost.id).run()
  await DB.prepare("UPDATE posts SET status = 'public', hidden_reason = NULL, hide_at = ?, moderation_reason = '著作権侵害の通報' WHERE id = ?")
    .bind(expiredAt, id).run()
  assert.equal((await call('admin', {
    method: 'POST', cookie: staff, body: { action: 'hide_report', id: reportedPost.id },
  })).status, 200)
  const acceptedReport = await DB.prepare('SELECT active, resolution FROM reports WHERE id = ?').bind(reportedPost.id).first()
  assert.deepEqual(acceptedReport, { active: 0, resolution: 'accepted' })
  const acceptedFilter = await (await call('admin?reportHandling=accepted', { cookie: staff })).json()
  assert.equal(acceptedFilter.reports.find(report => report.id === reportedPost.id).resolution, 'accepted')
  assert.deepEqual(await DB.prepare('SELECT status, hidden_reason FROM posts WHERE id = ?').bind(id).first(),
    { status: 'hidden', hidden_reason: 'admin' })
  const manuallyResolvedReport = await (await call('admin?reportState=hidden', { cookie: staff })).json()
  assert.equal(manuallyResolvedReport.reports.find(report => report.post_id === id).post_status, 'hidden')
  assert.equal((await call('admin', {
    method: 'POST', cookie: staff, body: { action: 'reopen_report', id: reportedPost.id },
  })).status, 200)
  assert.deepEqual(await DB.prepare('SELECT active, resolution FROM reports WHERE id = ?').bind(reportedPost.id).first(),
    { active: 1, resolution: null })
  assert.equal((await call('admin', {
    method: 'POST', cookie: staff, body: { action: 'republish_report', id: reportedPost.id },
  })).status, 409)
  assert.equal((await call('admin', {
    method: 'POST', cookie: staff, body: { action: 'dismiss', id: reportedPost.id },
  })).status, 200)
  assert.equal((await call('admin', {
    method: 'POST', cookie: staff, body: { action: 'republish_report', id: reportedPost.id },
  })).status, 200)
  assert.deepEqual(await DB.prepare('SELECT status, hidden_reason, hide_at FROM posts WHERE id = ?').bind(id).first(),
    { status: 'public', hidden_reason: null, hide_at: null })
  assert.equal((await call('admin', {
    method: 'POST', cookie: staff, body: { action: 'hide', id },
  })).status, 200)
  assert.equal((await call(`posts/${id}`)).status, 404)
  assert.deepEqual(await DB.prepare('SELECT status, hidden_reason FROM posts WHERE id = ?').bind(id).first(),
    { status: 'hidden', hidden_reason: 'admin' })
  const manuallyHiddenContent = await (await call('admin?kind=member&state=hidden', { cookie: staff })).json()
  assert.equal(manuallyHiddenContent.posts.find(post => post.id === id).status, 'hidden')

  await t.test('Google creates and signs into verified users and rejects unverified addresses and email-only linkage', async () => {
    async function callback(profile) {
      const code = crypto.randomUUID()
      googleProfiles.set(code, profile)
      const start = await call('auth/sign-in/social', { method: 'POST', body: {
        provider: 'google', callbackURL: origin + '/#account', errorCallbackURL: origin + '/#account', disableRedirect: true,
      } })
      const state = new URL((await start.json()).url).searchParams.get('state')
      return call('auth/callback/google?' + new URLSearchParams({ code, state }), {
        cookie: cookies(start), ip: profile.sub === 'google-fixture' ? '192.0.2.51' : '192.0.2.52',
        userAgent: 'google-auth-agent', cfRay: 'google-auth-ray-NRT',
      })
    }
    const googleUser = { sub: 'google-fixture', email: 'GOOGLE@example.invalid', email_verified: true }
    const created = await callback(googleUser)
    assert.equal(created.status, 302)
    const profile = await (await call('auth/get-session', { cookie: cookies(created) })).json()
    assert.equal(profile.user.email, 'google@example.invalid')
    const registration = await DB.prepare(
      "SELECT email, ip_address, user_agent, cf_ray, action FROM disclosure_records WHERE user_id = ? AND action = 'account_registered'",
    ).bind(profile.user.id).first()
    assert.deepEqual(registration, {
      email: 'google@example.invalid', ip_address: '192.0.2.51', user_agent: 'google-auth-agent',
      cf_ray: 'google-auth-ray-NRT', action: 'account_registered',
    })
    const returned = await callback(googleUser)
    assert.equal((await (await call('auth/get-session', { cookie: cookies(returned) })).json()).user.id, profile.user.id)
    assert.equal(await DB.prepare(
      "SELECT COUNT(*) AS n FROM disclosure_records WHERE user_id = ? AND action = 'login_succeeded' AND ip_address = '192.0.2.51'",
    ).bind(profile.user.id).first('n'), 1)
    const unverified = await callback({ ...googleUser, sub: 'unverified', email_verified: false })
    assert.match(unverified.headers.get('location') ?? '', /error=/)
    assert.doesNotMatch(cookies(unverified), /session_token=/)
    const duplicate = await callback({ ...googleUser, sub: 'different-subject', email: 'reader-fixture@example.invalid' })
    assert.match(duplicate.headers.get('location') ?? '', /error=/)
    assert.doesNotMatch(cookies(duplicate), /session_token=/)
    assert.equal(await DB.prepare("SELECT COUNT(*) AS n FROM account WHERE provider_id = 'google'").first('n'), 1)
  })

  function send(email, ip, token) {
    if (token === undefined) {
      token = crypto.randomUUID()
      tokens.set(token, 'registration_send')
    }
    return call('registration/send', { method: 'POST', body: { email, token }, ip })
  }
  const confirm = (email, code = codes.get(email)) => call('registration/verify', { method: 'POST', body: { email, code } })
  const options = cookie => call('auth/passkey/generate-register-options', { cookie })
  const verifyPasskey = (cookie, response, createSession = true, requestDetails = {}) => call('auth/passkey/verify-registration', {
    cookie, method: 'POST', body: { response, createSession }, ...requestDetails,
  })

  await t.test('email verification avoids enumeration, limits guesses and resends, and handles delivery failure', async () => {
    assert.equal((await send('invalid')).status, 400)
    assert.equal((await send('mail-error@example.invalid')).status, 502)
    const email = 'candidate@example.invalid'
    const existing = 'reader-fixture@example.invalid'
    const [freshResponse, existingResponse] = await Promise.all([send(email), send(existing)])
    assert.equal(freshResponse.status, 200)
    assert.equal(existingResponse.status, 200)
    assert.deepEqual(await freshResponse.json(), await existingResponse.json())
    const code = codes.get(email)
    assert.match(code, /^[0-9]{6}$/)
    const persisted = await DB.prepare('SELECT code_hash FROM registration_codes WHERE email = ?').bind(email).first('code_hash')
    assert.match(persisted, /^[0-9a-f]{64}$/)
    assert.notEqual(persisted, code)
    assert.equal((await send(email.toUpperCase())).status, 429)
    const wrong = code === '000000' ? '000001' : '000000'
    for (let attempt = 0; attempt < 4; attempt++) assert.equal((await confirm(email, wrong)).status, 400)
    await DB.prepare('UPDATE registration_codes SET sent_at = ? WHERE email = ?').bind(Date.now() - 61_000, email).run()
    assert.equal((await send(email)).status, 200)
    assert.notEqual(codes.get(email), code)
    assert.equal((await confirm(email, code)).status, 400)
    assert.equal((await confirm(email)).status, 400)
    const zeroCode = '012345'
    const zeroHash = createHmac('sha256', secret).update(JSON.stringify(['registration-code', existing, zeroCode])).digest('hex')
    await DB.prepare('UPDATE registration_codes SET code_hash = ? WHERE email = ?').bind(zeroHash, existing).run()
    const confirmed = await confirm(existing, zeroCode)
    assert.deepEqual(await confirmed.json(), { status: 'existing' })
    assert.doesNotMatch(cookies(confirmed), /session_token=/)
    assert.equal((await confirm(existing, zeroCode)).status, 400)
  })

  await t.test('initial sends and resends require a valid single-use Turnstile token', async () => {
    const email = 'turnstile-registration@example.invalid'
    assert.equal((await send(email, undefined, '')).status, 400)
    tokens.set('wrong-action', 'report')
    assert.equal((await send(email, undefined, 'wrong-action')).status, 403)
    assert.equal(codes.has(email), false)
    tokens.set('initial-send', 'registration_send')
    assert.equal((await send(email, undefined, 'initial-send')).status, 200)
    const code = codes.get(email)
    await DB.prepare('UPDATE registration_codes SET sent_at = ? WHERE email = ?')
      .bind(Date.now() - 61_000, email).run()
    assert.equal((await send(email, undefined, 'initial-send')).status, 403)
    assert.equal(codes.get(email), code)
    assert.equal((await send(email)).status, 200)
    assert.notEqual(codes.get(email), code)
  })

  await t.test('rolling email, IP, and service quotas reject excess requests before Resend', async () => {
    const now = Date.now()
    const email = 'email-limit@example.invalid'
    const ip = '192.0.2.12'
    const hash = (scope, value) => createHmac('sha256', secret).update(JSON.stringify([scope, value])).digest('hex')
    const rows = Array.from({ length: 9 }, (_, i) =>
      DB.prepare('INSERT INTO registration_mail_sends VALUES (?, ?, ?, ?)')
        .bind('quota-fixture-' + i, i < 5 ? hash('registration-email', email) : 'other',
          hash('registration-ip', ip), now - 61_000))
    await DB.batch(rows)
    assert.equal((await send(email, '192.0.2.11')).status, 429)
    assert.equal(codes.has(email), false)
    const ipTargets = ['ip-limit-a@example.invalid', 'ip-limit-b@example.invalid']
    const ipResponses = await Promise.all(ipTargets.map(address => send(address, ip)))
    assert.deepEqual(ipResponses.map(response => response.status).sort(), [200, 429])
    assert.equal(ipTargets.filter(address => codes.has(address)).length, 1)

    const same = 'concurrent-email@example.invalid'
    const sameResponses = await Promise.all([send(same, '192.0.2.14'), send(same, '192.0.2.15')])
    assert.deepEqual(sameResponses.map(response => response.status).sort(), [200, 429])

    const count = await DB.prepare('SELECT COUNT(*) AS n FROM registration_mail_sends').first('n')
    await DB.batch(Array.from({ length: 39 - count }, (_, i) =>
      DB.prepare('INSERT INTO registration_mail_sends VALUES (?, ?, ?, ?)')
        .bind('service-quota-' + i, 'other', 'other', now)))
    const targets = ['global-limit-a@example.invalid', 'global-limit-b@example.invalid']
    const results = await Promise.all(targets.map((address, i) => send(address, '192.0.2.' + (20 + i))))
    assert.deepEqual(results.map(response => response.status).sort(), [200, 429])
    assert.equal(targets.filter(address => codes.has(address)).length, 1)
    await DB.prepare('DELETE FROM registration_mail_sends WHERE id LIKE ?').bind('service-quota-%').run()

    await DB.prepare('UPDATE registration_mail_sends SET sent_at = ? WHERE id LIKE ?')
      .bind(now - 3_601_000, 'quota-fixture-%').run()
    assert.equal((await send(email, ip)).status, 200)
    await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
    assert.equal(await DB.prepare("SELECT COUNT(*) AS n FROM registration_mail_sends WHERE id LIKE 'quota-fixture-%'").first('n'), 0)
  })

  await t.test('passkey enrollment requires a live email grant and logs in only after successful WebAuthn verification', async () => {
    assert.equal((await options()).status, 401)
    const email = 'passkey-fixture@example.invalid'
    assert.equal((await send(email)).status, 200)
    const confirmations = await Promise.all([confirm(email), confirm(email)])
    assert.deepEqual(confirmations.map(response => response.status).sort(), [200, 400])
    const confirmed = confirmations.find(response => response.ok)
    assert.deepEqual(await confirmed.json(), { status: 'verified' })
    const grant = cookies(confirmed)
    assert.match(confirmed.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/)
    assert.equal(await DB.prepare('SELECT id FROM user WHERE email = ?').bind(email).first(), null)
    assert.equal(await (await call('auth/get-session', { cookie: grant })).json(), null)
    assert.equal((await confirm(email)).status, 400)

    const authenticator = testAuthenticator()
    const challenge = await options(grant)
    assert.equal(challenge.status, 200)
    const registrationOptions = await challenge.json()
    assert.equal(registrationOptions.user.name, email)
    const challengeValue = registrationOptions.challenge
    const requestCookies = [grant, cookies(challenge)].join('; ')
    const invalid = await verifyPasskey(requestCookies, authenticator.registration(challengeValue, 'https://invalid.example'))
    assert.ok(invalid.status >= 400)
    assert.equal(await DB.prepare('SELECT id FROM user WHERE email = ?').bind(email).first(), null)
    assert.ok((await verifyPasskey(requestCookies, authenticator.registration(challengeValue))).status >= 400)

    const withoutGrant = await options(grant)
    const withoutGrantValue = (await withoutGrant.json()).challenge
    assert.ok((await verifyPasskey(cookies(withoutGrant), authenticator.registration(withoutGrantValue))).status >= 400)

    const withoutSession = await options(grant)
    const withoutSessionValue = (await withoutSession.json()).challenge
    assert.ok((await verifyPasskey([grant, cookies(withoutSession)].join('; '),
      authenticator.registration(withoutSessionValue), false)).status >= 400)
    assert.equal(await DB.prepare('SELECT id FROM user WHERE email = ?').bind(email).first(), null)

    const valid = await options(grant)
    const registration = await verifyPasskey([grant, cookies(valid)].join('; '),
      authenticator.registration((await valid.json()).challenge), true,
      { ip: '192.0.2.61', userAgent: 'registration-agent', cfRay: 'registration-ray-NRT' })
    assert.equal(registration.status, 200)
    const registrationBody = await registration.text()
    assert.doesNotMatch(registrationBody, /192\.0\.2\.61|registration-agent|registration-ray-NRT/)
    const credential = JSON.parse(registrationBody)
    const listKeys = async cookie => (await call('auth/passkey/list-user-passkeys', { cookie })).json()
    assert.equal((await listKeys(cookies(registration)))[0].name, 'Passkey 1')
    const rename = await call('auth/passkey/update-passkey', {
      cookie: cookies(registration), method: 'POST', body: { id: credential.id, name: '仕事用の鍵' },
    })
    assert.equal(rename.status, 200)
    assert.equal((await listKeys(cookies(registration)))[0].name, '仕事用の鍵')
    const cannotRemoveLastKey = await call('auth/passkey/delete-passkey', {
      cookie: cookies(registration), method: 'POST', body: { id: credential.id },
    })
    assert.ok(cannotRemoveLastKey.status >= 400)
    const session = await (await call('auth/get-session', { cookie: cookies(registration) })).json()
    assert.equal(session.user.email, email)
    assert.equal(session.user.emailVerified, true)
    assert.doesNotMatch(JSON.stringify(session), /192\.0\.2\.61|registration-agent|registration-ray-NRT/)
    assert.deepEqual(await DB.prepare(
      "SELECT email, ip_address, user_agent, cf_ray, action FROM disclosure_records WHERE user_id = ? AND action = 'account_registered'",
    ).bind(session.user.id).first(), {
      email, ip_address: '192.0.2.61', user_agent: 'registration-agent',
      cf_ray: 'registration-ray-NRT', action: 'account_registered',
    })
    assert.equal((await options(grant)).status, 401)

    const conflictingEmail = 'credential-conflict@example.invalid'
    assert.equal((await send(conflictingEmail)).status, 200)
    const conflictingGrant = cookies(await confirm(conflictingEmail))
    const conflictingChallenge = await options(conflictingGrant)
    const duplicateKey = await verifyPasskey([conflictingGrant, cookies(conflictingChallenge)].join('; '),
      authenticator.registration((await conflictingChallenge.json()).challenge))
    assert.ok(duplicateKey.status >= 400)
    assert.equal(await DB.prepare('SELECT id FROM user WHERE email = ?').bind(conflictingEmail).first(), null)
    const retry = await options(conflictingGrant)
    assert.equal((await verifyPasskey([conflictingGrant, cookies(retry)].join('; '),
      testAuthenticator().registration((await retry.json()).challenge))).status, 200)

    const loginChallenge = await call('auth/passkey/generate-authenticate-options')
    const assertion = authenticator.authentication((await loginChallenge.json()).challenge)
    const login = await call('auth/passkey/verify-authentication', {
      method: 'POST', cookie: cookies(loginChallenge), body: { response: assertion },
      ip: '2001:db8::61', userAgent: 'passkey-login-agent', cfRay: 'passkey-login-ray-NRT',
    })
    assert.equal(login.status, 200)
    assert.equal((await (await call('auth/get-session', { cookie: cookies(login) })).json()).user.id, session.user.id)
    assert.deepEqual(await DB.prepare(
      "SELECT email, ip_address, user_agent, cf_ray, action FROM disclosure_records WHERE user_id = ? AND action = 'login_succeeded' ORDER BY occurred_at DESC LIMIT 1",
    ).bind(session.user.id).first(), {
      email, ip_address: '2001:db8::61', user_agent: 'passkey-login-agent',
      cf_ray: 'passkey-login-ray-NRT', action: 'login_succeeded',
    })

    const authenticators = [
      [undefined, 'Passkey 2'],
      ['fbfc3007-154e-4ecc-8c0b-6e020557d7bd', 'iCloud Keychain'],
      ['08987058-cadc-4b81-b6e1-30de50dcbe96', 'Windows Hello'],
      ['ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4', 'Google Password Manager'],
      ['d3452668-01fd-4c12-926c-83a4204853aa', 'Microsoft Password Manager'],
      ['de1e552d-db1d-4423-a619-566b625cdc84', 'Microsoft Authenticator'],
      ['53414d53-554e-4700-0000-000000000000', 'Samsung Pass'],
      ['bada5566-a7aa-401f-bd96-45619a55120d', '1Password'],
      ['d548826e-79b4-db40-a3d8-11116f7e8349', 'Bitwarden'],
      ['531126d6-e717-415c-9320-3d9aa6981239', 'Dashlane'],
    ]
    for (const [aaguid, name] of authenticators) {
      const addKey = await options(cookies(login))
      assert.equal(addKey.status, 200)
      const addOptions = await addKey.json()
      assert.equal(addOptions.user.name, email)
      const added = await verifyPasskey([cookies(login), cookies(addKey)].join('; '),
        testAuthenticator(aaguid).registration(addOptions.challenge), false)
      assert.equal(added.status, 200)
      const { id: addedId } = await added.json()
      assert.equal((await listKeys(cookies(login))).find(key => key.id === addedId)?.name, name)
    }
    assert.equal((await listKeys(cookies(login))).find(key => key.id === credential.id)?.name, '仕事用の鍵')
    assert.equal((await call('auth/passkey/delete-passkey', {
      cookie: cookies(login), method: 'POST', body: { id: credential.id },
    })).status, 200)
    await DB.prepare(`
      CREATE TRIGGER reject_account_deletion_record BEFORE INSERT ON disclosure_records
      WHEN NEW.action = 'account_deleted'
      BEGIN SELECT RAISE(ABORT, 'test_disclosure_failure'); END
    `).run()
    try {
      const failedDeletion = await call('auth/delete-user', { cookie: cookies(login), method: 'POST', body: {} })
      assert.equal(failedDeletion.status, 500)
      assert.equal(await DB.prepare('SELECT id FROM user WHERE email = ?').bind(email).first('id'), session.user.id)
      assert.equal((await (await call('me', { cookie: cookies(login) })).json()).user.id, session.user.id)
    } finally {
      await DB.prepare('DROP TRIGGER reject_account_deletion_record').run()
    }
    assert.equal((await call('auth/delete-user', {
      cookie: cookies(login), method: 'POST', body: {},
      ip: '192.0.2.62', userAgent: 'account-delete-agent', cfRay: 'account-delete-ray-NRT',
    })).status, 200)
    assert.equal(await DB.prepare('SELECT id FROM user WHERE email = ?').bind(email).first(), null)
    assert.deepEqual(await DB.prepare(
      "SELECT email, ip_address, user_agent, cf_ray, action FROM disclosure_records WHERE user_id = ? AND action = 'account_deleted'",
    ).bind(session.user.id).first(), {
      email, ip_address: '192.0.2.62', user_agent: 'account-delete-agent',
      cf_ray: 'account-delete-ray-NRT', action: 'account_deleted',
    })
    assert.equal(await DB.prepare(
      "SELECT COUNT(*) AS n FROM disclosure_records WHERE user_id = ? AND action IN ('account_registered', 'login_succeeded')",
    ).bind(session.user.id).first('n') > 0, true)
  })

  await t.test('recovery checks eligibility, rotates sessions and preserves the account even if notification fails', async () => {
    async function sendRecovery(email, valid = true) {
      const token = crypto.randomUUID()
      if (valid) tokens.set(token, 'recovery_send')
      return call('recovery/send', { method: 'POST', ip: '192.0.2.80', body: { email, token } })
    }
    const verify = (email, code = codes.get(email)) => call('recovery/verify', { method: 'POST', body: { email, code } })
    const userId = 'recovery-fixture'
    const email = userId + '@example.invalid'
    const old = await createLocalUser(DB, secret, userId)
    const unknown = 'unknown-recovery@example.invalid'
    const unverified = 'unverified-recovery@example.invalid'
    const suspended = 'suspended-recovery@example.invalid'
    await createLocalUser(DB, secret, 'unverified-recovery')
    await DB.prepare('UPDATE user SET email_verified = 0 WHERE email = ?').bind(unverified).run()
    await createLocalUser(DB, secret, 'suspended-recovery')
    await DB.prepare("INSERT INTO profiles (user_id, suspended) VALUES ('suspended-recovery', 1)").run()
    const createdDraft = await call('mine', { method: 'POST', cookie: old, body: { ...draft, status: 'draft' } })
    assert.equal(createdDraft.status, 201)
    const { id: draftId } = await createdDraft.json()
    await DB.prepare('INSERT INTO eats (user_id, post_id, created_at) VALUES (?, ?, ?)').bind(userId, id, Date.now()).run()

    const oldOptions = await options(old)
    const oldKey = await verifyPasskey([old, cookies(oldOptions)].join('; '),
      testAuthenticator().registration((await oldOptions.json()).challenge), false)
    assert.equal(oldKey.status, 200)
    const { id: oldKeyId } = await oldKey.json()
    assert.equal((await sendRecovery(email, false)).status, 403)
    for (const address of [unknown, unverified, suspended]) {
      assert.deepEqual(await (await sendRecovery(address)).json(), { ok: true })
      assert.equal((await verify(address)).status, 200)
      assert.equal((await verify(address)).status, 400)
    }
    assert.equal((await send(email, '192.0.2.81')).status, 200)
    const signupCode = codes.get(email)
    assert.equal((await verify(email, signupCode)).status, 400)
    assert.equal((await sendRecovery(email)).status, 429)
    await DB.prepare('UPDATE registration_codes SET sent_at = ? WHERE email = ?').bind(Date.now() - 61_000, email).run()
    assert.deepEqual(await (await sendRecovery(email)).json(), { ok: true })
    assert.equal((await confirm(email)).status, 400)
    const wrongCode = codes.get(email) === '000000' ? '000001' : '000000'
    assert.equal((await verify(email, wrongCode)).status, 400)
    await DB.prepare('UPDATE registration_codes SET expires_at = ?, sent_at = ? WHERE email = ?')
      .bind(Date.now() - 1, Date.now() - 61_000, email).run()
    assert.equal((await verify(email)).status, 400)
    assert.equal((await sendRecovery(email)).status, 200)
    const firstGrant = await verify(email)
    assert.deepEqual(await firstGrant.json(), { status: 'verified' })
    await DB.prepare('UPDATE registration_grants SET expires_at = ? WHERE user_id = ?').bind(Date.now() - 1, userId).run()
    assert.equal((await options(cookies(firstGrant))).status, 401)
    await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
    assert.equal(await DB.prepare('SELECT id FROM user WHERE id = ?').bind(userId).first('id'), userId)
    await DB.prepare('UPDATE registration_codes SET sent_at = ? WHERE email = ?').bind(Date.now() - 61_000, email).run()
    assert.equal((await sendRecovery(email)).status, 200)
    const checks = await Promise.all([verify(email), verify(email)])
    assert.deepEqual(checks.map(result => result.status).sort(), [200, 400])
    const grant = cookies(checks.find(result => result.ok))
    assert.deepEqual(await (await call('me', { cookie: grant })).json(), { user: null })
    assert.equal((await call('me', { method: 'PATCH', body: { name: 'changed' }, cookie: grant })).status, 404)
    assert.ok((await call('auth/passkey/delete-passkey', { method: 'POST', body: { id: oldKeyId }, cookie: grant })).status >= 400)

    const authenticator = testAuthenticator()
    const bad = await options(grant)
    assert.ok((await verifyPasskey([grant, cookies(bad)].join('; '),
      authenticator.registration((await bad.json()).challenge, 'https://invalid.example'))).status >= 400)
    assert.equal((await (await call('me', { cookie: old })).json()).user.id, userId)

    const valid = await options(grant)
    const challenge = (await valid.json()).challenge
    const cookie = [grant, cookies(valid)].join('; ')
    const attempts = await Promise.all([
      verifyPasskey(cookie, authenticator.registration(challenge), true,
        { ip: '192.0.2.81', userAgent: 'recovery-agent-a', cfRay: 'recovery-ray-a-NRT' }),
      verifyPasskey(cookie, authenticator.registration(challenge), true,
        { ip: '2001:db8::81', userAgent: 'recovery-agent-b', cfRay: 'recovery-ray-b-NRT' }),
    ])
    assert.equal(attempts.filter(result => result.ok).length, 1)
    const recovered = attempts.find(result => result.ok)
    const recoveryRecord = await DB.prepare(
      "SELECT email, ip_address, user_agent, cf_ray, action FROM disclosure_records WHERE user_id = ? AND action = 'account_recovered'",
    ).bind(userId).first()
    assert.equal(recoveryRecord.email, email)
    assert.equal(recoveryRecord.action, 'account_recovered')
    assert.ok([
      ['192.0.2.81', 'recovery-agent-a', 'recovery-ray-a-NRT'],
      ['2001:db8::81', 'recovery-agent-b', 'recovery-ray-b-NRT'],
    ].some(([ip, agent, ray]) => recoveryRecord.ip_address === ip
      && recoveryRecord.user_agent === agent && recoveryRecord.cf_ray === ray))
    const { user } = await (await call('me', { cookie: cookies(recovered) })).json()
    assert.equal(user.id, userId)
    assert.equal(await DB.prepare('SELECT author_id FROM posts WHERE id = ?').bind(draftId).first('author_id'), userId)
    assert.equal(await DB.prepare('SELECT post_id FROM eats WHERE user_id = ? AND post_id = ?').bind(userId, id).first('post_id'), id)
    assert.deepEqual(await (await call('me', { cookie: old })).json(), { user: null })
    assert.equal((await options(grant)).status, 401)
    const keys = await (await call('auth/passkey/list-user-passkeys', { cookie: cookies(recovered) })).json()
    assert.equal(keys.length, 2)
    assert.ok(keys.some(key => key.id === oldKeyId))
    assert.ok(keys.some(key => key.name === 'Passkey 2'))
    for (let attempt = 0; attempt < 50 && !recoveryNotices.has(email); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.match(recoveryNotices.get(email)?.text ?? '', /新しいパスキー/)
    assert.equal((await (await call('me', { cookie: cookies(recovered) })).json()).user.id, userId)
    await DB.prepare('DELETE FROM session WHERE user_id = ?').bind(userId).run()
    assert.equal(await DB.prepare(
      "SELECT COUNT(*) AS n FROM disclosure_records WHERE user_id = ? AND action = 'account_recovered'",
    ).bind(userId).first('n'), 1)
  })

  await t.test('concurrent removals preserve at least one Google or passkey credential', async () => {
    const userId = 'google-fixture-delete'
    const cookie = await createLocalUser(DB, secret, userId)
    await DB.prepare("INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES (?, ?, 'google', ?, 0, 0)")
      .bind(userId, userId, userId).run()
    const unlink = () => call('me/google', { method: 'DELETE', cookie })
    assert.equal((await unlink()).status, 409)
    async function addKey() {
      const challenge = await options(cookie)
      assert.equal(challenge.status, 200)
      const response = await verifyPasskey([cookie, cookies(challenge)].join('; '),
        testAuthenticator().registration((await challenge.json()).challenge), false)
      assert.equal(response.status, 200)
      return (await response.json()).id
    }
    const remove = id => call('auth/passkey/delete-passkey', { method: 'POST', body: { id }, cookie })
    assert.equal((await remove(await addKey())).status, 200)
    const first = await addKey()
    assert.equal((await unlink()).status, 200)
    const second = await addKey()
    const results = await Promise.all([remove(first), remove(second)])
    assert.equal(results.filter(response => response.ok).length, 1)
    const last = await (await call('auth/passkey/list-user-passkeys', { cookie })).json()
    assert.equal(last.length, 1)
    await DB.prepare("INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES (?, ?, 'google', ?, 0, 0)")
      .bind(userId, userId, userId).run()
    const mixed = await Promise.all([unlink(), remove(last[0].id)])
    assert.equal(mixed.filter(response => response.ok).length, 1)
  })

  await t.test('expired codes and grants are rejected and scheduled cleanup removes temporary data', async () => {
    const email = 'expired-fixture@example.invalid'
    assert.equal((await send(email)).status, 200)
    await DB.prepare('UPDATE registration_codes SET expires_at = ? WHERE email = ?').bind(Date.now() - 1, email).run()
    assert.equal((await confirm(email)).status, 400)
    await DB.prepare('UPDATE registration_codes SET sent_at = ? WHERE email = ?').bind(Date.now() - 61_000, email).run()
    assert.equal((await send(email)).status, 200)
    const confirmed = await confirm(email)
    assert.equal(confirmed.status, 200)
    await DB.prepare('UPDATE registration_grants SET expires_at = ? WHERE email = ?').bind(Date.now() - 1, email).run()
    assert.equal((await options(cookies(confirmed))).status, 401)
    await worker.scheduled({ cron: '*/15 * * * *', scheduledTime: new Date() })
    assert.equal(await DB.prepare('SELECT user_id FROM registration_grants WHERE email = ?').bind(email).first(), null)
  })

  assert.equal((await call(`mine/${id}`, {
    method: 'DELETE', cookie: writer, ip: '2001:db8::42',
    userAgent: 'post-delete-agent', cfRay: 'post-delete-ray-NRT',
  })).status, 200)
  assert.deepEqual(await DB.prepare(
    "SELECT user_id, email, ip_address, user_agent, cf_ray, action, post_id FROM disclosure_records WHERE post_id = ? AND action = 'post_deleted'",
  ).bind(id).first(), {
    user_id: 'writer-fixture', email: 'writer-fixture@example.invalid', ip_address: '2001:db8::42',
    user_agent: 'post-delete-agent', cf_ray: 'post-delete-ray-NRT', action: 'post_deleted', post_id: id,
  })
  assert.equal((await call(`mine/${id}`, { method: 'DELETE', cookie: writer, ip: '192.0.2.99' })).status, 200)
  assert.equal(await DB.prepare(
    "SELECT COUNT(*) AS n FROM disclosure_records WHERE post_id = ? AND action = 'post_deleted'",
  ).bind(id).first('n'), 1)
  assert.equal((await call('disclosure-records', { cookie: writer })).status, 404)
  const adminData = await (await call('admin', { cookie: staff })).json()
  assert.doesNotMatch(JSON.stringify(adminData), /post-create-ray|post-edit-ray|post-delete-ray/)
  await DB.prepare("UPDATE user SET email = 'writer-updated@example.invalid' WHERE id = 'writer-fixture'").run()
  assert.equal(await DB.prepare(
    "SELECT email FROM disclosure_records WHERE user_id = 'writer-fixture' AND action = 'post_created'",
  ).first('email'), 'writer-fixture@example.invalid')
  await t.test('review Workflow can start with a durable job and defer when AI is unavailable', async () => {
    const submitted = await call('mine', { method: 'POST', cookie: writer, body: { ...draft, status: 'public' } })
    assert.equal(submitted.status, 201)
    const { id: postId } = await submitted.json()
    const reviewId = await DB.prepare('SELECT id FROM ai_reviews WHERE post_id = ?').bind(postId).first('id')
    const instance = await ARTICLE_REVIEW.create({ id: reviewId, params: { id: reviewId } })
    let status
    for (let attempt = 0; attempt < 100; attempt++) {
      status = await instance.status()
      if (status.status === 'complete' || status.status === 'errored') break
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(status.status, 'complete', JSON.stringify(status))
    assert.equal(await DB.prepare('SELECT state FROM ai_reviews WHERE id = ?').bind(reviewId).first('state'), 'queued')
    assert.equal((await call(`posts/${postId}`)).status, 404)
  })
  const retained = await DB.prepare('SELECT COUNT(*) AS n FROM disclosure_records WHERE user_id = ?')
    .bind('writer-fixture').first('n')
  await t.test('admin pages isolate lists, pagination, and access', async () => {
    const seed = await readFile(new URL('../db/seeds/development_submissions.sql', import.meta.url), 'utf8')
    await DB.batch(seed.split(';').map(sql => sql.trim()).filter(Boolean).map(sql => DB.prepare(sql)))
    const expectedCounts = await DB.prepare(`
      SELECT (SELECT count(*) FROM reports WHERE active = 1) AS reports,
        (SELECT count(*) FROM rights_claims WHERE completed_at IS NULL) AS claims,
        (SELECT count(*) FROM inquiries WHERE completed_at IS NULL) AS inquiries
    `).first()
    const lists = { content: 'posts', reports: 'reports', claims: 'claims', inquiries: 'inquiries',
      accounts: 'authors', settings: 'settings' }
    for (const [section, key] of Object.entries(lists)) {
      const path = `admin?section=${section}`
      assert.equal((await call(path)).status, 401, section)
      assert.equal((await call(path, { cookie: reader })).status, 403, section)
      const response = await call(path, { cookie: staff })
      assert.equal(response.status, 200, section)
      const page = await response.json()
      assert.deepEqual(page.pendingCounts, expectedCounts, section)
      for (const other of Object.values(lists)) {
        if (other !== key) assert.deepEqual(page[other], [], `${section} does not load ${other}`)
      }
      if (['authors', 'settings'].includes(key)) {
        assert.ok(page[key].length > 0, section)
        assert.equal(page.next, null)
        continue
      }
      assert.equal(page[key].length, 30, section)
      assert.equal(page.next, 30, section)
      const second = await (await call(`${path}&offset=30`, { cookie: staff })).json()
      assert.equal(second[key].length, 30, section)
      assert.equal(second.next, 60, section)
      assert.deepEqual(second.pendingCounts, expectedCounts, section)
      assert.equal(new Set([...page[key], ...second[key]].map(row => row.id)).size, 60, section)
    }
    const pending = await (await call('admin?section=reports&reportHandling=needs_review', { cookie: staff })).json()
    assert.ok(pending.reports.length && pending.reports.every(row => row.active === 1))
    const claim = (await (await call('admin?section=claims', { cookie: staff })).json()).claims[0]
    const inquiry = await DB.prepare('SELECT id FROM inquiries WHERE completed_at IS NULL LIMIT 1').first('id')
    for (const [action, id] of [['dismiss', pending.reports[0].id], ['close_claim', claim.id], ['complete_inquiry', inquiry]]) {
      assert.equal((await call('admin', { method: 'POST', cookie: staff, body: { action, id } })).status, 200, action)
    }
    const after = await (await call('admin?section=accounts', { cookie: staff })).json()
    assert.deepEqual(after.pendingCounts, {
      reports: expectedCounts.reports - 1, claims: expectedCounts.claims - 1, inquiries: expectedCounts.inquiries - 1,
    })
    const completed = await (await call('admin?section=inquiries&inquiryHandling=completed', { cookie: staff })).json()
    assert.ok(completed.inquiries.some(row => row.id === inquiry))
    assert.ok(completed.inquiries.every(row => row.completed_at !== null))
    assert.equal(completed.pendingCounts.inquiries, after.pendingCounts.inquiries)
    const open = await (await call('admin?section=inquiries&inquiryHandling=open', { cookie: staff })).json()
    assert.ok(open.inquiries.length && open.inquiries.every(row => row.completed_at === null && row.id !== inquiry))
    assert.equal(open.pendingCounts.inquiries, after.pendingCounts.inquiries)
    const remainingClaims = await (await call('admin?section=claims&claimHandling=open', { cookie: staff })).json()
    assert.ok(remainingClaims.claims.length && remainingClaims.claims.every(row => row.completed_at === null && row.id !== claim.id))
    assert.equal(remainingClaims.next, 30)
    assert.equal(remainingClaims.pendingCounts.claims, after.pendingCounts.claims)
    const completedClaims = await (await call('admin?section=claims&claimHandling=completed', { cookie: staff })).json()
    assert.equal(completedClaims.next, null)
    assert.equal(completedClaims.claims.length, 1)
    assert.ok(completedClaims.claims[0].completed_at)
    assert.deepEqual({ ...completedClaims.claims[0], completed_at: null }, claim)
    assert.equal(completedClaims.pendingCounts.claims, after.pendingCounts.claims)
    const allClaims = await (await call('admin?section=claims&claimHandling=all', { cookie: staff })).json()
    assert.ok(allClaims.claims.some(row => row.id === claim.id))
    assert.equal((await call('admin?section=claims&claimHandling=invalid', { cookie: staff })).status, 400)
    const reopen = { method: 'POST', cookie: staff, body: { action: 'reopen_claim', id: claim.id } }
    assert.equal((await call('admin', reopen)).status, 200)
    const reopened = await (await call('admin?section=claims&claimHandling=open', { cookie: staff })).json()
    assert.deepEqual(reopened.claims[0], claim)
    assert.equal(reopened.pendingCounts.claims, expectedCounts.claims)
    assert.equal((await call('admin', reopen)).status, 404)
    assert.equal((await call('admin?section=invalid', { cookie: staff })).status, 400)
  })
  await DB.prepare('DELETE FROM session WHERE user_id = ?').bind('writer-fixture').run()
  assert.equal(await DB.prepare('SELECT COUNT(*) AS n FROM disclosure_records WHERE user_id = ?')
    .bind('writer-fixture').first('n'), retained)
})
