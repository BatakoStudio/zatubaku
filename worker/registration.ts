import { requestDetails } from './disclosure'
import { createHmac, randomBytes, randomInt } from 'node:crypto'
import { HTTPException } from 'hono/http-exception'
import { mailEnabled, sendMail } from './mail'
import type { Bindings } from './auth'

export type EmailPurpose = 'registration' | 'recovery'

const minute = 60_000
const hour = 60 * minute
const grantDuration = 10 * minute
const attemptLimit = 5
const emailSendLimit = 5
const ipSendLimit = 10

export function registrationMailLimit(env: Bindings) {
  const value = env.REGISTRATION_MAIL_HOURLY_LIMIT ?? '100'
  const limit = Number(value)
  return /^\d+$/.test(value) && Number.isSafeInteger(limit) && limit > 0 ? limit : 0
}

function digest(env: Bindings, scope: string, ...values: string[]) {
  return createHmac('sha256', env.BETTER_AUTH_SECRET!)
    .update(JSON.stringify([scope, ...values])).digest('hex')
}

function rateLimited() {
  return new HTTPException(429, { message: '時間をおいてから、確認コードを再送してください。' })
}

export async function sendRegistrationCode(env: Bindings, email: string, ip: string, purpose: EmailPurpose = 'registration') {
  const serviceLimit = registrationMailLimit(env)
  if (!mailEnabled(env) || !serviceLimit) {
    throw new HTTPException(503, { message: 'メールアドレスでの登録は現在準備中です。' })
  }
  const now = Date.now()
  const previous = await env.DB.prepare('SELECT code_hash FROM registration_codes WHERE email = ?')
    .bind(email).first<string>('code_hash')
  let code: string
  let codeHash: string
  do {
    code = String(randomInt(1_000_000)).padStart(6, '0')
    codeHash = digest(env, purpose + '-code', email, code)
  } while (previous && ['registration', 'recovery'].some(scope => digest(env, scope + '-code', email, code) === previous))

  const reservation = crypto.randomUUID()
  const emailHash = digest(env, 'registration-email', email)
  const ipHash = digest(env, 'registration-ip', ip)
  // D1 runs the batch in one transaction. Only a reservation within every
  // limit can create a code or reach the mail provider.
  const [allowed] = await env.DB.batch([
    env.DB.prepare(`
      INSERT INTO registration_mail_sends (id, email_hash, ip_hash, sent_at)
      SELECT ?1, ?2, ?3, ?4
      WHERE (SELECT COUNT(*) FROM registration_mail_sends WHERE email_hash = ?2 AND sent_at > ?5) < ?6
        AND (SELECT COUNT(*) FROM registration_mail_sends WHERE ip_hash = ?3 AND sent_at > ?5) < ?7
        AND (SELECT COUNT(*) FROM registration_mail_sends WHERE sent_at > ?5) < ?8
        AND NOT EXISTS (
          SELECT 1 FROM registration_codes WHERE email = ?9 AND
            (sent_at > ?10 OR (window_started_at > ?5 AND failures >= ?11))
        )
      RETURNING id
    `).bind(reservation, emailHash, ipHash, now, now - hour, emailSendLimit, ipSendLimit, serviceLimit,
      email, now - minute, attemptLimit),
    env.DB.prepare(`
      INSERT INTO registration_codes (email, code_hash, sent_at, expires_at, window_started_at, failures, purpose)
      SELECT ?1, ?2, ?3, ?4, ?3, 0, ?7 WHERE EXISTS (SELECT 1 FROM registration_mail_sends WHERE id = ?6)
      ON CONFLICT (email) DO UPDATE SET
        purpose = excluded.purpose, code_hash = excluded.code_hash, sent_at = excluded.sent_at, expires_at = excluded.expires_at,
        failures = CASE WHEN window_started_at <= ?5 THEN 0 ELSE failures END,
        window_started_at = CASE WHEN window_started_at <= ?5 THEN ?3 ELSE window_started_at END
    `).bind(email, codeHash, now, now + 5 * minute, now - hour, reservation, purpose),
  ])
  if (!allowed.results.length) throw rateLimited()

  const operation = purpose === 'recovery' ? 'アカウント復旧' : '新規登録'
  try {
    await sendMail(env, {
      to: email,
      subject: `ザツバクの${operation} 確認コード`,
      text: `確認コードは ${code} です。有効期限は5分です。お手続きに心当たりがない場合は、このメールを破棄してください。`,
    })
  } catch {
    await env.DB.prepare('UPDATE registration_codes SET expires_at = 0 WHERE email = ? AND sent_at = ?')
      .bind(email, now).run()
    throw new HTTPException(502, { message: '確認コードを送信できませんでした。1分後に再送してください。' })
  }
}

