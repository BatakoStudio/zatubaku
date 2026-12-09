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
  hiddenReason: text('hidden_reason'),
  moderationReason: text('moderation_reason'),
  contentVersion: integer('content_version').notNull().default(0),
  reviewedVersion: integer('reviewed_version'),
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
  resolution: text('resolution', { enum: ['accepted', 'rejected'] }),
  resolvedAt: integer('resolved_at'),
  clearBatchId: text('clear_batch_id'),
  decisionBatchId: text('decision_batch_id'),
  createdAt: integer('created_at').notNull(),
  notifiedAt: integer('notified_at'),
  notificationAttempts: integer('notification_attempts').notNull().default(0),
  notificationClaimedAt: integer('notification_claimed_at'),
}, t => [
  uniqueIndex('reports_once').on(t.userId, t.postId),
  index('reports_post_active').on(t.postId, t.active),
  index('reports_user_created').on(t.userId, t.createdAt),
  index('reports_created').on(t.createdAt),
  index('reports_clear_batch').on(t.clearBatchId).where(sql`${t.clearBatchId} IS NOT NULL`),
  index('reports_decision_batch').on(t.postId, t.decisionBatchId).where(sql`${t.active} = 0`),
])

// These tables are written transactionally by the moderation SQL and Worker endpoints.
export const reportDecisionUndos = sqliteTable('report_decision_undos', {
  id: text('id').notNull().primaryKey(),
  postId: text('post_id').notNull(),
  batchId: text('batch_id').notNull(),
  actorId: text('actor_id').notNull(),
  reason: text('reason').notNull(),
  accepted: integer('accepted').notNull(),
  decidedAt: integer('decided_at'),
  reportIds: text('report_ids').notNull(),
  createdAt: integer('created_at').notNull(),
})

export const moderationCases = sqliteTable('moderation_cases', {
  id: text('id').notNull().primaryKey(),
  authorId: text('author_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  postId: text('post_id').notNull(),
  postCreatedAt: integer('post_created_at').notNull(),
  state: text('state', { enum: ['pending', 'cleared', 'confirmed', 'revoked'] }).notNull(),
  autoHiddenAt: integer('auto_hidden_at'),
  rule: text('rule'),
  explanation: text('explanation'),
  confirmedAt: integer('confirmed_at'),
  confirmationId: text('confirmation_id').unique(),
  appealText: text('appeal_text'),
  appealedAt: integer('appealed_at'),
  appealResult: text('appeal_result', { enum: ['accepted', 'rejected'] }),
  appealExplanation: text('appeal_explanation'),
  appealResolvedAt: integer('appeal_resolved_at'),
  revokedAt: integer('revoked_at'),
  revocationSource: text('revocation_source', { enum: ['appeal', 'admin'] }),
  revocationReason: text('revocation_reason'),
  noticeAt: integer('notice_at').notNull(),
  seenAt: integer('seen_at'),
}, t => [
  uniqueIndex('moderation_open_post').on(t.postId).where(sql`${t.state} IN ('pending', 'confirmed')`),
  index('moderation_author_history').on(t.authorId, sql`${t.noticeAt} DESC`, t.id),
  index('moderation_open_appeals').on(t.appealedAt).where(sql`${t.appealedAt} IS NOT NULL AND ${t.appealResolvedAt} IS NULL`),
  index('moderation_unread_author').on(t.authorId).where(sql`${t.seenAt} IS NULL`),
  check('moderation_case_state', sql`${t.state} IN ('pending', 'cleared', 'confirmed', 'revoked')`),
  check('moderation_case_appeal_result', sql`${t.appealResult} IN ('accepted', 'rejected')`),
  check('moderation_case_revocation_source', sql`${t.revocationSource} IN ('appeal', 'admin')`),
])

export const moderationPostingRestrictions = sqliteTable('moderation_posting_restrictions', {
  id: text('id').notNull().primaryKey(),
  caseId: text('case_id').notNull().references(() => moderationCases.id, { onDelete: 'cascade' }),
  authorId: text('author_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  explanation: text('explanation').notNull(),
  startsAt: integer('starts_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  endedAt: integer('ended_at'),
}, t => [
  index('moderation_restriction_author').on(t.authorId, t.expiresAt).where(sql`${t.endedAt} IS NULL`),
  index('moderation_restriction_case').on(t.caseId, t.startsAt),
])

export const rightsClaims = sqliteTable('rights_claims', {
  id: text('id').primaryKey(),
  postLink: text('post_link').notNull(),
  email: text('email').notNull(),
  details: text('details').notNull(),
  createdAt: integer('created_at').notNull(),
  completedAt: integer('completed_at'),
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


export const aiSettings = sqliteTable('ai_settings', {
  id: integer('id').primaryKey(),
  dailyCount: integer('daily_count').notNull().default(10),
  generationModel: text('generation_model').notNull().default('@cf/qwen/qwen3-30b-a3b-fp8'),
  reviewModel: text('review_model').notNull().default('@cf/ibm-granite/granite-4.0-h-micro'),
}, t => [check('ai_settings_single_row', sql`${t.id} = 1`), check('ai_daily_count', sql`${t.dailyCount} between 0 and 24`)])

export const aiGenerations = sqliteTable('ai_generations', {
  id: text('id').primaryKey().notNull(),
  day: integer('day').notNull(),
  slot: integer('slot').notNull(),
  model: text('model').notNull(),
  reviewModel: text('review_model').notNull(),
  promptVersion: text('prompt_version').notNull(),
  state: text('state').notNull().default('queued'),
  createdAt: integer('created_at').notNull(),
  dispatchAt: integer('dispatch_at').notNull().default(0),
  postId: text('post_id'),
  error: text('error'),
}, t => [uniqueIndex('ai_generation_slot').on(t.day, t.slot), index('ai_generations_queue').on(t.state, t.dispatchAt)])

export const aiReviews = sqliteTable('ai_reviews', {
  id: text('id').primaryKey().notNull(),
  postId: text('post_id').notNull().references(() => posts.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  kind: text('kind').notNull(),
  model: text('model').notNull(),
  promptVersion: text('prompt_version').notNull(),
  payload: text('payload').notNull(),
  state: text('state').notNull().default('queued'),
  decision: text('decision'),
  categories: text('categories'),
  reason: text('reason'),
  error: text('error'),
  createdAt: integer('created_at').notNull(),
  finishedAt: integer('finished_at'),
  publishedAt: integer('published_at'),
  dispatchAt: integer('dispatch_at').notNull().default(0),
}, t => [
  check('ai_review_kind', sql`${t.kind} in ('member', 'ai', 'report')`),
  index('ai_reviews_queue').on(t.state, t.kind, t.createdAt),
  index('ai_reviews_post').on(t.postId, t.kind, t.createdAt),
  index('ai_reviews_finished').on(t.finishedAt),
  index('ai_reviews_published').on(t.publishedAt),
  uniqueIndex('ai_review_active').on(t.postId, sql`(${t.kind} = 'report')`).where(sql`${t.state} in ('queued', 'running')`),
])

export const aiUsage = sqliteTable('ai_usage', {
  id: text('id').primaryKey().notNull(),
  day: integer('day').notNull(),
  model: text('model').notNull(),
  kind: text('kind').notNull(),
  neurons: integer('neurons').notNull(),
  createdAt: integer('created_at').notNull(),
}, t => [index('ai_usage_day').on(t.day)])

export const aiReviewTicks = sqliteTable('ai_review_ticks', {
  slot: integer('slot').primaryKey(),
})
