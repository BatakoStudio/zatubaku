import { Hono, type Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import { and, asc, desc, eq, gt, gte, getTableColumns, inArray, isNull, lt, ne, notExists, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { categories, limits, reportReasons } from '../src/content'
import { cardFields, publicFields, visible } from './access'
import { authEnabled, createAuth, enabled, getOrigin, googleEnabled, type Bindings } from './auth'
import { acceptInquiry, inquiriesEnabled, maintainInquiries, notifySubmission } from './inquiries'
import { generateTrivia } from './generate'
import { mailEnabled, sendMail } from './mail'
import { cleanRegistration, registrationCookie, registrationGrant, registrationMailLimit, releaseRegistration, sendRegistrationCode, verifyRegistrationCode, type EmailPurpose } from './registration'
import { fingerprint } from './fingerprint'
import { disclosureForPost, disclosureForUser, disclosureSnapshot } from './disclosure'
import { eats, posts, profiles, reports, rightsClaims } from './schema'

type Identity = NonNullable<Awaited<ReturnType<NonNullable<ReturnType<typeof createAuth>>['api']['getSession']>>>['user']
type App = { Bindings: Bindings }
type RequestContext = Context<App>
const app = new Hono<App>()
const day = 86_400_000
const idSchema = z.uuid()
const originError = () => new HTTPException(403, { message: '操作元を確認できませんでした。' })
const unavailable = () => new HTTPException(404, { message: '雑学が見つかりません。' })

const httpsSource = z.url({ protocol: /^https$/ }).max(400).refine(value => {
  const url = new URL(value)
  return !url.username && !url.password
})
const postInput = z.object({
  title: z.string().trim().min(1).max(limits.title),
  body: z.string().trim().max(limits.body),
  category: z.enum(categories),
  tags: z.array(z.string().trim().min(1).max(20)).max(limits.tags),
  source: z.string().trim().max(400),
  status: z.enum(['public', 'draft']),
}).refine(data => data.status === 'draft' || data.body.length > 0)
  .refine(data => data.status === 'draft' && !data.source || httpsSource.safeParse(data.source).success,
  '公開する雑学には HTTPS の情報源が必要です。')

function db(c: RequestContext) {
  return drizzle(c.env.DB)
}

function isAdmin(c: RequestContext, verifiedEmail?: string) {
  return Boolean(verifiedEmail && c.env.ADMIN_USER_EMAILS?.split(',')
    .some(value => value.trim().toLowerCase() === verifiedEmail.toLowerCase()))
}

async function identity(c: RequestContext, required: true): Promise<Identity>
async function identity(c: RequestContext, required?: false): Promise<Identity | null>
async function identity(c: RequestContext, required = false) {
  const auth = c.req.header('Cookie') ? createAuth(c.env, c.req.raw) : null
  const session = auth ? await auth.api.getSession({ headers: c.req.raw.headers }) : null
  if (session?.user.emailVerified) {
    const suspended = await c.env.DB.prepare('SELECT suspended FROM profiles WHERE user_id = ?')
      .bind(session.user.id).first<number>('suspended')
    if (!suspended) return session.user
  }
  if (required) throw new HTTPException(401, { message: 'ログインが必要です。' })
  return null
}

async function requireAdmin(c: RequestContext) {
  const user = await identity(c, true)
  if (!isAdmin(c, user.email)) throw originError()
  return user
}

async function input<T extends z.ZodType>(c: RequestContext, schema: T, invalidMessage = '入力を確認してください。'): Promise<z.output<T>> {
  if (c.req.header('Content-Type')?.split(';')[0] !== 'application/json') {
    throw new HTTPException(415, { message: 'JSON データが必要です。' })
  }
  const reader = c.req.raw.body?.getReader()
  const decoder = new TextDecoder()
  let raw = ''
  let bytes = 0
  while (reader) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > 16_384) {
      await reader.cancel()
      throw new HTTPException(413, { message: '入力が長すぎます。' })
    }
    raw += decoder.decode(value, { stream: true })
  }
  let decoded: unknown
  try { decoded = JSON.parse(raw + decoder.decode()) } catch { throw new HTTPException(400, { message: '入力を確認してください。' }) }
  return parse(schema, decoded, invalidMessage)
}

