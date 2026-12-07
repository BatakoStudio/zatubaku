type MailSettings = { RESEND_API_KEY?: string; MAIL_FROM?: string; MAIL_REPLY_TO?: string }

export function mailEnabled(env: MailSettings) {
  return Boolean(env.RESEND_API_KEY && env.MAIL_FROM && env.MAIL_REPLY_TO)
}

export async function sendMail(env: MailSettings, message: { to: string | string[]; subject: string; text: string }, idempotencyKey?: string) {
  if (!mailEnabled(env)) throw new Error('Mail configuration unavailable')
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify({ ...message, from: env.MAIL_FROM, reply_to: env.MAIL_REPLY_TO }),
    signal: AbortSignal.timeout(10_000),
  })
  await response.body?.cancel()
  if (!response.ok) throw new Error('Mail delivery failed')
}
