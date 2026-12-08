import { Hono, type Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { secureHeaders } from 'hono/secure-headers'
import { and, asc, desc, eq, gt, gte, getTableColumns, inArray, isNull, lt, ne, notExists, or, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { adminSections } from '../src/admin-sections'
import { categories, limits, reportReasons } from '../src/content'
import { cardFields, publicFields, visible } from './access'
import { authEnabled, createAuth, enabled, getOrigin, getRequestOrigin, googleEnabled, type Bindings } from './auth'
import { acceptInquiry, inquiriesEnabled, maintainInquiries, notifySubmission } from './inquiries'
import { dispatchReviews, editorialTick, generateOnDemand, providerLimitReached } from './editorial'
import { modelSchema, models as candidateModels, probeModel, selectableModels, utcDay, dayMs } from './ai-models'
import { reviewPromptVersion } from './moderation-policy'
export { ArticleGenerationWorkflow, ArticleReviewWorkflow } from './editorial-workflows'
import { mailEnabled, sendMail } from './mail'
import { cleanRegistration, registrationCookie, registrationGrant, registrationMailLimit, releaseRegistration, sendRegistrationCode, verifyRegistrationCode, type EmailPurpose } from './registration'
import { fingerprint } from './fingerprint'
import { deletablePost, disclosureForPost, disclosureForUser, editablePost } from './disclosure'
import { findProhibitedPostText, type ModerationMatch } from './moderation-filter'
import { eats, posts, profiles, reports, rightsClaims } from './schema'

type Identity = NonNullable<Awaited<ReturnType<NonNullable<ReturnType<typeof createAuth>>['api']['getSession']>>>['user']
type App = { Bindings: Bindings; Variables: { requestOrigin: URL } }
type RequestContext = Context<App>
const app = new Hono<App>()
const idSchema = z.uuid()
const originError = () => new HTTPException(403, { message: '操作元を確認できませんでした。' })
const unavailable = () => new HTTPException(404, { message: '雑学が見つかりません。' })

class PostTextModerationException extends HTTPException {
  readonly code = 'POST_TEXT_MODERATION'

  constructor(message: string, readonly matches: ModerationMatch[]) {
    super(400, { message })
  }
}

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
  requestId: z.uuidv4().optional(),
  devReviewLimitOverride: z.boolean().optional(),
}).refine(data => data.status === 'draft' || data.body.length > 0)
  .refine(data => data.status === 'draft' && !data.source || httpsSource.safeParse(data.source).success,
  '公開する雑学には HTTPS の情報源が必要です。')

function validatePostText(c: RequestContext, data: z.output<typeof postInput>) {
  const matches = findProhibitedPostText(data)
  if (!matches.length) return
  const language = c.req.header('Accept-Language')?.split(',').map((item, index) => {
    const [tag, ...parameters] = item.trim().toLowerCase().split(';')
    const quality = parameters.find(parameter => parameter.trim().startsWith('q='))?.trim().slice(2)
    return { tag, quality: quality === undefined ? 1 : Number.parseFloat(quality), index }
  }).filter(item => item.tag === 'en' || item.tag?.startsWith('en-') || item.tag === 'ja' || item.tag?.startsWith('ja-'))
    .sort((a, b) => b.quality - a.quality || a.index - b.index)[0]?.tag
  const message = language === 'en' || language?.startsWith('en-')
    ? 'The post contains inappropriate wording. Please revise the content.'
    : '不適切な表現が含まれています。投稿内容を見直してください。'
  throw new PostTextModerationException(message, matches)
}

function canOverrideReviewLimit(c: RequestContext) {
  const isLoopback = (hostname: string) =>
    hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
  return c.env.DEV_REVIEW_LIMIT_OVERRIDE === '1'
    && isLoopback(new URL(c.req.url).hostname)
    && isLoopback(getOrigin(c.env).hostname)
}

