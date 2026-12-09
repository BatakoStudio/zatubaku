import { createAuthClient } from 'better-auth/react'
import { passkeyClient } from '@better-auth/passkey/client'
import type { Card } from './content'

export const auth = createAuthClient({ plugins: [passkeyClient()] })

export interface Viewer {
  id: string
  admin: boolean
  googleLinked: boolean
  moderationUnread?: number
}

export interface Config {
  auth: boolean
  google: boolean
  emailRegistration: boolean
  recovery: boolean
  contact: boolean
  turnstile: string
}

export type ModerationMatch = {
  field: 'title' | 'body' | 'tags'
  tagIndex?: number
  start?: number
  end?: number
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly matches: ModerationMatch[] = [],
    readonly canOverrideReviewLimit = false,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

function parseModerationMatches(value: unknown): ModerationMatch[] {
  if (!Array.isArray(value)) return []
  const isNonNegativeInteger = (item: unknown): item is number =>
    typeof item === 'number' && Number.isInteger(item) && item >= 0
  return value.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object') return []
    const match = item as Record<string, unknown>
    const field = match.field
    if (field !== 'title' && field !== 'body' && field !== 'tags') return []
    const tagIndex = match.tagIndex
    const start = match.start
    const end = match.end
    if ((start === undefined) !== (end === undefined)) return []
    if (tagIndex !== undefined && !isNonNegativeInteger(tagIndex)) return []
    if (start !== undefined && !isNonNegativeInteger(start)) return []
    if (end !== undefined && !isNonNegativeInteger(end)) return []
    if (start !== undefined && end !== undefined && end < start) return []
    const parsed: ModerationMatch = {
      field,
      ...(tagIndex === undefined ? {} : { tagIndex }),
      ...(start === undefined || end === undefined ? {} : { start, end }),
    }
    return [parsed]
  }).slice(0, 50)
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const detail = await response.json().catch(() => null) as {
      error?: unknown; code?: unknown; matches?: unknown; canOverrideReviewLimit?: unknown
    } | null
    const code = typeof detail?.code === 'string' ? detail.code : undefined
    throw new ApiError(
      typeof detail?.error === 'string' ? detail.error : '通信に失敗しました。',
      code,
      code === 'POST_TEXT_MODERATION' ? parseModerationMatches(detail?.matches) : [],
      code === 'REVIEW_SUBMISSION_LIMIT' && detail?.canOverrideReviewLimit === true,
    )
  }
  return response.json() as Promise<T>
}

let guestId: string | undefined

export function getGuestId() {
  if (guestId) return guestId
  const key = 'zatubaku-guest-id'
  try {
    const saved = localStorage.getItem(key)
    if (saved && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(saved)) return saved
    guestId = crypto.randomUUID()
    localStorage.setItem(key, guestId)
    const savedId = guestId
    guestId = undefined
    return savedId
  } catch {
    return guestId ??= crypto.randomUUID()
  }
}

export function readGuestIds(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem('zatubaku-eaten') || '[]')
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string =>
      typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)))] : []
  } catch {
    return []
  }
}

export function saveGuestIds(ids: string[]) {
  localStorage.setItem('zatubaku-eaten', JSON.stringify(ids))
}

export type FeedResponse = { items: Card[]; cursor: string | null }