function parse<T extends z.ZodType>(schema: T, value: unknown, invalidMessage = '入力を確認してください。'): z.output<T> {
  const result = schema.safeParse(value)
  if (!result.success) throw new HTTPException(400, { message: invalidMessage })
  return result.data
}

app.use('/api/*', secureHeaders())
app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  const method = c.req.method
  const read = method === 'GET' || method === 'HEAD'
  if (!read && c.req.header('Origin') !== getOrigin(c.env).origin) throw originError()
  const key = c.req.header('CF-Connecting-IP') ?? 'local'
  const limiter = read && !c.req.path.startsWith('/api/auth/') ? c.env.READ_LIMIT : c.env.WRITE_LIMIT
  if (limiter && !(await limiter.limit({ key })).success) {
    throw new HTTPException(429, { message: 'しばらく待ってからお試しください。' })
  }
  await next()
})
app.onError((error, c) => {
  if (error instanceof HTTPException) return c.json({ error: error.message }, error.status)
  let cause: Error = error
  while (cause.cause instanceof Error && cause.cause !== cause) cause = cause.cause
  if (cause.message.includes('post_daily_limit')) return c.json({ error: '本日の新規投稿上限に達しました。' }, 429)
  if (cause.message.includes('report_daily_limit')) return c.json({ error: '本日の通報上限に達しました。' }, 429)
  if (cause.message.includes('report_ineligible')) return c.json({ error: 'この雑学を通報できません。' }, 400)
  if (cause.message.includes('blocked_repost')) return c.json({ error: '公開制限中の雑学は再投稿できません。' }, 409)
  if (cause.message.includes('posts_disabled')) return c.json({ error: '現在、投稿を停止しています。' }, 403)
  if (cause.message.includes('UNIQUE constraint failed: reports')) return c.json({ error: 'この雑学は通報済みです。' }, 409)
  console.error('API request failed', error.name)
  return c.json({ error: '処理できませんでした。時間をおいてお試しください。' }, 500)
})

function emailAuthEnabled(env: Bindings) {
  return authEnabled(env) && mailEnabled(env) && Boolean(registrationMailLimit(env))
    && Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET)
}

app.get('/api/config', async c => c.json({
  auth: authEnabled(c.env),
  google: authEnabled(c.env) && googleEnabled(c.env),
  turnstile: c.env.TURNSTILE_SITE_KEY || '',
  emailRegistration: emailAuthEnabled(c.env) && await enabled(c.env, 'registrations'),
  recovery: emailAuthEnabled(c.env),
  contact: inquiriesEnabled(c.env),
}))

const registrationEmail = z.string().trim().max(254).toLowerCase().pipe(z.email())

for (const purpose of ['registration', 'recovery'] satisfies EmailPurpose[]) {
  app.post(`/api/${purpose}/send`, async c => {
    if (!emailAuthEnabled(c.env) || (purpose === 'registration' && !await enabled(c.env, 'registrations'))) throw unavailable()
    const { email, token } = await input(c, z.object({ email: registrationEmail, token: z.string().max(2048) }))
    await verifyTurnstile(c, token, purpose + '_send')
    await sendRegistrationCode(c.env, email, c.req.header('CF-Connecting-IP') ?? 'local', purpose)
    return c.json({ ok: true })
  })

  app.post(`/api/${purpose}/verify`, async c => {
    if (!authEnabled(c.env) || (purpose === 'registration' && !await enabled(c.env, 'registrations'))) throw unavailable()
    const { email, code } = await input(c, z.object({ email: registrationEmail, code: z.string().regex(/^\d{6}$/) }))
    const result = await verifyRegistrationCode(c.env, email, code, purpose)
    c.header('Set-Cookie', registrationCookie(result.status === 'verified' ? result.token : '', getOrigin(c.env).protocol === 'https:'))
    return c.json({ status: result.status })
  })
}

// Keep the exposed authentication surface limited to the supported UI actions.
const authGet = new Set(['callback/google', 'get-session', 'passkey/generate-register-options',
  'passkey/generate-authenticate-options', 'passkey/list-user-passkeys', 'delete-user/callback'])
