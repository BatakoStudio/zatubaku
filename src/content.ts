export const categories = ['動物', '宇宙', '言葉', '食べ物', '科学', '日常', '植物', '歴史', '地理', '文化', '技術'] as const

export const reportReasons = {
  misinformation: '誤情報',
  copyright: '著作権侵害',
  privacy: '個人情報・プライバシー侵害',
  abuse: '誹謗中傷',
  inappropriate: '不適切な内容',
  spam: 'スパム・宣伝',
  other: 'その他',
} as const


export const limits = { title: 70, body: 1200, tags: 5, reportAgeHours: 24 }

export interface Card {
  id: string
  title: string
  category: string
  kind: 'official' | 'member' | 'ai'
}

export interface Post extends Card {
  body: string
  tags: string[]
  source: string
}

export interface OwnPost extends Post {
  status: 'draft' | 'public' | 'hidden' | 'deleted'
  hideAt: number | null
  hiddenReason: string | null
  moderationReason: string | null
  review: { state: string; reason: string | null; payload: Pick<Post, 'title' | 'body' | 'category' | 'tags' | 'source'> } | null
  biteCounts: { named: number; anonymous: number }
}
