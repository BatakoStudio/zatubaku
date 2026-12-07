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

export async function notifyInquiry(env: Bindings, id: string) {
  if (!inquiriesEnabled(env)) return
  const now = Date.now()
  const inquiry = await env.DB.prepare(`
    UPDATE inquiries SET notification_claimed_at = ?2, notification_attempts = notification_attempts + 1
    WHERE id = ?1 AND notified_at IS NULL AND completed_at IS NULL AND notification_attempts < 5
      AND created_at > ?3 AND (notification_claimed_at IS NULL OR notification_claimed_at <= ?4)
    RETURNING id, created_at
  `).bind(id, now, now - 23 * hour, now - retryInterval).first<{ id: string; created_at: number }>()
  if (!inquiry) return
  try {
    // Keep personal information in the authenticated management screen.
    await sendMail(env, {
      to: notificationRecipients(env), subject: 'Zatubakuにお問い合わせが届きました',
      text: `お問い合わせを受け付けました。\n受付番号: ${inquiry.id}\n受付日時: ${new Date(inquiry.created_at).toISOString()}\n管理画面で内容を確認してください。\n${getOrigin(env).origin}/#admin`,
    }, `inquiry/${id}`)
    await env.DB.prepare('UPDATE inquiries SET notified_at = ? WHERE id = ?').bind(Date.now(), id).run()
  } catch {
    console.warn('Inquiry notification failed')
  }
}

export async function maintainInquiries(env: Bindings) {
  const now = Date.now()
  await env.DB.prepare('DELETE FROM inquiry_sends WHERE created_at <= ?').bind(now - hour).run()
  const pending = await env.DB.prepare(`
    SELECT id FROM inquiries WHERE notified_at IS NULL AND completed_at IS NULL
      AND notification_attempts < 5 AND created_at > ?1
      AND (notification_claimed_at IS NULL OR notification_claimed_at <= ?2)
    ORDER BY created_at LIMIT 10
  `).bind(now - 23 * hour, now - retryInterval).all<{ id: string }>()
  for (const inquiry of pending.results) await notifyInquiry(env, inquiry.id)
}
