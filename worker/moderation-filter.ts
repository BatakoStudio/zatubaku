import { moderationDictionary } from './moderation-dictionary'

export type PublicPostText = {
  title: string
  body: string
  tags: readonly string[]
}

export type ModerationField = 'title' | 'body' | 'tags'
export type ModerationMatch = {
  field: ModerationField
  tagIndex?: number
  start?: number
  end?: number
}

export function normalizeModerationText(value: string) {
  return value.normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ]/gu, char => String.fromCharCode(char.charCodeAt(0) - 0x60))
    .replace(/\p{Cf}/gu, '')
    .replace(/\p{M}/gu, '')
    .replace(/[◯○〇●□＊*]/gu, ' maskmarker ')
    .replace(/[\p{Cc}\p{P}\p{S}\p{Z}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

type SourceRange = { start: number; end: number }
type NormalizedRange = SourceRange
type NormalizedAtom = SourceRange & { char: string }

const graphemeSegmenter = typeof Intl.Segmenter === 'undefined'
  ? undefined
  : new Intl.Segmenter('ja', { granularity: 'grapheme' })

function normalizeWithOffsets(value: string) {
  if (!graphemeSegmenter) {
    return { text: normalizeModerationText(value), sourceRanges: undefined }
  }
  const atoms: NormalizedAtom[] = []
  const append = (text: string, start: number, end: number) => {
    for (const char of text) atoms.push({ char, start, end })
  }
  for (const { segment, index } of graphemeSegmenter.segment(value)) {
    const end = index + segment.length
    for (const normalized of segment.normalize('NFKC').toLowerCase()) {
      if (/[\p{Cf}\p{M}]/u.test(normalized)) continue
      const folded = normalized.replace(/[ァ-ヶ]/gu, char =>
        String.fromCharCode(char.charCodeAt(0) - 0x60))
      for (const char of folded) {
        if (/[◯○〇●□＊*]/u.test(char)) append(' maskmarker ', index, end)
        else if (/[\p{Cc}\p{P}\p{S}\p{Z}]/u.test(char)) append(' ', index, end)
        else append(char, index, end)
      }
    }
  }

  let text = ''
  const sourceRanges: SourceRange[] = []
  let separator: SourceRange | undefined
  const appendOutput = (char: string, range: SourceRange) => {
    text += char
    for (let unit = 0; unit < char.length; unit++) sourceRanges.push(range)
  }
  for (const atom of atoms) {
    if (/\s/u.test(atom.char)) {
      if (text) {
        separator = separator
          ? { start: separator.start, end: atom.end }
          : { start: atom.start, end: atom.end }
      }
      continue
    }
    if (separator) {
      appendOutput(' ', separator)
      separator = undefined
    }
    appendOutput(atom.char, atom)
  }

  const expected = normalizeModerationText(value)
  return {
    text: expected,
    sourceRanges: text === expected ? sourceRanges : undefined,
  }
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const leetspeak: Record<string, string> = {
  a: 'a4', b: 'b8', e: 'e3', g: 'g9', i: 'i1', o: 'o0', s: 's5', t: 't7',
}

function phrasePattern(value: string) {
  const chars = [...normalizeModerationText(value).replaceAll(' ', '')]
  const pattern = chars.map(char => {
    const alternatives = leetspeak[char]
    return alternatives ? `[${alternatives}]` : escapeRegex(char)
  }).join('')
  return new RegExp(pattern, 'gu')
}

function compactWithOffsets(value: string) {
  let compact = ''
  const offsets: number[] = []
  for (let index = 0; index < value.length;) {
    const char = String.fromCodePoint(value.codePointAt(index)!)
    if (char !== ' ') {
      compact += char
      for (let unit = 0; unit < char.length; unit++) offsets.push(index + unit)
    }
    index += char.length
  }
  return { text: compact, offsets }
}

type CompactText = ReturnType<typeof compactWithOffsets>
type CompiledRule = (text: string, compact: CompactText, anchors: Set<string>) => NormalizedRange[]

function phraseAnchors(value: string) {
  const compact = normalizeModerationText(value).replaceAll(' ', '')
  const chars = [...compact]
  if (chars.length < 2) return [compact]
  const alternatives = (char: string) => [...(leetspeak[char] ?? char)]
  return alternatives(chars[0]).flatMap(first => alternatives(chars[1]).map(second => first + second))
}

const compiledRules: CompiledRule[] = moderationDictionary.map(rule => {
  if (rule.match === 'exact') {
    const expected = normalizeModerationText(rule.value)
    return text => text === expected ? [{ start: 0, end: text.length }] : []
  }
  if (rule.match === 'contains') {
    const expected = normalizeModerationText(rule.value)
    return text => {
      const ranges: NormalizedRange[] = []
      for (let start = text.indexOf(expected); start !== -1; start = text.indexOf(expected, start + expected.length)) {
        ranges.push({ start, end: start + expected.length })
      }
      return ranges
    }
  }
  if (rule.match === 'word' || rule.match === 'phrase') {
    const pattern = phrasePattern(rule.value)
    const anchors = phraseAnchors(rule.value)
    const latinPhrase = /[a-z]/i.test(rule.value)
    return (text, compact, candidates) => {
      if (!anchors.some(anchor => candidates.has(anchor))) return []
      const ranges: NormalizedRange[] = []
      pattern.lastIndex = 0
      for (const match of compact.text.matchAll(pattern)) {
        const start = compact.offsets[match.index!]
        const end = compact.offsets[match.index! + match[0].length - 1] + 1
        const before = text.slice(0, start)
        const after = text.slice(end)
        if ((rule.match === 'word' || latinPhrase) && /[\p{L}\p{N}]$/u.test(before)) continue
        const continuesWord = /^[\p{L}\p{N}]/u.test(after)
        const latinOrDigitSuffix = /^[\p{Script=Latin}\p{N}]/u.test(after)
        const repeatedJapanesePhrase = rule.match === 'phrase' && !latinPhrase &&
          compact.text.startsWith(match[0], match.index! + match[0].length)
        if (continuesWord && (rule.match === 'word' || latinPhrase || !latinOrDigitSuffix) &&
          !repeatedJapanesePhrase) continue
        ranges.push({ start, end })
      }
      return ranges
    }
  }
  const pattern = new RegExp(rule.value, 'gu')
  return text => [...text.matchAll(pattern)]
    .filter(match => match[0].length > 0)
    .map(match => ({ start: match.index!, end: match.index! + match[0].length }))
})

export function findProhibitedPostText(post: PublicPostText): ModerationMatch[] {
  const inputs: { field: ModerationField; original: string; tagIndex?: number }[] = [
    { field: 'title' as const, original: post.title },
    { field: 'body' as const, original: post.body },
    ...post.tags.map((original, tagIndex) => ({ field: 'tags' as const, original, tagIndex })),
  ]
  const fields = inputs.map(field => {
    const normalized = normalizeWithOffsets(field.original)
    return {
      ...field,
      text: normalized.text,
      sourceRanges: normalized.sourceRanges,
      compact: compactWithOffsets(normalized.text),
    }
  })
  const anchors = new Set<string>()
  for (const field of fields) {
    const chars = [...field.compact.text]
    for (let index = 0; index < chars.length; index++) {
      anchors.add(chars[index])
      if (index + 1 < chars.length) anchors.add(chars[index] + chars[index + 1])
    }
  }
  const matches: ModerationMatch[] = []
  const seen = new Set<string>()
  for (const field of fields) {
    for (const find of compiledRules) {
      for (const range of find(field.text, field.compact, anchors)) {
        const first = field.sourceRanges?.[range.start]
        const last = field.sourceRanges?.[range.end - 1]
        const start = first?.start
        const end = last?.end
        const key = `${field.field}:${field.tagIndex ?? ''}:${start ?? ''}:${end ?? ''}`
        if (seen.has(key)) continue
        seen.add(key)
        matches.push({
          field: field.field,
          ...(field.tagIndex === undefined ? {} : { tagIndex: field.tagIndex }),
          ...(start === undefined || end === undefined ? {} : { start, end }),
        })
      }
    }
  }
  const fieldOrder: Record<ModerationField, number> = { title: 0, body: 1, tags: 2 }
  return matches.sort((a, b) =>
    fieldOrder[a.field] - fieldOrder[b.field] ||
    (a.tagIndex ?? -1) - (b.tagIndex ?? -1) ||
    (a.start ?? -1) - (b.start ?? -1) ||
    (a.end ?? -1) - (b.end ?? -1),
  ).slice(0, 50)
}

export function hasProhibitedPostText(post: PublicPostText) {
  return findProhibitedPostText(post).length > 0
}
