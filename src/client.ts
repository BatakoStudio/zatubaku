import { createAuthClient } from 'better-auth/react'
import { passkeyClient } from '@better-auth/passkey/client'
import type { Card } from './content'

export const auth = createAuthClient({ plugins: [passkeyClient()] })

export interface Viewer {
  id: string
  name: string
  avatar: string
  admin: boolean
  googleLinked: boolean
}

export interface Config {
  auth: boolean
  google: boolean
  emailRegistration: boolean
  recovery: boolean
  turnstile: string
}

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const detail = await response.json().catch(() => null) as { error?: string } | null
    throw new Error(detail?.error ?? '通信に失敗しました。')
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