function reviewLimitOverride(c: RequestContext, userId: string, postId: string, reviewId: string, now: number) {
  return c.env.DB.prepare(`
    INSERT INTO ai_review_limit_overrides (review_id, user_id, post_id, expires_at)
    VALUES (?, ?, ?, ?)
  `).bind(reviewId, userId, postId, now + 30_000)
}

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
  const origin = getRequestOrigin(c.env, c.req.raw)
  if (!origin || (!read && c.req.header('Origin') !== origin.origin)) throw originError()
  c.set('requestOrigin', origin)
  const key = c.req.header('CF-Connecting-IP') ?? 'local'
  const limiter = read && !c.req.path.startsWith('/api/auth/') ? c.env.READ_LIMIT : c.env.WRITE_LIMIT
  if (limiter && !(await limiter.limit({ key })).success) {
    throw new HTTPException(429, { message: 'しばらく待ってからお試しください。' })
  }
  await next()
})
app.onError((error, c) => {
  if (error instanceof PostTextModerationException) {
    return c.json({ error: error.message, code: error.code, matches: error.matches }, 400)
  }
  if (error instanceof HTTPException) return c.json({ error: error.message }, error.status)
  let cause: Error = error
  while (cause.cause instanceof Error && cause.cause !== cause) cause = cause.cause
  if (cause.message.includes('review_in_progress')) {
    return c.json({ error: '審査を実行中のため、内容を更新できません。審査完了後に再度お試しください。' }, 409)
  }
  if (cause.message.includes('review_submission_limit')) return c.json({
    error: '審査の提出上限に達しました。時間をおいてお試しください。',
    code: 'REVIEW_SUBMISSION_LIMIT',
    canOverrideReviewLimit: canOverrideReviewLimit(c),
  }, 429)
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
    c.header('Set-Cookie', registrationCookie(result.status === 'verified' ? result.token : '', c.var.requestOrigin.protocol === 'https:'))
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
  try {
    const response = await auth.handler(c.req.raw)
    if (response.ok && claim) {
      // The Better Auth response may have immutable headers.
      const result = new Response(response.body, response)
      result.headers.append('Set-Cookie', registrationCookie('', c.var.requestOrigin.protocol === 'https:'))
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
          text: `アカウントの復旧が完了し、新しいパスキーが登録されました。心当たりがない場合は、メールアカウントを保護したうえで、ザツバクのアカウント画面から身に覚えのないパスキーを削除してください。\n${c.var.requestOrigin.origin}/#account`,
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
  const ids = rows.slice(0, 30).map(post => post.id)
  const reviews = ids.length ? await c.env.DB.prepare(`
    SELECT r.post_id, json_object('state', r.state, 'reason', r.reason, 'payload', json(r.payload)) review
    FROM ai_reviews r JOIN posts p ON p.id = r.post_id
    WHERE r.post_id IN (${ids.map(() => '?').join(',')})
      AND r.kind = 'member' AND r.state != 'superseded'
      AND (r.version = p.content_version OR r.published_at IS NOT NULL)
      AND r.rowid = (
        SELECT latest.rowid FROM ai_reviews latest
        WHERE latest.post_id = r.post_id AND latest.kind = 'member' AND latest.state != 'superseded'
          AND (latest.version = p.content_version OR latest.published_at IS NOT NULL)
        ORDER BY latest.created_at DESC, latest.rowid DESC LIMIT 1
      )
  `).bind(...ids).all<{ post_id: string; review: string }>() : { results: [] }
  const reviewByPost = new Map(reviews.results.map(({ post_id, review }) => [post_id, JSON.parse(review)]))
  const items = rows.slice(0, 30).map(({ namedBites, anonymousBites, ...post }) => ({
    ...post, review: reviewByPost.get(post.id) ?? null, biteCounts: { named: namedBites, anonymous: anonymousBites },
  }))
  return c.json({ items, next: rows.length > 30 ? offset + 30 : null })
})


function enqueueMemberReview(c: RequestContext, userId: string, postId: string, reviewId: string, data: z.output<typeof postInput>, now: number) {
  const { title, body, category, tags, source } = data
  return c.env.DB.prepare(`
    INSERT INTO ai_reviews (id, post_id, version, kind, model, prompt_version, payload, created_at)
    SELECT ?, p.id, p.content_version, 'member', s.review_model, ?, ?, ?
    FROM posts p CROSS JOIN ai_settings s
    WHERE p.id = ? AND p.author_id = ? AND ${editablePost}
  `).bind(reviewId, reviewPromptVersion, JSON.stringify({ title, body, category, tags, source }), now, postId, userId)
}

app.post('/api/mine', async c => {
  const user = await identity(c, true)
  if (!(await enabled(c.env, 'member_posts'))) throw originError()
  const data = await input(c, postInput, '投稿内容を確認してください。必須項目、文字数、情報源URLを見直してください。')
  if (data.devReviewLimitOverride && (data.status !== 'public' || !canOverrideReviewLimit(c))) throw originError()
  validatePostText(c, data)
  const now = Date.now()
  const id = data.requestId ?? crypto.randomUUID()
  if (data.requestId) {
    const existing = await c.env.DB.prepare('SELECT author_id FROM posts WHERE id = ?').bind(id).first<{ author_id: string }>()
    if (existing?.author_id === user.id) return c.json({ id }, 201)
    if (existing) throw originError()
  }
  const titleFingerprint = await fingerprint(data.title)
  const write = [
    c.env.DB.prepare(`
      INSERT INTO posts (id, author_id, kind, status, title, body, category, tags, source, fingerprint, created_at, updated_at)
      VALUES (?, ?, 'member', 'draft', ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, user.id, data.title, data.body, data.category, JSON.stringify(data.tags),
      data.source, titleFingerprint, now, now),
    disclosureForUser(c.env.DB, c.req.raw, 'post_created', user.id, now, id),
  ]
  if (data.status === 'public') {
    if (data.devReviewLimitOverride) write.push(reviewLimitOverride(c, user.id, id, id, now))
    write.push(enqueueMemberReview(c, user.id, id, id, data, now))
  }
  await c.env.DB.batch(write)
  return c.json({ id }, 201)
})

app.put('/api/mine/:id', async c => {
  const user = await identity(c, true)
  if (!(await enabled(c.env, 'member_posts'))) throw originError()
  const id = parse(idSchema, c.req.param('id'))
  const data = await input(c, postInput, '投稿内容を確認してください。必須項目、文字数、情報源URLを見直してください。')
  if (data.devReviewLimitOverride && (data.status !== 'public' || !canOverrideReviewLimit(c))) throw originError()
  validatePostText(c, data)
  const now = Date.now()
  const disclosure = disclosureForPost(c.env.DB, c.req.raw, 'post_edited', user.id, id, now)
  if (data.status === 'public') {
    const reviewId = data.requestId ?? crypto.randomUUID()
    if (data.requestId && await c.env.DB.prepare(`
      SELECT 1 FROM ai_reviews r JOIN posts p ON p.id = r.post_id
      WHERE r.id = ? AND p.id = ? AND p.author_id = ? AND r.kind = 'member'
    `).bind(reviewId, id, user.id).first()) return c.json({ ok: true })
    const write = [
      disclosure,
      c.env.DB.prepare(`
        UPDATE ai_reviews SET state = 'superseded', finished_at = ? WHERE post_id = ? AND kind = 'member'
          AND state = 'queued' AND EXISTS (SELECT 1 FROM posts WHERE id = ? AND author_id = ? AND ${editablePost})
      `).bind(now, id, id, user.id),
    ]
    if (data.devReviewLimitOverride) write.push(reviewLimitOverride(c, user.id, id, reviewId, now))
    write.push(enqueueMemberReview(c, user.id, id, reviewId, data, now))
    const results = await c.env.DB.batch(write)
    const inserted = results[results.length - 1]
    if (!inserted.meta.changes) throw new HTTPException(409, { message: '公開制限中、または編集できない雑学です。' })
  } else {
    const current = await c.env.DB.prepare('SELECT status FROM posts WHERE id = ? AND author_id = ?').bind(id, user.id).first<string>('status')
    if (current === 'public') throw new HTTPException(409, { message: '公開中の雑学の編集は審査に提出してください。' })
    const [, updated] = await c.env.DB.batch([
      disclosureForPost(c.env.DB, c.req.raw, 'post_edited', user.id, id, now, 'draft'),
      c.env.DB.prepare(`
      UPDATE posts SET title = ?, body = ?, category = ?, tags = ?, source = ?, status = 'draft', fingerprint = ?, updated_at = ?
      WHERE id = ? AND author_id = ? AND ${editablePost} AND status = 'draft'
    `).bind(data.title, data.body, data.category, JSON.stringify(data.tags), data.source,
      await fingerprint(data.title), now, id, user.id)])
    if (!updated.meta.changes) throw new HTTPException(409, { message: '公開制限中、または編集できない雑学です。' })
  }
  return c.json({ ok: true })
})

app.delete('/api/mine/:id', async c => {
  const user = await identity(c, true)
  const id = parse(idSchema, c.req.param('id'))
  const now = Date.now()
  const [, updated] = await c.env.DB.batch([
    disclosureForPost(c.env.DB, c.req.raw, 'post_deleted', user.id, id, now),
    c.env.DB.prepare(`UPDATE posts SET status = ?, updated_at = ? WHERE id = ? AND author_id = ? AND ${deletablePost}`)
      .bind('deleted', now, id, user.id),
  ])
  if (!updated.meta.changes) {
    const deleted = await c.env.DB.prepare("SELECT 1 FROM posts WHERE id = ? AND author_id = ? AND status = 'deleted'")
      .bind(id, user.id).first()
    if (!deleted) throw new HTTPException(409, { message: 'この雑学を削除できません。' })
  }
  return c.json({ ok: true })
})

app.post('/api/posts/:id/report', async c => {
  const user = await identity(c, true)
  if (Date.now() - user.createdAt.getTime() < reportMinAge) {
    throw new HTTPException(403, { message: '通報はアカウント登録から24時間後に利用できます。' })
  }
  const { reason, token } = await input(c, z.object({ reason: z.enum(Object.keys(reportReasons)), token: z.string().max(2048) }))
  await verifyTurnstile(c, token, 'report')
  const id = crypto.randomUUID()
  await db(c).insert(reports).values({ id, userId: user.id,
    postId: parse(idSchema, c.req.param('id')), reason, createdAt: Date.now() })
  await notifySubmission(c.env, id, 'report')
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
  if (!localDummyResponse && (result.hostname !== c.var.requestOrigin.hostname || result.action !== action)) throw originError()
}

app.post('/api/rights', async c => {
  const data = await input(c, z.object({
    postLink: z.url().max(400), email: z.email().max(254), details: z.string().trim().min(10).max(1500), token: z.string().max(2048),
  }))
  const link = new URL(data.postLink)
  if (link.origin !== c.var.requestOrigin.origin || link.username || link.password ||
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

app.get('/api/admin/ai', async c => {
  await requireAdmin(c)
  const day = utcDay()
  const [config, counts, usage] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT daily_count, generation_model, review_model FROM ai_settings WHERE id = 1'),
    c.env.DB.prepare(`
      SELECT (SELECT count(*) FROM ai_generations WHERE day = ?1) attempts,
        (SELECT count(*) FROM ai_generations WHERE day = ?1 AND state = 'generated') generated,
        (SELECT count(*) FROM ai_reviews WHERE published_at >= ?2) published,
        (SELECT count(*) FROM ai_reviews WHERE decision = 'rejected' AND finished_at >= ?2) rejected,
        (SELECT count(*) FROM ai_reviews WHERE state IN ('queued','running')) pending,
        (SELECT count(*) FROM ai_reviews WHERE state = 'failed' AND finished_at >= ?2) errors
    `).bind(day, day * dayMs),
    c.env.DB.prepare(`SELECT count(*) calls, coalesce(sum(neurons),0) neurons FROM ai_usage WHERE day = ? AND kind != 'provider_budget'`).bind(day),
  ])
  return c.json({
    config: config.results[0], counts: counts.results[0], usage: usage.results[0],
    models: selectableModels,
    candidates: { generation: candidateModels, review: candidateModels },
  })
})

app.post('/api/admin/ai/probe', async c => {
  await requireAdmin(c)
  const { model, purpose } = await input(c, z.strictObject({
    model: modelSchema,
    purpose: z.enum(['generation', 'review']),
  }))
  return c.json({ result: await probeModel(c.env, model, purpose) })
})

app.post('/api/admin/ai', async c => {
  const admin = await requireAdmin(c)
  const { config } = await input(c, z.strictObject({
    action: z.literal('save'),
    config: z.strictObject({
      daily_count: z.number().int().min(0).max(24),
      generation_model: modelSchema,
      review_model: modelSchema,
    }),
  }))
  if (!selectableModels.generation.some(model => model === config.generation_model)
    || !selectableModels.review.some(model => model === config.review_model)) {
    throw new HTTPException(409, { message: '選択できないモデルが含まれています。' })
  }
  await c.env.DB.batch([
    c.env.DB.prepare(`
      UPDATE ai_settings
      SET daily_count = ?, generation_model = ?, review_model = ?
      WHERE id = 1
    `).bind(config.daily_count, config.generation_model, config.review_model),
    c.env.DB.prepare('INSERT INTO audit VALUES (?, ?, ?, ?, ?)').bind(
      crypto.randomUUID(), admin.id, 'ai_setting:config', JSON.stringify(config), Date.now()),
  ])
  return c.json({ ok: true })
})

app.post('/api/admin/ai/run', async c => {
  const admin = await requireAdmin(c)
  const { task } = await input(c, z.object({ task: z.enum(['generation', 'review']) }))
  if (!c.env.AI || !c.env.ARTICLE_GENERATION || !c.env.ARTICLE_REVIEW) {
    throw new HTTPException(503, { message: 'AIまたはWorkflowに接続できません。' })
  }
  const now = Date.now()
  if (await providerLimitReached(c.env, now)) {
    throw new HTTPException(429, { message: 'Cloudflareの本日のAI使用量上限に達しました。' })
  }
  if (task === 'generation') {
    const id = await generateOnDemand(c.env, now, admin.id)
    if (!id) throw new HTTPException(409, { message: '生成枠がないか、処理中の生成・優先審査があります。' })
    return c.json({ id }, 202)
  }
  const count = await dispatchReviews(c.env, now)
  if (!count) throw new HTTPException(409, { message: '今すぐ開始できる審査はありません。待機中の審査は実行枠が空き次第処理されます。' })
  return c.json({ count }, 202)
})

app.get('/api/admin', async c => {
  await requireAdmin(c)
  const section = parse(z.enum(adminSections).optional(), c.req.query('section'))
  const offset = parse(z.coerce.number().int().min(0).max(100_000), c.req.query('offset') || '0')
  const kind = parse(z.enum(['all', 'ai', 'member', 'official']), c.req.query('kind') || 'all')
  const state = parse(z.enum(['all', 'publication_all', 'review_all', 'generation_all',
    'draft', 'public', 'hidden', 'report_hidden', 'report_scheduled', 'deleted', 'queued', 'running',
    'approved', 'rejected', 'held', 'failed', 'generation_queued', 'generation_running',
    'generation_failed', 'generation_skipped', 'generation_generated']), c.req.query('state') || 'all')
  const reportHandling = parse(z.enum(['all', 'needs_review', 'reviewed', 'accepted', 'rejected', 'unknown']),
    c.req.query('reportHandling') || 'all')
  const reportPostState = parse(z.enum(['all', 'public', 'hidden', 'report_hidden', 'report_scheduled', 'deleted', 'missing']),
    c.req.query('reportState') || 'all')
  const sort = parse(z.enum(['updated', 'newest', 'oldest']), c.req.query('sort') || 'updated')
  const articleOffset = parse(z.coerce.number().int().min(0).max(100_000), section === 'content' ? offset : c.req.query('articleOffset') || '0')
  const submissionHandling = z.enum(['all', 'open', 'completed'])
  const claimHandling = parse(submissionHandling, c.req.query('claimHandling') || 'all')
  const inquiryHandling = parse(submissionHandling, c.req.query('inquiryHandling') || 'all')
  const order = { updated: 'activity_at DESC', newest: 'created_at DESC', oldest: 'created_at ASC' }[sort]
  const now = Date.now()
  const queries = {
    posts: c.env.DB.prepare(`
      WITH articles AS (
        SELECT p.id, p.title, p.body, p.source, p.kind, p.author_id, p.hide_at,
          CASE
            WHEN p.status = 'hidden' AND p.hidden_reason = 'report_timeout' THEN 'report_hidden'
            WHEN p.status = 'public' AND p.hide_at <= ?1 THEN 'report_hidden'
            ELSE p.status
          END AS status,
          CASE WHEN p.status = 'public' AND p.hide_at > ?1 THEN 'report_scheduled' END AS report_schedule_state,
          (p.kind = 'official' OR p.reviewed_version = p.content_version) AS can_publish,
          r.id IS NOT NULL AS has_review, r.state AS review_state, r.reason AS review_reason,
          r.error AS review_error, r.model AS review_model, g.model AS generation_model, g.error AS generation_error,
          g.state AS generation_state, p.created_at,
          max(p.updated_at, coalesce(r.finished_at,r.created_at,0), coalesce(g.created_at,0)) AS activity_at,
          1 AS has_article,
          CASE WHEN r.kind = 'member' AND r.version = p.content_version THEN json_extract(r.payload, '$.title') END AS review_title,
          CASE WHEN r.kind = 'member' AND r.version = p.content_version THEN json_extract(r.payload, '$.body') END AS review_body,
          CASE WHEN r.kind = 'member' AND r.version = p.content_version THEN json_extract(r.payload, '$.source') END AS review_source,
          p.category, p.tags,
          CASE WHEN r.kind = 'member' AND r.version = p.content_version THEN json_extract(r.payload, '$.category') END AS review_category,
          CASE WHEN r.kind = 'member' AND r.version = p.content_version THEN json_extract(r.payload, '$.tags') END AS review_tags
        FROM posts p
        LEFT JOIN ai_reviews r ON r.id = (
          SELECT id FROM ai_reviews WHERE post_id = p.id AND state != 'superseded'
          ORDER BY (state IN ('queued', 'running')) DESC, created_at DESC, id DESC LIMIT 1
        )
        LEFT JOIN ai_generations g ON g.post_id = p.id
        WHERE ?2 = 'all' OR p.kind = ?2
        UNION ALL
        SELECT g.id, '', '', '', 'ai', NULL, NULL, 'generation_' || g.state, NULL,
          0, 0, NULL, NULL, NULL, NULL, g.model, g.error, g.state, g.created_at, g.created_at, 0, NULL, NULL, NULL,
          '', '[]', NULL, NULL
        FROM ai_generations g
        WHERE ?2 IN ('all', 'ai') AND g.post_id IS NULL
      )
      SELECT * FROM articles WHERE ?3 = 'all'
        OR status = ?3 OR report_schedule_state = ?3 OR review_state = ?3 OR 'generation_' || generation_state = ?3
        OR (?3 = 'publication_all' AND (status IN ('draft', 'public', 'hidden', 'report_hidden', 'deleted')
          OR report_schedule_state = 'report_scheduled'))
        OR (?3 = 'review_all' AND review_state IN ('queued', 'running', 'approved', 'rejected', 'held', 'failed'))
        OR (?3 = 'generation_all' AND generation_state IN ('queued', 'running', 'failed', 'skipped', 'generated'))
      ORDER BY ${order}, id LIMIT 31 OFFSET ?4
    `).bind(now, kind, state, articleOffset),
    reports: c.env.DB.prepare(`
      SELECT r.id, r.post_id, r.reason, r.active, r.resolution, r.resolved_at,
        r.created_at, r.notified_at, r.notification_attempts,
        p.title AS post_title, p.body AS post_body, p.kind AS post_kind,
        CASE
          WHEN p.status = 'hidden' AND p.hidden_reason = 'report_timeout' THEN 'report_hidden'
          WHEN p.status = 'public' AND p.hide_at <= ? THEN 'report_hidden'
          ELSE p.status
        END AS post_status,
        p.author_id, p.category AS post_category, p.tags AS post_tags, p.source AS post_source,
        p.hide_at AS post_hide_at,
        (p.kind = 'official' OR p.reviewed_version = p.content_version)
          AND (p.source != '' OR p.kind = 'ai') AND p.body != ''
          AND (p.kind != 'member' OR p.author_id IS NOT NULL) AS post_can_publish,
        (SELECT count(*) FROM reports active_reports WHERE active_reports.post_id = p.id AND active_reports.active = 1)
          AS active_report_count
      FROM reports r LEFT JOIN posts p ON p.id = r.post_id
      WHERE (?3 = 'all' OR (?3 = 'needs_review' AND r.active = 1) OR (?3 = 'reviewed' AND r.active = 0)
        OR (?3 = 'accepted' AND r.active = 0 AND r.resolution = 'accepted')
        OR (?3 = 'rejected' AND r.active = 0 AND r.resolution = 'rejected')
        OR (?3 = 'unknown' AND r.active = 0 AND r.resolution IS NULL))
        AND (?4 = 'all'
          OR (?4 = 'missing' AND p.id IS NULL)
          OR (?4 = 'report_hidden' AND (
            (p.status = 'hidden' AND p.hidden_reason = 'report_timeout')
            OR (p.status = 'public' AND p.hide_at <= ?1)))
          OR (?4 = 'report_scheduled' AND p.status = 'public' AND p.hide_at > ?1)
          OR (?4 = 'hidden' AND p.status = 'hidden' AND p.hidden_reason != 'report_timeout')
          OR (?4 = 'public' AND p.status = 'public' AND (p.hide_at IS NULL OR p.hide_at > ?1))
          OR (?4 = 'deleted' AND p.status = 'deleted'))
      ORDER BY r.created_at DESC, r.id LIMIT 31 OFFSET ?
    `).bind(now, offset, reportHandling, reportPostState, offset),
    claims: c.env.DB.prepare(`
      SELECT id, post_link, email, details, created_at, completed_at, notified_at, notification_attempts FROM rights_claims
      WHERE ?1 = 'all' OR (?1 = 'open' AND completed_at IS NULL) OR (?1 = 'completed' AND completed_at IS NOT NULL)
      ORDER BY created_at DESC, id LIMIT 31 OFFSET ?2
    `).bind(claimHandling, offset),
    settings: c.env.DB.prepare('SELECT name, value FROM settings'),
    inquiries: c.env.DB.prepare(`
      SELECT id, email, subject, body, created_at, completed_at, notified_at, notification_attempts FROM inquiries
      WHERE ?1 = 'all' OR (?1 = 'open' AND completed_at IS NULL) OR (?1 = 'completed' AND completed_at IS NOT NULL)
      ORDER BY created_at DESC, id LIMIT 31 OFFSET ?2
    `).bind(inquiryHandling, offset),
    authors: c.env.DB.prepare('SELECT author_id FROM posts WHERE author_id IS NOT NULL GROUP BY author_id ORDER BY max(created_at) DESC, author_id LIMIT 30'),
    pendingCounts: c.env.DB.prepare(`
      SELECT (SELECT count(*) FROM reports WHERE active = 1) AS reports,
        (SELECT count(*) FROM rights_claims WHERE completed_at IS NULL) AS claims,
        (SELECT count(*) FROM inquiries WHERE completed_at IS NULL) AS inquiries
    `),
  }
  const selected = {
    content: 'posts', reports: 'reports', claims: 'claims',
    inquiries: 'inquiries', accounts: 'authors', settings: 'settings',
  } as const
  const keys: (keyof typeof queries)[] = section ? [selected[section]] : ['posts', 'reports', 'claims', 'settings', 'inquiries']
  if (section) keys.push('pendingCounts')
  const results = await c.env.DB.batch(keys.map(key => queries[key]))
  const rows = (key: keyof typeof queries) => results[keys.indexOf(key)]?.results ?? []
  const allPosts = rows('posts'), allReports = rows('reports'), claims = rows('claims'), inquiries = rows('inquiries')
  return c.json({ posts: allPosts.slice(0, 30), reports: allReports.slice(0, 30), claims: claims.slice(0, 30), settings: rows('settings'), inquiries: inquiries.slice(0, 30), authors: rows('authors'),
    pendingCounts: rows('pendingCounts')[0],
    articleNext: allPosts.length > 30 ? articleOffset + 30 : null,
    next: Math.max(section === 'content' ? allPosts.length : 0, allReports.length, claims.length, inquiries.length) > 30 ? offset + 30 : null })
})

app.post('/api/admin', async c => {
  const admin = await requireAdmin(c)
  const data = await input(c, z.discriminatedUnion('action', [
    z.object({ action: z.enum(['hide', 'hide_report', 'reopen_report', 'republish_report', 'publish', 'delete', 'dismiss', 'close_claim', 'reopen_claim', 'complete_inquiry', 'reopen_inquiry', 'delete_inquiry']), id: idSchema }),
    z.object({ action: z.enum(['suspend', 'restore']), id: z.string().min(1).max(128) }),
    z.object({ action: z.literal('switch'), id: z.enum(['member_posts', 'registrations', 'ai']), value: z.boolean() }),
  ]))
  const now = Date.now()
  const prepare = (statement: string, ...values: unknown[]) => c.env.DB.prepare(statement).bind(...values)
  let changes: D1PreparedStatement[]
  switch (data.action) {
    case 'hide_report': {
      const [, , resolved] = await c.env.DB.batch([
        prepare(`INSERT INTO audit SELECT ?, ?, 'hide_report', ?, ?
          WHERE EXISTS (SELECT 1 FROM reports r JOIN posts p ON p.id = r.post_id
            WHERE r.id = ? AND r.active = 1 AND p.status != 'deleted')`,
        crypto.randomUUID(), admin.id, data.id, now, data.id),
        prepare(`UPDATE posts SET status = 'hidden', hidden_reason = 'admin', updated_at = ?,
          moderation_reason = '通報を受けて管理者が非公開'
          WHERE id = (SELECT post_id FROM reports WHERE id = ? AND active = 1) AND status != 'deleted'`,
        now, data.id),
        prepare(`UPDATE reports SET active = 0, resolution = 'accepted', resolved_at = ? WHERE id = ? AND active = 1
          AND EXISTS (SELECT 1 FROM posts WHERE posts.id = reports.post_id
            AND posts.status = 'hidden' AND posts.hidden_reason = 'admin')`, now, data.id),
      ])
      if (!resolved.meta.changes) throw new HTTPException(404, { message: '対象が見つからないか、操作できません。' })
      return c.json({ ok: true })
    }
    case 'reopen_report': {
      const [, reopened] = await c.env.DB.batch([
        prepare(`INSERT INTO audit SELECT ?, ?, 'reopen_report', ?, ?
          WHERE EXISTS (SELECT 1 FROM reports WHERE id = ? AND active = 0)`,
        crypto.randomUUID(), admin.id, data.id, now, data.id),
        prepare('UPDATE reports SET active = 1, resolution = NULL, resolved_at = NULL WHERE id = ? AND active = 0', data.id),
      ])
      if (!reopened.meta.changes) throw new HTTPException(404, { message: '対象が見つからないか、操作できません。' })
      return c.json({ ok: true })
    }
    case 'republish_report': {
      const report = await c.env.DB.prepare(`
        SELECT p.id FROM reports r JOIN posts p ON p.id = r.post_id
        WHERE r.id = ? AND r.active = 0 AND p.status != 'deleted'
          AND (p.kind = 'official' OR p.reviewed_version = p.content_version)
          AND (p.source != '' OR p.kind = 'ai') AND p.body != ''
          AND (p.kind != 'member' OR p.author_id IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM reports WHERE post_id = p.id AND active = 1)
      `).bind(data.id).first<{ id: string }>()
      if (!report) throw new HTTPException(409, { message: '対応済みの通報がなく、公開可能な投稿のみ再公開できます。' })
      const [, published, rejected] = await c.env.DB.batch([
        prepare(`INSERT INTO audit SELECT ?, ?, 'republish_report', ?, ?
          WHERE EXISTS (SELECT 1 FROM reports WHERE id = ? AND active = 0)`,
        crypto.randomUUID(), admin.id, data.id, now, data.id),
        prepare(`UPDATE posts SET status = 'public', hidden_reason = NULL, updated_at = ?,
          hide_at = NULL, moderation_reason = NULL
          WHERE id = ? AND status != 'deleted'
            AND (kind = 'official' OR reviewed_version = content_version)
            AND (source != '' OR kind = 'ai') AND body != ''
            AND (kind != 'member' OR author_id IS NOT NULL)
            AND NOT EXISTS (SELECT 1 FROM reports WHERE post_id = posts.id AND active = 1)`,
        now, report.id),
        prepare(`UPDATE reports SET resolution = 'rejected', resolved_at = ?
          WHERE id = ? AND active = 0
            AND EXISTS (SELECT 1 FROM posts WHERE id = reports.post_id AND status = 'public' AND hide_at IS NULL)`,
        now, data.id),
      ])
      if (!published.meta.changes || !rejected.meta.changes) {
        throw new HTTPException(409, { message: '投稿を再公開できません。通報状態を更新して再試行してください。' })
      }
      return c.json({ ok: true })
    }
    case 'hide':
      changes = [prepare("UPDATE posts SET status = 'hidden', hidden_reason = 'admin', updated_at = ?, moderation_reason = '管理者による非公開' WHERE id = ? AND status != 'deleted'",
        now, data.id)]
      break
    case 'delete':
      changes = [prepare("UPDATE posts SET status = 'deleted', hidden_reason = NULL, updated_at = ?, moderation_reason = '管理者による削除' WHERE id = ? AND status != 'deleted'",
        now, data.id)]
      break
    case 'publish': {
      const reviewed = await c.env.DB.prepare("SELECT 1 FROM posts WHERE id = ? AND (kind = 'official' OR reviewed_version = content_version)").bind(data.id).first()
      if (!reviewed) {
        const [, queued] = await c.env.DB.batch([
          prepare(`INSERT INTO audit SELECT ?, ?, 'queue_ai_draft', id, ? FROM posts
            WHERE id = ? AND kind = 'ai' AND status = 'draft'
              AND NOT EXISTS (SELECT 1 FROM ai_reviews WHERE post_id = posts.id)`, crypto.randomUUID(), admin.id, now, data.id),
          prepare(`INSERT INTO ai_reviews(id,post_id,version,kind,model,prompt_version,payload,created_at)
            SELECT ?,p.id,p.content_version,'ai',s.review_model,?,
              json_object('title',p.title,'body',p.body,'category',p.category,'tags',json(p.tags),'source',p.source), ?
            FROM posts p CROSS JOIN ai_settings s WHERE p.id = ? AND p.kind = 'ai' AND p.status = 'draft'
              AND NOT EXISTS (SELECT 1 FROM ai_reviews WHERE post_id = p.id)`,
          crypto.randomUUID(), reviewPromptVersion, now, data.id),
        ])
        if (queued.meta.changes) return c.json({ ok: true })
        throw new HTTPException(409, { message: '審査に合格した版のみ公開できます。' })
      }
      changes = [
        prepare("UPDATE posts SET status = 'public', hidden_reason = NULL, updated_at = ?, hide_at = NULL, moderation_reason = NULL WHERE id = ? AND status != 'deleted' AND (kind = 'official' OR reviewed_version = content_version) AND (source != '' OR kind = 'ai') AND body != '' AND (kind != 'member' OR author_id IS NOT NULL)", now, data.id),
        prepare("UPDATE reports SET active = 0, resolution = 'rejected', resolved_at = ? WHERE post_id = ? AND active = 1 AND EXISTS (SELECT 1 FROM posts WHERE id = ? AND status = 'public' AND hide_at IS NULL AND (kind = 'official' OR reviewed_version = content_version))", now, data.id, data.id),
      ]
      break
    }
    case 'dismiss': {
      // Check and record the transition in the same transaction as the update.
      const [, updated] = await c.env.DB.batch([
        prepare('INSERT INTO audit SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM reports WHERE id = ? AND active = 1)',
          crypto.randomUUID(), admin.id, data.action, data.id, now, data.id),
        prepare("UPDATE reports SET active = 0, resolution = 'rejected', resolved_at = ? WHERE id = ? AND active = 1", now, data.id),
        prepare(`UPDATE posts SET
            status = CASE WHEN hidden_reason = 'report_timeout' THEN 'public' ELSE status END,
            hidden_reason = CASE WHEN hidden_reason = 'report_timeout' THEN NULL ELSE hidden_reason END,
            hide_at = NULL, moderation_reason = NULL, updated_at = ?
          WHERE id = (SELECT post_id FROM reports WHERE id = ?)
            AND NOT EXISTS (SELECT 1 FROM reports WHERE post_id = posts.id AND active = 1)
            AND (hidden_reason = 'report_timeout'
              OR (status = 'public' AND hide_at IS NOT NULL AND moderation_reason IN (
                '個人情報・プライバシー侵害の通報', '著作権侵害の通報', '誹謗中傷の通報', '利用者からの通報'
              )))`, now, data.id),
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
    case 'reopen_claim': {
      const completing = data.action === 'close_claim'
      const condition = completing ? 'completed_at IS NULL' : 'completed_at IS NOT NULL'
      const [, updated] = await c.env.DB.batch([
        prepare(`INSERT INTO audit SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM rights_claims WHERE id = ? AND ${condition})`,
          crypto.randomUUID(), admin.id, data.action, data.id, now, data.id),
        prepare(`UPDATE rights_claims SET completed_at = ? WHERE id = ? AND ${condition}`,
          completing ? now : null, data.id),
      ])
      if (!updated.meta.changes) throw new HTTPException(404, { message: '対象が見つからないか、操作できません。' })
      return c.json({ ok: true })
    }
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

async function hideDueReportedPosts(env: Bindings, now: number) {
  await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO audit (id, actor_id, action, target, created_at)
      SELECT lower(hex(randomblob(16))), NULL, 'report_auto_hide', id, ?
      FROM posts WHERE status = 'public' AND hide_at IS NOT NULL AND hide_at <= ?
    `).bind(now, now),
    env.DB.prepare(`
      UPDATE posts SET status = 'hidden', hidden_reason = 'report_timeout', updated_at = ?
      WHERE status = 'public' AND hide_at IS NOT NULL AND hide_at <= ?
    `).bind(now, now),
  ])
}

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Bindings) {
    if (event.cron === '*/15 * * * *') {
      await cleanRegistration(env)
      await maintainInquiries(env)
    }
    if (event.cron === '* * * * *') {
      if (Date.now() - event.scheduledTime > 2 * 60_000) return
      if (Math.floor(event.scheduledTime / 60_000) % 15 === 0) {
        await cleanRegistration(env)
        await maintainInquiries(env)
      }
      await hideDueReportedPosts(env, event.scheduledTime)
      await editorialTick(env, event.scheduledTime)
    }
  },
}
