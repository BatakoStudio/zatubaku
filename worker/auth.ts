import { betterAuth } from 'better-auth'
import { google } from 'better-auth/social-providers'
import { APIError, getAuthoritativeSessionFromCtx } from 'better-auth/api'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { passkey } from '@better-auth/passkey'
import { drizzle } from 'drizzle-orm/d1'
import { authSchema } from './schema'
import { claimRecovery, claimRegistration, registrationGrant } from './registration'
import { disclosureForUser, disclosureSnapshot, type DisclosureAction } from './disclosure'

export interface Bindings {
  DB: D1Database
  AI?: Ai
  READ_LIMIT: RateLimit
  WRITE_LIMIT: RateLimit
  APP_ORIGIN?: string
  BETTER_AUTH_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  RESEND_API_KEY?: string
  MAIL_FROM?: string
  MAIL_REPLY_TO?: string
  REGISTRATION_MAIL_HOURLY_LIMIT?: string
  TURNSTILE_SECRET?: string
  TURNSTILE_SITE_KEY?: string
  ADMIN_USER_EMAILS?: string
}

export function getOrigin(env: Bindings) {
  return new URL(env.APP_ORIGIN || 'http://localhost:5173')
}

export function googleEnabled(env: Bindings) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)
}

export function authEnabled(env: Bindings) {
  return (env.BETTER_AUTH_SECRET?.length ?? 0) >= 32
}

export async function enabled(env: Bindings, name: string, fallback = true) {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE name = ?').bind(name).first<number>('value')
  return row === null ? fallback : row === 1
}

export function createAuth(
  env: Bindings,
  request: Request,
  onRegistrationClaim?: (grant: NonNullable<Awaited<ReturnType<typeof registrationGrant>>>) => void,
) {
  if (!authEnabled(env)) return null
  const origin = getOrigin(env)
  let registrationPurpose: 'registration' | 'recovery' | undefined
  let userCreated = false
  let previousEmail: { userId: string; email: string } | undefined
  const googleOptions = {
    clientId: env.GOOGLE_CLIENT_ID!,
    clientSecret: env.GOOGLE_CLIENT_SECRET!,
  }
  const googleProvider = googleEnabled(env) ? google(googleOptions) : null
  return betterAuth({
    appName: 'Zatubaku',
    baseURL: origin.origin,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [origin.origin],
    database: drizzleAdapter(drizzle(env.DB), { provider: 'sqlite', schema: authSchema }),
    socialProviders: googleProvider ? {
      google: {
        ...googleOptions,
        getUserInfo: async tokens => {
          const info = await googleProvider.getUserInfo(tokens)
          if (info?.user.emailVerified !== true || !info.user.email) return null
          return { ...info, user: { ...info.user, email: info.user.email.toLowerCase(), name: '' } }
        },
      },
    } : {},
    account: {
      accountLinking: { enabled: false },
      storeStateStrategy: 'cookie',
    },
    emailAndPassword: { enabled: false },
    logger: { disabled: true },
    user: { deleteUser: { enabled: true } },
    session: { expiresIn: 60 * 60 * 24 * 14 },
    advanced: { ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] } },
    databaseHooks: {
      account: {
        create: {
          before: async account => ({ data: { ...account, accessToken: null, refreshToken: null, idToken: null } }),
        },
        update: {
          before: async account => ({ data: { ...account, accessToken: null, refreshToken: null, idToken: null } }),
        },
      },
      session: {
        create: {
          before: async session => {
            const eligible = await env.DB.prepare(`
              SELECT 1 AS allowed FROM user u
              LEFT JOIN profiles p ON p.user_id = u.id
              WHERE u.id = ? AND u.email_verified = 1 AND COALESCE(p.suspended, 0) = 0
                AND NOT EXISTS (
                  SELECT 1 FROM registration_grants WHERE user_id = u.id AND purpose = 'registration' AND completed_at IS NULL
                )
            `).bind(session.userId).first()
            if (!eligible) return false
            return { data: { ...session, ipAddress: null, userAgent: null } }
          },
          after: async session => {
            const action: DisclosureAction = registrationPurpose === 'recovery'
              ? 'account_recovered'
              : registrationPurpose === 'registration' || userCreated
                ? 'account_registered'
                : 'login_succeeded'
            await disclosureForUser(env.DB, request, action, session.userId).run()
          },
        },
      },
      user: {
        create: { before: async user => {
          if (!user.emailVerified || !await enabled(env, 'registrations')) return false
          userCreated = true
          return { data: { ...user, email: user.email.toLowerCase(), name: '', image: null } }
        } },
        update: {
          before: async (user, ctx) => {
            previousEmail = undefined
            if (typeof user.email !== 'string') return
            const userId = ctx?.context.session?.user.id
            if (!userId) return
            const existing = await env.DB.prepare('SELECT email FROM user WHERE id = ?')
              .bind(userId).first<string>('email')
            if (existing && existing !== user.email) previousEmail = { userId, email: existing }
          },
          after: async user => {
            const previous = previousEmail
            previousEmail = undefined
            if (previous && previous.userId === user.id && previous.email !== user.email) {
              await disclosureSnapshot(env.DB, request, 'email_changed', user.id, user.email)
            }
          },
        },
      },
    },
    plugins: [passkey({
      rpID: origin.hostname,
      rpName: 'Zatubaku',
      origin: origin.origin,
      registration: {
        requireSession: false,
        resolveUser: async ({ ctx }) => {
          const grant = await registrationGrant(env, ctx.headers)
          if (!grant || (grant.purpose === 'registration' && !await enabled(env, 'registrations'))) {
            throw new APIError('UNAUTHORIZED', { message: 'メールアドレスの確認が必要です。' })
          }
          ctx.query = { ...ctx.query, context: grant.tokenHash }
          return { id: grant.id, name: grant.email }
        },
        afterVerification: async ({ ctx, user, verification, context }) => {
          const session = await getAuthoritativeSessionFromCtx(ctx)
          if (session) {
            if (session.user.id === user.id && session.user.emailVerified && !ctx.body.createSession) return
            throw new APIError('FORBIDDEN', { message: '現在のログイン状態では新規登録を完了できません。' })
          }
          const grant = await registrationGrant(env, ctx.headers)
          if (!onRegistrationClaim || !ctx.body.createSession || !grant || grant.id !== user.id || context !== grant.tokenHash) {
            throw new APIError('FORBIDDEN', { message: 'メールアドレスを確認してからパスキーを登録してください。' })
          }
          if (grant.purpose === 'recovery') {
            const credentialId = verification.registrationInfo?.credential.id
            if (ctx.body.name || !credentialId || !await claimRecovery(env, grant.id, grant.tokenHash, credentialId)) {
              throw new APIError('FORBIDDEN', { message: 'アカウント復旧を完了できませんでした。' })
            }
            registrationPurpose = grant.purpose
            onRegistrationClaim(grant)
            return { name: '__zatubaku_recovery__' }
          }
          if (!await claimRegistration(env, grant.id, grant.tokenHash)) {
            throw new APIError('FORBIDDEN', { message: '新規登録を完了できませんでした。' })
          }
          registrationPurpose = grant.purpose
          onRegistrationClaim(grant)
        },
      },
    })],
  })
}
