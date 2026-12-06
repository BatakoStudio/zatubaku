import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { passkey } from '@better-auth/passkey'
import { drizzle } from 'drizzle-orm/d1'
import { authSchema } from './schema'

export interface Bindings {
  DB: D1Database
  AI?: Ai
  READ_LIMIT: RateLimit
  WRITE_LIMIT: RateLimit
  APP_ORIGIN?: string
  BETTER_AUTH_SECRET?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  TURNSTILE_SECRET?: string
  TURNSTILE_SITE_KEY?: string
  ADMIN_USER_IDS?: string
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

export function createAuth(env: Bindings) {
  if (!authEnabled(env)) return null
  const origin = getOrigin(env)
  return betterAuth({
    appName: 'Zatubaku',
    baseURL: origin.origin,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [origin.origin],
    database: drizzleAdapter(drizzle(env.DB), { provider: 'sqlite', schema: authSchema }),
    socialProviders: googleEnabled(env) ? {
      google: {
        clientId: env.GOOGLE_CLIENT_ID!,
        clientSecret: env.GOOGLE_CLIENT_SECRET!,
        mapProfileToUser: () => ({ name: 'ザツバクの仲間' }),
      },
    } : {},
    account: {
      accountLinking: { enabled: false },
      storeStateStrategy: 'cookie',
    },
    user: { deleteUser: { enabled: true } },
    session: { expiresIn: 60 * 60 * 24 * 14 },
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
            const suspended = await env.DB.prepare('SELECT suspended FROM profiles WHERE user_id = ?')
              .bind(session.userId).first<number>('suspended')
            if (suspended) return false
            return { data: { ...session, ipAddress: null, userAgent: null } }
          },
        },
      },
      user: {
        create: { before: async user => await enabled(env, 'registrations') ? { data: { ...user, image: null } } : false },
      },
    },
    plugins: [passkey({ rpID: origin.hostname, rpName: 'Zatubaku', origin: origin.origin })],
  })
}