const authPost = new Set(['sign-in/social', 'sign-out', 'delete-user', 'passkey/verify-registration',
  'passkey/verify-authentication', 'passkey/delete-passkey', 'passkey/update-passkey'])

app.on(['GET', 'POST'], ['/api/auth/*'], async c => {
  const path = c.req.path.slice('/api/auth/'.length)
  if (!(c.req.method === 'GET' ? authGet : authPost).has(path)) throw unavailable()
  let claim: NonNullable<Awaited<ReturnType<typeof registrationGrant>>> | undefined
  const auth = createAuth(c.env, c.req.raw, grant => { claim = grant })
  if (!auth) return c.json({ error: 'ログインは現在準備中です。' }, 503)
  const managesPasskey = ['passkey/generate-register-options', 'passkey/verify-registration',
    'passkey/list-user-passkeys', 'passkey/update-passkey', 'passkey/delete-passkey'].includes(path)
  if ((managesPasskey || path === 'get-session') && c.req.header('Cookie')) {
    const session = await auth.api.getSession({ headers: c.req.raw.headers, query: { disableCookieCache: true } })
    if (session && !session.user.emailVerified) {
      if (path === 'get-session') return c.json(null)
      throw new HTTPException(403, { message: '認証済みのメールアドレスが必要です。' })
    }
    if (session && ['passkey/generate-register-options', 'passkey/verify-registration'].includes(path)
      && Date.now() - session.session.createdAt.getTime() >= 86_400_000) {
      throw new HTTPException(403, { message: 'ログインし直してからパスキーを登録してください。' })
    }
  }
  const deletedUser = path === 'delete-user' ? await identity(c) : null
  try {
    const response = await auth.handler(c.req.raw)
    if (deletedUser && response.status < 400) {
      await disclosureSnapshot(c.env.DB, c.req.raw, 'account_deleted',
        deletedUser.id, deletedUser.email)
    }
    if (response.ok && claim) {
      // The Better Auth response may have immutable headers.
      const result = new Response(response.body, response)
      result.headers.append('Set-Cookie', registrationCookie('', getOrigin(c.env).protocol === 'https:'))
      return result
    }
    return response
  } finally {
    if (claim) {
      const { id, tokenHash, email, purpose } = claim
      if (purpose === 'recovery') {
        const completed = await c.env.DB.prepare(
          'SELECT completed_at FROM registration_grants WHERE user_id = ? AND token_hash = ?',
        ).bind(id, tokenHash).first<number>('completed_at')
        if (completed) c.executionCtx.waitUntil(sendMail(c.env, {
          to: email,
          subject: 'ザツバクのアカウント復旧が完了しました',
          text: `アカウントの復旧が完了し、新しいパスキーが登録されました。心当たりがない場合は、メールアカウントを保護したうえで、ザツバクのアカウント画面から身に覚えのないパスキーを削除してください。\n${getOrigin(c.env).origin}/#account`,
        }).catch(() => { console.error('Account recovery notification failed') }))
      }
      await releaseRegistration(c.env, id, tokenHash)
    }
  }
})

app.get('/api/me', async c => {
  const user = await identity(c)
  if (!user) return c.json({ user: null })
  const google = await c.env.DB.prepare("SELECT 1 FROM account WHERE user_id = ? AND provider_id = 'google'")
    .bind(user.id).first()
  return c.json({ user: { id: user.id,
    admin: isAdmin(c, user.email), googleLinked: Boolean(google) } })
})

app.delete('/api/me/google', async c => {
  const user = await identity(c, true)
  const removed = await c.env.DB.prepare(`
    DELETE FROM account WHERE user_id = ?1 AND provider_id = 'google'
      AND EXISTS (SELECT 1 FROM passkey WHERE user_id = ?1)
    RETURNING id
  `).bind(user.id).first()
  if (!removed) throw new HTTPException(409, { message: 'Google連携を解除するには、パスキーを1件以上登録してください。' })
  return c.json({ ok: true })
})

