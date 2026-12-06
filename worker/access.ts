import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { posts } from './schema'

export const cardFields = {
  id: posts.id,
  title: posts.title,
  category: posts.category,
}

export const publicFields = {
  ...cardFields,
  body: posts.body,
  tags: posts.tags,
  source: posts.source,
  kind: posts.kind,
}

export function visible(now = Date.now()) {
  return and(
    eq(posts.status, 'public'),
    or(isNull(posts.hideAt), sql`${posts.hideAt} > ${now}`),
  )!
}