export async function verifyRegistrationCode(env: Bindings, email: string, code: string, purpose: EmailPurpose = 'registration') {
  const now = Date.now()
  const token = randomBytes(32).toString('base64url')
  const userId = crypto.randomUUID()
  // Count failed guesses and consume a matching code in the same write. Use a
  // batch so a successful check cannot consume a code without issuing its grant.
  const codeHash = digest(env, purpose + '-code', email, code)
  const grantHash = digest(env, 'registration-grant', token)
  const [existing, issued, updated] = await env.DB.batch<{ verified?: number }>([
    env.DB.prepare('SELECT id FROM user WHERE email = ? COLLATE NOCASE').bind(email),
    purpose === 'registration' ? env.DB.prepare(`
      INSERT INTO registration_grants (user_id, email, token_hash, expires_at)
      SELECT ?1, ?2, ?3, ?4
      WHERE EXISTS (
        SELECT 1 FROM registration_codes
        WHERE email = ?2 AND code_hash = ?5 AND expires_at > ?6 AND failures < ?7 AND purpose = 'registration'
      ) AND NOT EXISTS (SELECT 1 FROM user WHERE email = ?2 COLLATE NOCASE)
      RETURNING user_id
    `).bind(userId, email, grantHash, now + grantDuration, codeHash, now, attemptLimit) : env.DB.prepare(`
      INSERT INTO registration_grants (user_id, email, token_hash, expires_at, purpose)
      SELECT u.id, ?1, ?2, ?3, 'recovery'
      FROM user u LEFT JOIN profiles p ON p.user_id = u.id
      WHERE u.email = ?1 COLLATE NOCASE AND u.email_verified = 1 AND COALESCE(p.suspended, 0) = 0
        AND EXISTS (
          SELECT 1 FROM registration_codes
          WHERE email = ?1 AND code_hash = ?4 AND expires_at > ?5 AND failures < ?6 AND purpose = 'recovery'
        )
      ON CONFLICT (user_id) DO UPDATE SET email = excluded.email, token_hash = excluded.token_hash,
        expires_at = excluded.expires_at, purpose = excluded.purpose, claim = NULL, completed_at = NULL,
        recovery_credential_id = NULL
      WHERE completed_at IS NOT NULL OR (purpose = 'recovery' AND (claim IS NULL OR expires_at <= ?5))
      RETURNING user_id
    `).bind(email, grantHash, now + grantDuration, codeHash, now, attemptLimit),
    env.DB.prepare(`
      UPDATE registration_codes SET
        failures = failures + CASE WHEN code_hash = ?2 THEN 0 ELSE 1 END,
        expires_at = CASE WHEN code_hash = ?2 THEN 0 ELSE expires_at END
      WHERE email = ?1 AND expires_at > ?3 AND failures < ?4 AND purpose = ?5
      RETURNING code_hash = ?2 AS verified
    `).bind(email, codeHash, now, attemptLimit, purpose),
  ])
  if (!updated.results[0]?.verified) {
    throw new HTTPException(400, { message: '確認コードを確認してください。期限切れや入力上限に達した場合は、時間をおいて再送してください。' })
  }
  if (purpose === 'recovery') {
    return issued.results.length ? { status: 'verified' as const, token } : { status: 'unavailable' as const }
  }
  return existing.results.length ? { status: 'existing' as const } : { status: 'verified' as const, token }
}

const cookieName = 'zatubaku_registration'

export function registrationCookie(token: string, secure: boolean) {
  return `${cookieName}=${token}; Max-Age=${token ? grantDuration / 1000 : 0}; Path=/api/auth/passkey; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`
}