const feedCursor = z.object({ pivot: idSchema, after: idSchema, wrapped: z.boolean() })
app.get('/api/feed', async c => {
  const user = await identity(c)
  const database = db(c)
  const cursorText = c.req.query('cursor')
  let cursor: z.infer<typeof feedCursor> | undefined
  if (cursorText) {
    try { cursor = feedCursor.parse(JSON.parse(cursorText)) } catch { throw new HTTPException(400, { message: '無効な表示位置です。' }) }
  }
  const pivot = cursor?.pivot ?? crypto.randomUUID()
  const allowed = and(visible(), user ? and(
    or(isNull(posts.authorId), ne(posts.authorId, user.id)),
    notExists(database.select({ id: eats.postId })
      .from(eats).where(and(eq(eats.userId, user.id), eq(eats.postId, posts.id))))
  ) : undefined)
  const batchSize = 12
  const select = (wrapped: boolean, after: string | undefined, limit: number) =>
    database.select(cardFields).from(posts).where(and(allowed, wrapped ? lt(posts.id, pivot) : gte(posts.id, pivot),
      after ? gt(posts.id, after) : undefined)).orderBy(asc(posts.id)).limit(limit)
  let wrapped = cursor?.wrapped ?? false
  let rows = await select(wrapped, cursor?.after, batchSize + 1)
  if (!wrapped && rows.length < batchSize + 1) {
    wrapped = true
    const lower = await select(true, undefined, batchSize + 1 - rows.length)
    rows = rows.concat(lower)
  }
  const items = rows.slice(0, batchSize)
  const last = items.at(-1)
  return c.json({ items, cursor: rows.length > batchSize && last ?
    JSON.stringify({ pivot, after: last.id, wrapped: wrapped && last.id < pivot }) : null })
})

const reportMinAge = limits.reportAgeHours * 3_600_000

app.get('/api/posts/:id', async c => {
  const [item] = await db(c).select({ ...publicFields, authorId: posts.authorId }).from(posts)
    .where(and(eq(posts.id, parse(idSchema, c.req.param('id'))), visible()))
  if (!item) throw unavailable()
  const { authorId, ...post } = item
  const user = await identity(c)
  let canReport = false
  if (user && user.id !== authorId && Date.now() - user.createdAt.getTime() >= reportMinAge &&
      c.env.TURNSTILE_SITE_KEY && c.env.TURNSTILE_SECRET) {
    const previous = await c.env.DB.prepare('SELECT 1 FROM reports WHERE user_id = ? AND post_id = ?')
      .bind(user.id, post.id).first()
    canReport = !previous
  }
  const biteCounts = await c.env.DB.prepare(`
    SELECT (SELECT count(*) FROM eats WHERE post_id = ?) AS named,
           (SELECT count(*) FROM guest_eats WHERE post_id = ?) AS anonymous
  `).bind(post.id, post.id).first<{ named: number; anonymous: number }>()
  return c.json({ ...post, canReport, biteCounts })
})

app.post('/api/guest-history', async c => {
  const { ids } = await input(c, z.object({ ids: z.array(idSchema).max(50) }))
  if (!ids.length) return c.json({ items: [] })
  const items = await db(c).select(cardFields).from(posts).where(and(inArray(posts.id, ids), visible()))
  return c.json({ items })
})

// Store only a digest of the random browser credential.
async function guestKey(guestId: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(guestId))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

for (const method of ['PUT', 'DELETE'] as const) {
  app.on(method, '/api/guest-bites/:id', async c => {
    if (await identity(c)) throw new HTTPException(409, { message: 'ログイン状態が変わりました。画面を開き直してください。' })
    const id = parse(idSchema, c.req.param('id'))
    const { guestId } = await input(c, z.object({ guestId: z.uuidv4() }))
    const key = await guestKey(guestId)
    if (method === 'DELETE') {
      await c.env.DB.prepare('DELETE FROM guest_eats WHERE guest_key = ? AND post_id = ?').bind(key, id).run()
    } else {
      const now = Date.now()
      const result = await c.env.DB.prepare(`
        INSERT OR IGNORE INTO guest_eats (guest_key, post_id)
        SELECT ?, id FROM posts WHERE id = ? AND status = 'public' AND (hide_at IS NULL OR hide_at > ?)
      `).bind(key, id, now).run()
      if (!result.meta.changes) {
        const [post] = await db(c).select({ id: posts.id }).from(posts).where(and(eq(posts.id, id), visible()))
        if (!post) throw unavailable()
      }
    }
    return c.json({ ok: true })
  })
}

