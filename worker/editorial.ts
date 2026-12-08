import { categories } from '../src/content'
import { generationPromptVersion, dayMs, reserveAI, utcDay, generateArticle, reviewArticle, article, modelError, stopAIForToday } from './ai-models'
import { reviewPromptVersion } from './moderation-policy'
import type { Bindings } from './auth'
import { fingerprint } from './fingerprint'

export const aiAuthor = 'zatubaku-ai-system'
export type Job = { id: string }
type Review = Job & { post_id: string; version: number; model: string; kind: 'report' | 'member' | 'ai' }
type Generation = Job & { model: string; review_model: string; slot: number }
const lease = 15 * 60_000

// A queued database row is the durable handoff. Cron retries an unconfirmed
// dispatch after its lease; a Workflow must claim the row before calling AI.
export async function editorialTick(env: Bindings, now: number) {
  if (!env.AI || !env.ARTICLE_REVIEW || !env.ARTICLE_GENERATION) return
  const database = env.DB
  await database.batch([
    database.prepare("UPDATE ai_reviews SET state = 'failed', error = 'workflow_timeout', finished_at = ? WHERE state = 'running' AND dispatch_at <= ?")
      .bind(now, now - lease),
    database.prepare("UPDATE ai_generations SET state = 'failed', error = 'workflow_timeout' WHERE state IN ('queued', 'running') AND day < ?")
      .bind(utcDay(now)),
    database.prepare("UPDATE ai_generations SET state = 'failed', error = 'workflow_timeout' WHERE state = 'running' AND dispatch_at <= ?")
      .bind(now - lease),
  ])

  if (await providerLimitReached(env, now)) return
  await dispatchReviews(env, now)
  if (await dispatchGeneration(env, now)) return

  const settings = await database.prepare(`
    SELECT daily_count, generation_model, review_model FROM ai_settings
    WHERE coalesce((SELECT value FROM settings WHERE name = 'ai'), 0) = 1
  `).first<{ daily_count: number; generation_model: string; review_model: string }>()
  if (!settings?.daily_count) return
  const day = utcDay(now)
  const interval = dayMs / settings.daily_count
  const slot = Math.floor((now % dayMs) / interval)
  // Deterministic daily jitter of up to 10% of the interval. Missed slots are
  // not replayed, and a settings change cannot cause a burst.
  const jitter = (Math.imul(day + slot, 2654435761) >>> 0) / 2 ** 32 * interval * 0.1
  if (now % dayMs < slot * interval + jitter) return
  await database.prepare(`
    INSERT OR IGNORE INTO ai_generations (id, day, slot, model, review_model, prompt_version, created_at)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 FROM ai_settings
    WHERE daily_count = ?8 AND generation_model = ?4 AND review_model = ?5
      AND coalesce((SELECT value FROM settings WHERE name = 'ai'), 0) = 1
      AND (SELECT count(*) FROM ai_generations WHERE day = ?2) < daily_count
      AND NOT EXISTS (SELECT 1 FROM ai_generations WHERE created_at > ?9 OR (day = ?2 AND slot < 0 AND state IN ('queued', 'running')))
      AND NOT EXISTS (SELECT 1 FROM ai_reviews WHERE state IN ('queued', 'running') AND kind != 'ai')
      AND coalesce((SELECT sum(neurons) FROM ai_usage WHERE day = ?2), 0) <= 3380
  `).bind(crypto.randomUUID(), day, slot, settings.generation_model, settings.review_model,
    generationPromptVersion, now, settings.daily_count, now - interval * 0.8).run()

  await dispatchGeneration(env, now, slot)
}

export async function providerLimitReached(env: Bindings, now: number) {
  return Boolean(await env.DB.prepare('SELECT 1 FROM ai_usage WHERE id = ?')
    .bind(`provider-budget-${utcDay(now)}`).first())
}

