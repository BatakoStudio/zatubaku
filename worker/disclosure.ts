export type DisclosureAction =
  | 'account_registered'
  | 'login_succeeded'
  | 'account_recovered'
  | 'email_changed'
  | 'account_deleted'
  | 'post_created'
  | 'post_edited'
  | 'post_deleted'

function requestDetails(request: Request) {
  const ipAddress = request.headers.get('CF-Connecting-IP')?.trim() || null
  return {
    ipAddress: ipAddress && validIpAddress(ipAddress) ? ipAddress : null,
    userAgent: request.headers.get('User-Agent'),
    cfRay: request.headers.get('CF-Ray'),
  }
}

function validIpAddress(value: string) {
  if (/\s/.test(value) || value.includes(',')) return false
  if (!value.includes(':')) {
    const octets = value.split('.')
    return octets.length === 4 && octets.every(octet =>
      /^\d+$/.test(octet) && Number(octet) >= 0 && Number(octet) <= 255)
  }
  if (/^::ffff:/i.test(value)) {
    return validIpAddress(value.slice(value.indexOf(':', 2) + 1))
  }
  if (!/^[0-9a-f:]+$/i.test(value) || value.indexOf('::') !== value.lastIndexOf('::')) return false
  const compressed = value.includes('::')
  const halves = value.split('::')
  const hextets = halves.flatMap(half => half ? half.split(':').filter(Boolean) : [])
  if (hextets.some(hextet => !/^[0-9a-f]{1,4}$/i.test(hextet))) return false
  if (!compressed && hextets.length !== 8) return false
  if (compressed && hextets.length >= 8) return false
  return true
}

export function disclosureForUser(
  database: D1Database,
  request: Request,
  action: DisclosureAction,
  userId: string,
  occurredAt = Date.now(),
  postId: string | null = null,
) {
  const { ipAddress, userAgent, cfRay } = requestDetails(request)
  return database.prepare(`
    INSERT INTO disclosure_records (
      id, user_id, email, ip_address, connection_port, occurred_at, user_agent, cf_ray, action, post_id
    )
    SELECT ?, id, email, ?, NULL, ?, ?, ?, ?, ?
    FROM user WHERE id = ?
  `).bind(crypto.randomUUID(), ipAddress, occurredAt, userAgent, cfRay, action, postId, userId)
}

export function disclosureForPost(
  database: D1Database,
  request: Request,
  action: 'post_edited' | 'post_deleted',
  userId: string,
  postId: string,
  occurredAt: number,
) {
  const { ipAddress, userAgent, cfRay } = requestDetails(request)
  const conditions = action === 'post_edited'
    ? "p.status IN ('draft', 'public') AND p.hide_at IS NULL"
    : "p.status = 'deleted'"
  return database.prepare(`
    INSERT INTO disclosure_records (
      id, user_id, email, ip_address, connection_port, occurred_at, user_agent, cf_ray, action, post_id
    )
    SELECT ?, u.id, u.email, ?, NULL, ?, ?, ?, ?, p.id
    FROM user u JOIN posts p ON p.author_id = u.id
    WHERE u.id = ? AND p.id = ? AND p.updated_at = ? AND ${conditions}
  `).bind(crypto.randomUUID(), ipAddress, occurredAt, userAgent, cfRay, action, userId, postId, occurredAt)
}

export async function disclosureSnapshot(
  database: D1Database,
  request: Request,
  action: DisclosureAction,
  userId: string,
  email: string,
  occurredAt = Date.now(),
) {
  const { ipAddress, userAgent, cfRay } = requestDetails(request)
  await database.prepare(`
    INSERT INTO disclosure_records (
      id, user_id, email, ip_address, connection_port, occurred_at, user_agent, cf_ray, action, post_id
    ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, NULL)
  `).bind(crypto.randomUUID(), userId, email, ipAddress, occurredAt, userAgent, cfRay, action)
    .run()
}