const historyCursor = z.object({ at: z.number().int(), id: idSchema })
app.get('/api/history', async c => {
  const user = await identity(c, true)
  const where = and(eq(eats.userId, user.id), visible())
  const database = db(c)
  const raw = c.req.query('cursor')
  let cursor: z.infer<typeof historyCursor> | undefined
  if (raw) {
    try { cursor = historyCursor.parse(JSON.parse(raw)) } catch { throw new HTTPException(400, { message: '無効な表示位置です。' }) }
  }
  const [rows, [{ total }]] = await Promise.all([
    database.select({ ...cardFields, eatenAt: eats.createdAt }).from(eats).innerJoin(posts, eq(posts.id, eats.postId))
      .where(and(where, cursor ? or(lt(eats.createdAt, cursor.at), and(eq(eats.createdAt, cursor.at), gt(posts.id, cursor.id))) : undefined))
      .orderBy(desc(eats.createdAt), asc(posts.id)).limit(21),
    database.select({ total: sql<number>`count(*)` }).from(eats).innerJoin(posts, eq(posts.id, eats.postId)).where(where),
  ])
  const last = rows[19]
  return c.json({ items: rows.slice(0, 20), total, cursor: rows.length > 20 ? JSON.stringify({ at: last.eatenAt, id: last.id }) : null })
})

app.put('/api/history/:id', async c => {
  const user = await identity(c, true)
  const id = parse(idSchema, c.req.param('id'))
  const now = Date.now()
  const result = await c.env.DB.prepare(
    'INSERT OR IGNORE INTO eats (user_id, post_id, created_at) SELECT ?, id, ? FROM posts WHERE id = ? AND status = ? AND (hide_at IS NULL OR hide_at > ?)',
  ).bind(user.id, now, id, 'public', now).run()
  if (!result.meta.changes) {
    const [post] = await db(c).select({ id: posts.id }).from(posts).where(and(eq(posts.id, id), visible()))
    if (!post) throw unavailable()
  }
  return c.json({ ok: true })
})

app.delete('/api/history/:id', async c => {
  const user = await identity(c, true)
  await db(c).delete(eats).where(and(eq(eats.userId, user.id), eq(eats.postId, parse(idSchema, c.req.param('id')))))
  return c.json({ ok: true })
})

app.post('/api/history/import', async c => {
  const user = await identity(c, true)
  const { ids, guestId } = await input(c, z.object({ ids: z.array(idSchema).min(1).max(50), guestId: z.uuidv4().optional() }))
  const now = Date.now()
  const placeholders = ids.map(() => '?').join(',')
  const insert = c.env.DB.prepare(
    `INSERT OR IGNORE INTO eats (user_id, post_id, created_at)
     SELECT ?, id, ? FROM posts WHERE status = 'public' AND (hide_at IS NULL OR hide_at > ?)
     AND id IN (${placeholders})`,
  ).bind(user.id, now, now, ...ids)
  if (guestId) {
    await c.env.DB.batch([insert, c.env.DB.prepare(
      `DELETE FROM guest_eats WHERE guest_key = ? AND post_id IN (${placeholders})
       AND post_id IN (SELECT post_id FROM eats WHERE user_id = ?)`,
    ).bind(await guestKey(guestId), ...ids, user.id)])
  } else {
    await insert.run()
  }
  return c.json({ ok: true })
})

app.get('/api/mine', async c => {
  const user = await identity(c, true)
  const offset = parse(z.coerce.number().int().min(0).max(100_000), c.req.query('offset') || '0')
  const rows = await db(c).select({
    ...getTableColumns(posts),
    namedBites: sql<number>`(SELECT count(*) FROM eats WHERE eats.post_id = ${posts.id})`,
    anonymousBites: sql<number>`(SELECT count(*) FROM guest_eats WHERE guest_eats.post_id = ${posts.id})`,
  }).from(posts).where(and(eq(posts.authorId, user.id), sql`${posts.status} != 'deleted'`))
    .orderBy(desc(posts.createdAt), asc(posts.id)).limit(31).offset(offset)
  const items = rows.slice(0, 30).map(({ namedBites, anonymousBites, ...post }) => ({
    ...post, biteCounts: { named: namedBites, anonymous: anonymousBites },
  }))
  return c.json({ items, next: rows.length > 30 ? offset + 30 : null })
})