export async function dispatchReviews(env: Bindings, now: number) {
  if (!env.AI || !env.ARTICLE_REVIEW || await providerLimitReached(env, now)) return 0
  const database = env.DB
  const tick = Math.floor(now / 300_000)
  const gate = await database.prepare(`
    INSERT OR IGNORE INTO ai_review_ticks (slot)
    SELECT ?1 WHERE EXISTS (SELECT 1 FROM ai_reviews WHERE state = 'queued' AND dispatch_at <= ?2)
    RETURNING slot
  `).bind(tick, now - lease).first()
  if (!gate) return 0
  await database.prepare('DELETE FROM ai_review_ticks WHERE slot < ?').bind(tick - 288).run()
  const reviews = await database.prepare(`
    UPDATE ai_reviews SET dispatch_at = ?1
    WHERE id IN (
      SELECT id FROM ai_reviews WHERE state = 'queued' AND dispatch_at <= ?2
      ORDER BY CASE kind WHEN 'report' THEN 0 WHEN 'member' THEN 1 ELSE 2 END, created_at, id LIMIT 2
    ) RETURNING id
  `).bind(now, now - lease).all<Job>()
  for (const { id } of reviews.results) await env.ARTICLE_REVIEW.create({ id: `${id}-${now}`, params: { id } })
  return reviews.results.length
}

async function dispatchGeneration(env: Bindings, now: number, slot?: number, id?: string) {
  const generation = await env.DB.prepare(`
    UPDATE ai_generations SET dispatch_at = ?1 WHERE id = (
      SELECT id FROM ai_generations WHERE state = 'queued' AND day = ?2
        AND (?3 IS NULL AND slot < 0 OR slot = ?3) AND (?4 IS NULL OR id = ?4)
        AND dispatch_at <= ?5
      ORDER BY created_at, id LIMIT 1
    ) RETURNING id
  `).bind(now, utcDay(now), slot ?? null, id ?? null, now - lease).first<Job>()
  if (generation) await env.ARTICLE_GENERATION!.create({ id: `${generation.id}-${now}`, params: generation })
  return generation
}

export async function generateOnDemand(env: Bindings, now: number, adminId: string) {
  const db = env.DB
  const id = crypto.randomUUID()
  const [result] = await db.batch([
    db.prepare(`
      INSERT INTO ai_generations (id, day, slot, model, review_model, prompt_version, created_at)
      SELECT ?1, ?2, -1 - (SELECT count(*) FROM ai_generations WHERE day = ?2),
        generation_model, review_model, ?3, ?4 FROM ai_settings
      WHERE (SELECT count(*) FROM ai_generations WHERE day = ?2) < daily_count
        AND NOT EXISTS (SELECT 1 FROM ai_generations WHERE day = ?2 AND state IN ('queued', 'running'))
        AND NOT EXISTS (SELECT 1 FROM ai_reviews WHERE state IN ('queued', 'running') AND kind != 'ai')
        AND NOT EXISTS (SELECT 1 FROM ai_usage WHERE id = ?5)
        AND coalesce((SELECT sum(neurons) FROM ai_usage WHERE day = ?2), 0) <= 3380
    `).bind(id, utcDay(now), generationPromptVersion, now, `provider-budget-${utcDay(now)}`),
    db.prepare("INSERT INTO audit SELECT ?, ?, 'ai_generate_now', id, ? FROM ai_generations WHERE id = ?")
      .bind(crypto.randomUUID(), adminId, now, id),
  ])
  if (!result.meta.changes) return null
  // Cron can dispatch this durable reservation if Workflow creation fails.
  await dispatchGeneration(env, now, undefined, id).catch(() => console.warn('Manual AI generation dispatch delayed'))
  return id
}