export async function registrationGrant(env: Bindings, headers: Headers | undefined) {
  const token = headers?.get('cookie')?.split(';').map(cookie => cookie.trim())
    .find(cookie => cookie.startsWith(cookieName + '='))?.slice(cookieName.length + 1)
  if (!token || !/^[\w-]{43}$/.test(token)) return null
  return env.DB.prepare(`
    SELECT user_id AS id, email, purpose, token_hash AS tokenHash FROM registration_grants
    WHERE token_hash = ? AND expires_at > ? AND completed_at IS NULL
  `).bind(digest(env, 'registration-grant', token), Date.now()).first<{ id: string; email: string; purpose: EmailPurpose; tokenHash: string }>()
}

export async function cleanRegistration(env: Bindings) {
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM user WHERE id IN (
      SELECT user_id FROM registration_grants WHERE expires_at <= ? AND completed_at IS NULL AND purpose = 'registration'
    )`).bind(now),
    env.DB.prepare('DELETE FROM registration_grants WHERE expires_at <= ?').bind(now),
    env.DB.prepare('DELETE FROM registration_codes WHERE window_started_at <= ?1 AND sent_at <= ?1 AND expires_at <= ?2').bind(now - hour, now),
    env.DB.prepare('DELETE FROM registration_mail_sends WHERE sent_at <= ?').bind(now - hour),
    env.DB.prepare('DELETE FROM verification WHERE expires_at <= ?').bind(now),
  ])
}

export async function claimRegistration(env: Bindings, userId: string, tokenHash: string) {
  const now = Date.now()
  const claim = crypto.randomUUID()
  const [claimed, staged] = await env.DB.batch([
    env.DB.prepare(`
      UPDATE registration_grants SET claim = ?3
      WHERE user_id = ?2 AND purpose = 'registration' AND token_hash = ?4 AND expires_at > ?1 AND claim IS NULL AND completed_at IS NULL
        AND COALESCE((SELECT value FROM settings WHERE name = 'registrations'), 1) = 1
        AND NOT EXISTS (
          SELECT 1 FROM user WHERE email = registration_grants.email COLLATE NOCASE
        )
      RETURNING user_id
    `).bind(now, userId, claim, tokenHash),
    env.DB.prepare(`
      INSERT INTO user (id, name, email, email_verified, created_at, updated_at)
      SELECT user_id, '', email, 1, ?1, ?1
      FROM registration_grants WHERE user_id = ?2 AND claim = ?3
      RETURNING id
    `).bind(now, userId, claim),
  ])
  return Boolean(claimed.results.length && staged.results.length)
}

export async function claimRecovery(env: Bindings, userId: string, tokenHash: string, credentialId: string, request: Request) {
  const { ipAddress, userAgent, cfRay } = requestDetails(request)
  return env.DB.prepare(`
    UPDATE registration_grants SET claim = ?1, recovery_credential_id = ?2,
      disclosure_id = ?6, disclosure_ip = ?7, disclosure_user_agent = ?8, disclosure_cf_ray = ?9
    WHERE user_id = ?3 AND token_hash = ?4 AND purpose = 'recovery' AND claim IS NULL
      AND completed_at IS NULL AND expires_at > ?5
      AND EXISTS (
        SELECT 1 FROM user u LEFT JOIN profiles p ON p.user_id = u.id
        WHERE u.id = ?3 AND u.email = registration_grants.email COLLATE NOCASE AND u.email_verified = 1
          AND COALESCE(p.suspended, 0) = 0
      )
    RETURNING user_id
  `).bind(crypto.randomUUID(), credentialId, userId, tokenHash, Date.now(),
    crypto.randomUUID(), ipAddress, userAgent, cfRay).first()
}

export async function releaseRegistration(env: Bindings, userId: string, tokenHash: string) {
  await env.DB.batch([
    env.DB.prepare(`
      DELETE FROM user WHERE id = ? AND id IN (
        SELECT user_id FROM registration_grants
        WHERE token_hash = ? AND completed_at IS NULL AND purpose = 'registration'
      )
    `).bind(userId, tokenHash),
    env.DB.prepare(`
      UPDATE registration_grants SET claim = NULL, recovery_credential_id = NULL,
        disclosure_id = NULL, disclosure_ip = NULL, disclosure_user_agent = NULL, disclosure_cf_ray = NULL
      WHERE user_id = ? AND token_hash = ? AND completed_at IS NULL
    `).bind(userId, tokenHash),
  ])
}
