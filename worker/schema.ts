import { sql } from 'drizzle-orm'
import { check, index, integer, primaryKey, sqliteTable, sqliteView, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

const date = (name: string) => integer(name, { mode: 'timestamp_ms' })

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull(),
  image: text('image'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
})

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  token: text('token').notNull().unique(),
  expiresAt: date('expires_at').notNull(),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
}, t => [index('session_user').on(t.userId)])

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: date('access_token_expires_at'),
  refreshTokenExpiresAt: date('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
}, t => [index('account_user').on(t.userId), uniqueIndex('account_provider_subject').on(t.providerId, t.accountId)])

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: date('expires_at').notNull(),
  createdAt: date('created_at'),
  updatedAt: date('updated_at'),
}, t => [index('verification_identifier').on(t.identifier)])

export const passkey = sqliteTable('passkey', {
  id: text('id').primaryKey(),
  name: text('name'),
  publicKey: text('public_key').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  credentialID: text('credential_id').notNull().unique(),
  counter: integer('counter').notNull(),
  deviceType: text('device_type').notNull(),
  backedUp: integer('backed_up', { mode: 'boolean' }).notNull(),
  transports: text('transports'),
  createdAt: date('created_at'),
  aaguid: text('aaguid'),
}, t => [index('passkey_user').on(t.userId)])

export const passkeyAuthenticators = sqliteTable('passkey_authenticators', {
  aaguid: text('aaguid').primaryKey(),
  name: text('name').notNull(),
}, t => [
  check('passkey_authenticators_lowercase', sql`${t.aaguid} = lower(${t.aaguid})`),
  check('passkey_authenticators_name', sql`length(trim(${t.name})) > 0`),
])

export const passkeyNameSequence = sqliteTable('passkey_name_sequence', {
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  baseName: text('base_name').notNull(),
  lastNumber: integer('last_number').notNull(),
}, t => [primaryKey({ columns: [t.userId, t.baseName] })])

// Managed by the SQL migration together with the naming and seed triggers.
export const passkeyProviderNames = sqliteView('passkey_provider_names', {
  id: text('id').notNull(),
  name: text('name'),
}).existing()

export const profiles = sqliteTable('profiles', {
  userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
  suspended: integer('suspended', { mode: 'boolean' }).notNull().default(false),
})

export const posts = sqliteTable('posts', {
  id: text('id').primaryKey(),
  authorId: text('author_id').references(() => user.id, { onDelete: 'set null' }),
  kind: text('kind', { enum: ['official', 'member', 'ai'] }).notNull(),
  status: text('status', { enum: ['draft', 'public', 'hidden', 'deleted'] }).notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  category: text('category').notNull(),
  tags: text('tags', { mode: 'json' }).$type<string[]>().notNull(),
  source: text('source').notNull(),
  fingerprint: text('fingerprint').notNull(),
  hideAt: integer('hide_at'),
  moderationReason: text('moderation_reason'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, t => [
  index('posts_feed').on(t.status, t.id, t.hideAt),
  index('posts_author_created').on(t.authorId, t.createdAt),
  index('posts_fingerprint').on(t.fingerprint),
])

export const eats = sqliteTable('eats', {
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  postId: text('post_id').notNull().references(() => posts.id, { onDelete: 'cascade' }),
  createdAt: integer('created_at').notNull(),
}, t => [primaryKey({ columns: [t.userId, t.postId] }), index('eats_history').on(t.userId, t.createdAt), index('eats_post').on(t.postId)])

export const guestEats = sqliteTable('guest_eats', {
  guestKey: text('guest_key').notNull(),
  postId: text('post_id').notNull().references(() => posts.id, { onDelete: 'cascade' }),
}, t => [primaryKey({ columns: [t.guestKey, t.postId] }), index('guest_eats_post').on(t.postId)])

export const reports = sqliteTable('reports', {
  id: text('id').primaryKey(),
  userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
  postId: text('post_id').notNull().references(() => posts.id),
  reason: text('reason').notNull(),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at').notNull(),
}, t => [
  uniqueIndex('reports_once').on(t.userId, t.postId),
  index('reports_post_active').on(t.postId, t.active),
  index('reports_user_created').on(t.userId, t.createdAt),
  index('reports_created').on(t.createdAt),
])

export const rightsClaims = sqliteTable('rights_claims', {
  id: text('id').primaryKey(),
  postLink: text('post_link').notNull(),
  email: text('email').notNull(),
  details: text('details').notNull(),
  createdAt: integer('created_at').notNull(),
  notifiedAt: integer('notified_at'),
  notificationAttempts: integer('notification_attempts').notNull().default(0),
  notificationClaimedAt: integer('notification_claimed_at'),
})

export const inquiries = sqliteTable('inquiries', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  subject: text('subject').notNull(),
  body: text('body').notNull(),
  createdAt: integer('created_at').notNull(),
  completedAt: integer('completed_at'),
  notifiedAt: integer('notified_at'),
  notificationAttempts: integer('notification_attempts').notNull().default(0),
  notificationClaimedAt: integer('notification_claimed_at'),
}, t => [index('inquiries_created').on(t.createdAt)])

export const inquirySends = sqliteTable('inquiry_sends', {
  id: text('id').primaryKey(),
  emailHash: text('email_hash').notNull(),
  ipHash: text('ip_hash').notNull(),
  createdAt: integer('created_at').notNull(),
}, t => [
  index('inquiry_sends_email').on(t.emailHash, t.createdAt),
  index('inquiry_sends_ip').on(t.ipHash, t.createdAt),
  index('inquiry_sends_created').on(t.createdAt),
])

export const settings = sqliteTable('settings', {
  name: text('name').primaryKey(),
  value: integer('value', { mode: 'boolean' }).notNull(),
})

export const audit = sqliteTable('audit', {
  id: text('id').primaryKey(),
  actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  target: text('target').notNull(),
  createdAt: integer('created_at').notNull(),
})

export const disclosureRecords = sqliteTable('disclosure_records', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  email: text('email').notNull(),
  ipAddress: text('ip_address'),
  connectionPort: integer('connection_port'),
  occurredAt: integer('occurred_at').notNull(),
  userAgent: text('user_agent'),
  cfRay: text('cf_ray'),
  action: text('action', {
    enum: ['account_registered', 'login_succeeded', 'account_recovered', 'email_changed',
      'account_deleted', 'post_created', 'post_edited', 'post_deleted'],
  }).notNull(),
  postId: text('post_id'),
}, t => [
  index('disclosure_records_user_time').on(t.userId, t.occurredAt),
  index('disclosure_records_post_time').on(t.postId, t.occurredAt),
])

export const aiRuns = sqliteTable('ai_runs', {
  slot: integer('slot').primaryKey(),
  source: text('source').notNull().unique(),
})

export const authSchema = { user, session, account, verification, passkey }