export async function runGeneration(env: Bindings, id: string) {
  const db = env.DB
  const job = await db.prepare(`
    UPDATE ai_generations SET state = 'running', dispatch_at = ? WHERE id = ? AND state = 'queued'
    RETURNING id, model, review_model, slot
  `).bind(Date.now(), id).first<Generation>()
  if (!job) return
  try {
    const enabled = await db.prepare("SELECT value FROM settings WHERE name = 'ai'").first<number>('value')
    if ((!enabled && job.slot >= 0) || !await reserveAI(env, id, job.model, 'generation')) {
      await db.prepare("UPDATE ai_generations SET state = 'skipped', error = 'disabled_or_budget' WHERE id = ? AND state = 'running'").bind(id).run()
      return
    }
    const generated = await generateArticle(env, job.model, `題材の手掛かり: ${id}。カテゴリ候補: ${categories[parseInt(id.slice(0, 4), 16) % categories.length]}`)
    const now = Date.now()
    const titleKey = await fingerprint(generated.title)
    await db.batch([
      db.prepare(`
        INSERT INTO posts(id,author_id,kind,status,title,body,category,tags,source,fingerprint,created_at,updated_at)
        SELECT ?1, ?2, 'ai', 'draft', ?3, ?4, ?5, ?6, '', ?7, ?8, ?8
        WHERE EXISTS (SELECT 1 FROM ai_generations WHERE id = ?1 AND state = 'running')
      `).bind(id, aiAuthor, generated.title, generated.body, generated.category, JSON.stringify(generated.tags), titleKey, now),
      db.prepare(`
        INSERT INTO ai_reviews(id,post_id,version,kind,model,prompt_version,payload,created_at)
        SELECT ?1,id,content_version,'ai',?2,?3,?4,?5 FROM posts WHERE id = ?6
      `).bind(crypto.randomUUID(), job.review_model, reviewPromptVersion, JSON.stringify({ ...generated, source: '' }), now, id),
      db.prepare("UPDATE ai_generations SET state = 'generated', post_id = ?1 WHERE id = ?1 AND state = 'running' AND EXISTS (SELECT 1 FROM posts WHERE id = ?1)").bind(id),
    ])
  } catch (error) {
    const code = modelError(error)
    if (code === 'provider_budget') await stopAIForToday(env)
    await db.prepare("UPDATE ai_generations SET state = 'failed', error = ? WHERE id = ? AND state = 'running'").bind(code, id).run()
  }
}

export async function claimReview(env: Bindings, id: string) {
  return env.DB.prepare("UPDATE ai_reviews SET state = 'running', dispatch_at = ? WHERE id = ? AND state = 'queued' RETURNING id,post_id,version,model,kind")
    .bind(Date.now(), id).first<Review>()
}

export async function reviewAttempt(env: Bindings, job: Review, attempt: number) {
  const payload = await env.DB.prepare("SELECT payload FROM ai_reviews WHERE id = ? AND state = 'running'")
    .bind(job.id).first<string>('payload')
  if (!payload) return 'obsolete' as const
  const reservation = `${job.id}-${attempt}`
  if (await env.DB.prepare('SELECT 1 FROM ai_usage WHERE id = ?').bind(reservation).first()) return 'error' as const
  if (!await reserveAI(env, reservation, job.model, job.kind)) return 'deferred' as const
  try {
    return await reviewArticle(env, job.model, payload)
  } catch (error) {
    const code = modelError(error)
    if (code === 'provider_budget') {
      await stopAIForToday(env)
      // This was a quota rejection, not an inference. Make the attempt
      // available after the next reset while preserving other successful reservations.
      await env.DB.prepare('DELETE FROM ai_usage WHERE id = ?').bind(reservation).run()
      return 'deferred' as const
    }
    return code === 'model_unavailable' ? 'model_unavailable' as const : 'error' as const
  }
}