app.post('/api/mine', async c => {
  const user = await identity(c, true)
  if (!(await enabled(c.env, 'member_posts'))) throw originError()
  const data = await input(c, postInput, '投稿内容を確認してください。必須項目、文字数、情報源URLを見直してください。')
  const now = Date.now()
  const id = crypto.randomUUID()
  const titleFingerprint = await fingerprint(data.title)
  await c.env.DB.batch([
    c.env.DB.prepare(`
      INSERT INTO posts (
        id, author_id, kind, status, title, body, category, tags, source, fingerprint, hide_at, moderation_reason, created_at, updated_at
      ) VALUES (?, ?, 'member', ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
    `).bind(id, user.id, data.status, data.title, data.body, data.category, JSON.stringify(data.tags),
      data.source, titleFingerprint, now, now),
    disclosureForUser(c.env.DB, c.req.raw, 'post_created', user.id, now, id),
  ])
  return c.json({ id }, 201)
})

app.put('/api/mine/:id', async c => {
  const user = await identity(c, true)
  if (!(await enabled(c.env, 'member_posts'))) throw originError()
  const id = parse(idSchema, c.req.param('id'))
  const data = await input(c, postInput, '投稿内容を確認してください。必須項目、文字数、情報源URLを見直してください。')
  const now = Date.now()
  const titleFingerprint = await fingerprint(data.title)
  const [updated] = await c.env.DB.batch([
    c.env.DB.prepare(`
      UPDATE posts SET title = ?, body = ?, category = ?, tags = ?, source = ?, status = ?, fingerprint = ?, updated_at = ?
      WHERE id = ? AND author_id = ? AND status IN ('draft', 'public') AND hide_at IS NULL
    `).bind(data.title, data.body, data.category, JSON.stringify(data.tags), data.source, data.status,
      titleFingerprint, now, id, user.id),
    disclosureForPost(c.env.DB, c.req.raw, 'post_edited', user.id, id, now),
  ])
  if (!updated.meta.changes) throw new HTTPException(409, { message: '公開制限中、または編集できない雑学です。' })
  return c.json({ ok: true })
})

app.delete('/api/mine/:id', async c => {
  const user = await identity(c, true)
  const id = parse(idSchema, c.req.param('id'))
  const now = Date.now()
  const [updated] = await c.env.DB.batch([
    c.env.DB.prepare('UPDATE posts SET status = ?, updated_at = ? WHERE id = ? AND author_id = ?')
      .bind('deleted', now, id, user.id),
    disclosureForPost(c.env.DB, c.req.raw, 'post_deleted', user.id, id, now),
  ])
  if (!updated.meta.changes) throw new HTTPException(409, { message: 'この雑学を削除できません。' })
  return c.json({ ok: true })
})

app.post('/api/posts/:id/report', async c => {
  const user = await identity(c, true)
  if (Date.now() - user.createdAt.getTime() < reportMinAge) {
    throw new HTTPException(403, { message: '通報はアカウント登録から24時間後に利用できます。' })
  }
  const { reason, token } = await input(c, z.object({ reason: z.enum(Object.keys(reportReasons)), token: z.string().max(2048) }))
  await verifyTurnstile(c, token, 'report')
  await db(c).insert(reports).values({ id: crypto.randomUUID(), userId: user.id,
    postId: parse(idSchema, c.req.param('id')), reason, createdAt: Date.now() })
  return c.json({ ok: true }, 201)
})

async function verifyTurnstile(c: RequestContext, token: string, action: string) {
  if (!c.env.TURNSTILE_SECRET || !c.env.TURNSTILE_SITE_KEY) {
    throw new HTTPException(503, { message: '確認機能は現在準備中です。' })
  }
  if (!token) throw new HTTPException(400, { message: '確認を完了してください。' })
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret: c.env.TURNSTILE_SECRET, response: token }),
    signal: AbortSignal.timeout(5000),
  })
  const result = await response.json() as { success: boolean; hostname?: string; action?: string }
  if (!response.ok || !result.success) throw originError()
  // Cloudflare's dummy keys return example.com and omit the action.
  const localDummyResponse = import.meta.env?.DEV
    && c.env.TURNSTILE_SITE_KEY === '1x00000000000000000000AA'
    && c.env.TURNSTILE_SECRET === '1x0000000000000000000000000000000AA'
    && token === 'XXXX.DUMMY.TOKEN.XXXX'
    && result.hostname === 'example.com' && result.action === undefined
  if (!localDummyResponse && (result.hostname !== getOrigin(c.env).hostname || result.action !== action)) throw originError()
}

