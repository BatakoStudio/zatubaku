import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const directory = new URL('../worker/', import.meta.url).href
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(directory) && specifier.startsWith('.') && !specifier.endsWith('.ts')) {
      return next(specifier + '.ts', context)
    }
    return next(specifier, context)
  },
})
const { findProhibitedPostText, hasProhibitedPostText, normalizeModerationText } =
  await import('../worker/moderation-filter.ts')
const { moderationDictionary } = await import('../worker/moderation-dictionary.ts')
hook.deregister()

const post = (body, extra = {}) => ({ title: '', body, tags: [], ...extra })

test('moderation normalization handles compatibility forms and invisible characters without mutating input', () => {
  const original = 'ＫＹＳ\u200B'
  assert.equal(normalizeModerationText(original), 'kys')
  assert.equal(normalizeModerationText('ブッ殺す'), 'ぶっ殺す')
  assert.equal(original, 'ＫＹＳ\u200B')
})

test('the curated dictionary has substantial coverage across severe-abuse categories', () => {
  assert.ok(moderationDictionary.length >= 150)
  assert.equal(new Set(moderationDictionary.map(rule => rule.id)).size, moderationDictionary.length)
  for (const category of ['threat', 'harassment', 'discrimination', 'self_harm', 'sexual_abuse', 'defamation', 'privacy']) {
    assert.ok(moderationDictionary.some(rule => rule.category === category), category)
  }
})

test('high-confidence Japanese and English expressions are detected with common obfuscations', () => {
  for (const body of [
    '死ね', '氏ね', '市ね', '詩ね', 'タヒね', 'ﾀﾋね', '4ね', '死 ね',
    '死\u200Bね', 'ふが死ねa', '殺す', '56す', '５６・す', '５\u200B６す', '殺◯', '殺◯す', '殺◯すぞ',
    '自殺しろ', 'KYS', 'k\u200By\u200Bs', 'K.Y.S.', 'kill yourself', 'k1ll yourself',
    'お前を５６・すぞ', 'ぶっ56す', 'you are a nigger', 'you are a bitch',
    'i will publish your address', 'shine', 'sh1n3', 's.h.i.n.e', 's h i n e',
    'omae wa shine', 'shine yo', 'shindekure', 'korosu', 'omae wo korosu',
    'jisatsu shiro', 'jibun de shine', 'you re a chink', 'you stupid faggot',
    'go hang yourself', 'i will shoot you', 'i will doxx you',
  ]) {
    assert.equal(hasProhibitedPostText(post(body)), true, body)
  }
})

test('ordinary trivia and substrings of short English terms are not rejected', () => {
  for (const body of [
    '歴史上、敵を殺すことは禁じられていました。',
    '死ねば植物も土に戻ります。',
    'The skyline is beautiful.',
    'Let your light shine.',
    'The sun shines brightly.',
    'I love the sunshine.',
    'This acronym appears inside a longer token: skys.',
    'I can help you skill yourself in this subject.',
    'Medical history discusses the term kill, not a threat.',
    'レイプという犯罪についての歴史的な解説。',
    '障害についての医学的な説明。',
  ]) {
    assert.equal(hasProhibitedPostText(post(body)), false, body)
  }
})

test('maximum-size post text is checked without crossing field boundaries', () => {
  assert.equal(hasProhibitedPostText(post('あ'.repeat(1200))), false)
  assert.equal(hasProhibitedPostText(post(`${'あ'.repeat(1190)}殺◯す`)), true)
})

test('moderation reports original-text ranges without returning matched wording', () => {
  const body = '無害な前置き 死\u200Bね。'
  assert.deepEqual(findProhibitedPostText(post(body)), [{
    field: 'body',
    start: body.indexOf('死'),
    end: body.indexOf('ね') + 1,
  }])
  assert.deepEqual(findProhibitedPostText(post('通常の本文', {
    tags: ['通常', 'K.Y.S.'],
  })), [{ field: 'tags', tagIndex: 1, start: 0, end: 5 }])
  const repeated = '死ね'.repeat(9)
  assert.deepEqual(findProhibitedPostText(post(repeated)), Array.from({ length: 9 }, (_, index) => ({
    field: 'body',
    start: index * 2,
    end: index * 2 + 2,
  })))
  const mixedJapanese = '山田shine死ねeeeeeeeeee'
  const mixedMatches = findProhibitedPostText(post(mixedJapanese))
  assert.deepEqual(mixedMatches[0], { field: 'body', start: 2, end: 7 })
})

test('public text fields are checked independently and source URLs are not treated as prose', () => {
  assert.equal(hasProhibitedPostText({ title: '殺', body: 'す', tags: [], source: '' }), false)
  assert.equal(hasProhibitedPostText({ title: 'KYS', body: '', tags: [] }), true)
  assert.equal(hasProhibitedPostText({
    title: '通常のタイトル', body: '通常の本文', tags: ['KYS'], source: '',
  }), true)
  assert.equal(hasProhibitedPostText({
    title: '通常のタイトル', body: '通常の本文', tags: [], source: 'https://example.invalid/KYS',
  }), false)
})