export async function finishReview(env: Bindings, job: Review, result: Awaited<ReturnType<typeof reviewAttempt>>) {
  const db = env.DB
  const now = Date.now()
  if (result === 'obsolete') return
  if (result === 'deferred') {
    await db.prepare("UPDATE ai_reviews SET state = 'queued', dispatch_at = ? WHERE id = ? AND state = 'running'")
      .bind((utcDay(now) + 1) * dayMs - lease, job.id).run()
    return
  }
  if (result === 'error' || result === 'model_unavailable') {
    await db.prepare("UPDATE ai_reviews SET state = 'failed', error = ?, finished_at = ? WHERE id = ? AND state = 'running'")
      .bind(result === 'error' ? 'review_failed' : result, now, job.id).run()
    return
  }
  const state = result.decision === 'uncertain' ? 'held' : result.decision
  const record = db.prepare(`
    UPDATE ai_reviews SET state = ?, decision = ?, categories = ?, reason = ?, finished_at = ?
    WHERE id = ? AND state = 'running'
  `).bind(state, result.decision, JSON.stringify(result.categories), result.reason, now, job.id)
  if (job.kind === 'report') {
    if (state !== 'rejected') return void await record.run()
    await db.batch([record, db.prepare(`
      UPDATE posts SET hide_at = min(coalesce(hide_at, ?1), ?1), moderation_reason = coalesce(moderation_reason, 'AI審査による公開制限')
      WHERE id = ?2 AND content_version = ?3 AND status = 'public'
        AND EXISTS (SELECT 1 FROM reports WHERE post_id = ?2 AND active = 1)
        AND EXISTS (SELECT 1 FROM ai_reviews WHERE id = ?4 AND state = 'rejected' AND finished_at = ?1)
    `).bind(now, job.post_id, job.version, job.id)])
    return
  }
  if (state !== 'approved') {
    if (job.kind !== 'ai' || state !== 'rejected') return void await record.run()
    await db.batch([record, db.prepare(`
      UPDATE posts SET status = 'deleted', updated_at = ?1 WHERE id = ?2 AND content_version = ?3 AND status = 'draft'
        AND EXISTS (SELECT 1 FROM ai_reviews WHERE id = ?4 AND state = 'rejected' AND finished_at = ?1)
    `).bind(now, job.post_id, job.version, job.id)])
    return
  }
  const payload = await db.prepare("SELECT payload FROM ai_reviews WHERE id = ? AND state = 'running'")
    .bind(job.id).first<string>('payload')
  if (!payload) return
  const data = article.parse(JSON.parse(payload))
  const titleKey = await fingerprint(data.title)
  try {
    await db.batch([record, db.prepare(`
      UPDATE posts SET title = ?1, body = ?2, category = ?3, tags = ?4, source = ?5, fingerprint = ?6,
        status = 'public', updated_at = ?7, reviewed_version = content_version + 1
      WHERE id = ?8 AND content_version = ?9 AND status IN ('draft', 'public') AND hide_at IS NULL
        AND (kind != 'member' OR EXISTS (
          SELECT 1 FROM user u LEFT JOIN profiles p ON u.id = p.user_id
          WHERE u.id = posts.author_id AND u.email_verified = 1 AND coalesce(p.suspended, 0) = 0
        ))
        AND EXISTS (SELECT 1 FROM ai_reviews WHERE id = ?10 AND state = 'approved' AND finished_at = ?7)
    `).bind(data.title, data.body, data.category, JSON.stringify(data.tags), data.source, titleKey,
      now, job.post_id, job.version, job.id),
    db.prepare(`
      UPDATE ai_reviews SET published_at = ?1 WHERE id = ?2 AND state = 'approved' AND finished_at = ?1
        AND EXISTS (SELECT 1 FROM posts WHERE id = ?3 AND content_version = ?4 AND status = 'public'
          AND reviewed_version = content_version AND updated_at = ?1)
    `).bind(now, job.id, job.post_id, job.version + 1),
    db.prepare(`
      UPDATE ai_reviews SET state = 'held', error = 'publication_restricted'
      WHERE id = ? AND state = 'approved' AND finished_at = ? AND published_at IS NULL
    `).bind(job.id, now)])
  } catch {
    // Existing repost protections can veto publication after AI approval.
    await db.prepare("UPDATE ai_reviews SET state = 'failed', error = 'publication_blocked', finished_at = ? WHERE id = ? AND state = 'running'")
      .bind(now, job.id).run()
  }
}