app.post('/api/rights', async c => {
  const data = await input(c, z.object({
    postLink: z.url().max(400), email: z.email().max(254), details: z.string().trim().min(10).max(1500), token: z.string().max(2048),
  }))
  const link = new URL(data.postLink)
  if (link.origin !== getOrigin(c.env).origin || link.username || link.password ||
    !link.hash.startsWith('#post/') || !idSchema.safeParse(link.hash.slice(6)).success) {
    throw new HTTPException(400, { message: '共有ボタンで取得できる雑学のURLを入力してください。' })
  }
  await verifyTurnstile(c, data.token, 'rights')
  const id = crypto.randomUUID()
  await db(c).insert(rightsClaims).values({ id, postLink: data.postLink,
    email: data.email, details: data.details, createdAt: Date.now() })
  await notifySubmission(c.env, id, 'rights_claim')
  return c.json({ ok: true }, 201)
})

app.post('/api/contact', async c => {
  if (!inquiriesEnabled(c.env)) throw new HTTPException(503, { message: 'お問い合わせは現在準備中です。' })
  const data = await input(c, z.object({
    id: z.uuidv4(), email: z.string().trim().max(254).toLowerCase().pipe(z.email()),
    subject: z.string().trim().min(1).max(100), body: z.string().trim().min(1).max(3000),
    token: z.string().max(2048),
  }))
  await verifyTurnstile(c, data.token, 'contact')
  await acceptInquiry(c.env, data, c.req.header('CF-Connecting-IP') ?? 'local')
  await notifySubmission(c.env, data.id, 'inquiry')
  return c.json({ ok: true }, 201)
})

app.get('/api/admin', async c => {
  await requireAdmin(c)
  const offset = parse(z.coerce.number().int().min(0).max(100_000), c.req.query('offset') || '0')
  const results = await c.env.DB.batch([
    c.env.DB.prepare('SELECT id, title, body, source, kind, status, author_id, hide_at FROM posts ORDER BY created_at DESC, id LIMIT 31 OFFSET ?').bind(offset),
    c.env.DB.prepare('SELECT id, post_id, reason, active, created_at FROM reports ORDER BY created_at DESC, id LIMIT 31 OFFSET ?').bind(offset),
    c.env.DB.prepare('SELECT id, post_link, email, details, created_at, notified_at, notification_attempts FROM rights_claims ORDER BY created_at DESC, id LIMIT 31 OFFSET ?').bind(offset),
    c.env.DB.prepare('SELECT name, value FROM settings'),
    c.env.DB.prepare('SELECT id, email, subject, body, created_at, completed_at, notified_at, notification_attempts FROM inquiries ORDER BY created_at DESC, id LIMIT 31 OFFSET ?').bind(offset),
  ])
  const [allPosts, allReports, claims, settings, inquiries] = results.map(result => result.results)
  return c.json({ posts: allPosts.slice(0, 30), reports: allReports.slice(0, 30), claims: claims.slice(0, 30), settings, inquiries: inquiries.slice(0, 30),
    next: Math.max(allPosts.length, allReports.length, claims.length, inquiries.length) > 30 ? offset + 30 : null })
})

