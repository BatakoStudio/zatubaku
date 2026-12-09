import { createHmac } from 'node:crypto'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { authEnabled, getOrigin, type Bindings } from './auth'
import { mailEnabled, sendMail } from './mail'

const hour = 3_600_000
const retryInterval = 15 * 60_000

function notificationRecipients(env: Bindings) {
  const emails = [...new Set((env.ADMIN_USER_EMAILS ?? '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean))]
  return emails.length > 0 && emails.every(email => z.email().safeParse(email).success) ? emails : []
}

export function inquiriesEnabled(env: Bindings) {
  return authEnabled(env) && mailEnabled(env) && notificationRecipients(env).length > 0
    && Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET)
}

export async function acceptInquiry(env: Bindings, data: {
  id: string; email: string; subject: string; body: string
}, ip: string) {
  const now = Date.now()
  const hash = (scope: string, value: string) => createHmac('sha256', env.BETTER_AUTH_SECRET!)
    .update(JSON.stringify([scope, value])).digest('hex')
  // A transaction reserves a send only when every limit permits it.
  const [, saved] = await env.DB.batch([
    env.DB.prepare(`
      INSERT OR IGNORE INTO inquiry_sends (id, email_hash, ip_hash, created_at)
      SELECT ?1, ?2, ?3, ?4
      WHERE (SELECT count(*) FROM inquiry_sends WHERE email_hash = ?2 AND created_at > ?5) < 5
        AND (SELECT count(*) FROM inquiry_sends WHERE ip_hash = ?3 AND created_at > ?5) < 10
        AND (SELECT count(*) FROM inquiry_sends WHERE created_at > ?5) < 100
        AND NOT EXISTS (SELECT 1 FROM inquiry_sends WHERE email_hash = ?2 AND created_at > ?6)
    `).bind(data.id, hash('inquiry-email', data.email), hash('inquiry-ip', ip), now, now - hour, now - 60_000),
    env.DB.prepare(`
      INSERT OR IGNORE INTO inquiries (id, email, subject, body, created_at)
      SELECT ?1, ?2, ?3, ?4, ?5 WHERE EXISTS (SELECT 1 FROM inquiry_sends WHERE id = ?1)
    `).bind(data.id, data.email, data.subject, data.body, now),
  ])
  if (!saved.meta.changes) {
    const existing = await env.DB.prepare('SELECT email, subject, body FROM inquiries WHERE id = ?')
      .bind(data.id).first<{ email: string; subject: string; body: string }>()
    if (existing?.email === data.email && existing.subject === data.subject && existing.body === data.body) return
    throw new HTTPException(429, { message: '時間をおいてから、もう一度お試しください。' })
  }
}

type SubmissionKind = 'inquiry' | 'rights_claim' | 'report'

function notificationSource(kind: SubmissionKind) {
  if (kind === 'inquiry') return { table: 'inquiries', section: 'inquiries', label: 'お問い合わせ', pending: 'completed_at IS NULL' }
  if (kind === 'report') return { table: 'reports', section: 'reports', label: '通報', pending: 'active = 1 AND clear_batch_id IS NULL AND decision_batch_id IS NULL' }
  return { table: 'rights_claims', section: 'claims', label: '権利侵害の申出', pending: 'completed_at IS NULL' }
}

export async function notifySubmission(env: Bindings, id: string, kind: SubmissionKind) {
  if (!inquiriesEnabled(env)) return
  const now = Date.now()
  const source = notificationSource(kind)
  const submission = await env.DB.prepare(`
    UPDATE ${source.table} SET notification_claimed_at = ?2, notification_attempts = notification_attempts + 1
    WHERE id = ?1 AND notified_at IS NULL AND ${source.pending} AND notification_attempts < 5
      AND created_at > ?3 AND (notification_claimed_at IS NULL OR notification_claimed_at <= ?4)
    RETURNING id, created_at
  `).bind(id, now, now - 23 * hour, now - retryInterval).first<{ id: string; created_at: number }>()
  if (!submission) return
  try {
    // Keep personal information in the authenticated management screen.
    await sendMail(env, {
      to: notificationRecipients(env), subject: `Zatubakuに${source.label}が届きました`,
      text: `${source.label}を受け付けました。\n受付番号: ${submission.id}\n受付日時: ${new Date(submission.created_at).toISOString()}\n管理画面で内容を確認してください。\n${getOrigin(env).origin}/#admin/${source.section}`,
    }, `${kind}/${id}`)
    await env.DB.prepare(`UPDATE ${source.table} SET notified_at = ? WHERE id = ?`).bind(Date.now(), id).run()
  } catch {
    console.warn('Submission notification failed', kind)
  }
}

export async function maintainInquiries(env: Bindings) {
  const now = Date.now()
  await env.DB.prepare('DELETE FROM inquiry_sends WHERE created_at <= ?').bind(now - hour).run()
  for (const kind of ['inquiry', 'rights_claim', 'report'] as const) {
    const source = notificationSource(kind)
    const pending = await env.DB.prepare(`
      SELECT id FROM ${source.table} WHERE notified_at IS NULL AND ${source.pending}
        AND notification_attempts < 5 AND created_at > ?1
        AND (notification_claimed_at IS NULL OR notification_claimed_at <= ?2)
      ORDER BY created_at LIMIT 10
    `).bind(now - 23 * hour, now - retryInterval).all<{ id: string }>()
    for (const submission of pending.results) await notifySubmission(env, submission.id, kind)
  }
}