app.post('/api/admin', async c => {
  const admin = await requireAdmin(c)
  const data = await input(c, z.discriminatedUnion('action', [
    z.object({ action: z.enum(['hide', 'publish', 'delete', 'dismiss', 'close_claim', 'complete_inquiry', 'reopen_inquiry', 'delete_inquiry']), id: idSchema }),
    z.object({ action: z.enum(['suspend', 'restore']), id: z.string().min(1).max(128) }),
    z.object({ action: z.literal('switch'), id: z.enum(['member_posts', 'registrations', 'ai']), value: z.boolean() }),
  ]))
  const now = Date.now()
  const prepare = (statement: string, ...values: unknown[]) => c.env.DB.prepare(statement).bind(...values)
  let changes: D1PreparedStatement[]
  switch (data.action) {
    case 'hide':
    case 'delete':
      changes = [prepare('UPDATE posts SET status = ?, updated_at = ?, moderation_reason = ? WHERE id = ? AND status != ?',
        data.action === 'hide' ? 'hidden' : 'deleted', now, '管理者による公開制限', data.id, 'deleted')]
      break
    case 'publish':
      changes = [
        prepare("UPDATE posts SET status = 'public', updated_at = ?, hide_at = NULL, moderation_reason = NULL WHERE id = ? AND status != 'deleted' AND source != '' AND body != '' AND (kind != 'member' OR author_id IS NOT NULL)", now, data.id),
        prepare("UPDATE reports SET active = 0 WHERE post_id = ? AND EXISTS (SELECT 1 FROM posts WHERE id = ? AND status = 'public' AND hide_at IS NULL)", data.id, data.id),
      ]
      break
    case 'dismiss': {
      // Check and record the transition in the same transaction as the update.
      const [, updated] = await c.env.DB.batch([
        prepare('INSERT INTO audit SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM reports WHERE id = ? AND active = 1)',
          crypto.randomUUID(), admin.id, data.action, data.id, now, data.id),
        prepare('UPDATE reports SET active = 0 WHERE id = ? AND active = 1', data.id),
      ])
      if (!updated.meta.changes) throw new HTTPException(404, { message: '対象が見つからないか、操作できません。' })
      return c.json({ ok: true })
    }
    case 'complete_inquiry':
    case 'reopen_inquiry':
    case 'delete_inquiry': {
      const condition = data.action === 'reopen_inquiry' ? 'completed_at IS NOT NULL' : 'completed_at IS NULL'
      const mutation = data.action === 'delete_inquiry'
        ? prepare('DELETE FROM inquiries WHERE id = ? AND completed_at IS NOT NULL', data.id)
        : prepare(`UPDATE inquiries SET completed_at = ? WHERE id = ? AND ${condition}`,
          data.action === 'complete_inquiry' ? now : null, data.id)
      const auditCondition = data.action === 'delete_inquiry' ? 'completed_at IS NOT NULL' : condition
      const [, updated] = await c.env.DB.batch([
        prepare(`INSERT INTO audit SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM inquiries WHERE id = ? AND ${auditCondition})`,
          crypto.randomUUID(), admin.id, data.action, data.id, now, data.id),
        mutation,
      ])
      if (!updated.meta.changes) throw new HTTPException(404, { message: '対象が見つからないか、操作できません。' })
      return c.json({ ok: true })
    }
    case 'close_claim':
      changes = [prepare('DELETE FROM rights_claims WHERE id = ?', data.id)]
      break
    case 'suspend':
    case 'restore': {
      const verifiedEmail = await c.env.DB.prepare('SELECT email FROM user WHERE id = ? AND email_verified = 1')
        .bind(data.id).first<string>('email')
      if (isAdmin(c, verifiedEmail ?? undefined)) throw originError()
      changes = [prepare('INSERT INTO profiles (user_id, suspended) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET suspended = excluded.suspended',
        data.id, Number(data.action === 'suspend'))]
      if (data.action === 'suspend') changes.push(prepare('DELETE FROM session WHERE user_id = ?', data.id))
      break
    }
    case 'switch':
      changes = [prepare('INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value',
        data.id, Number(data.value))]
  }
  await c.env.DB.batch([...changes, prepare('INSERT INTO audit VALUES (?, ?, ?, ?, ?)',
    crypto.randomUUID(), admin.id, data.action === 'switch' ? `switch:${Number(data.value)}` : data.action, data.id, now)])
  return c.json({ ok: true })
})

app.all('/api/*', c => c.json({ error: 'ページが見つかりません。' }, 404))

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Bindings) {
    if (event.cron === '*/15 * * * *') {
      await cleanRegistration(env)
      await maintainInquiries(env)
    }
    else if (event.scheduledTime > Date.now() - day) await generateTrivia(env, event.scheduledTime)
  },
}
