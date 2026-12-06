import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import { enabled, type Bindings } from './auth'
import { fingerprint } from './fingerprint'
import { posts } from './schema'

const model = '@cf/ibm-granite/granite-4.0-h-micro'
const slotDuration = 8 * 60 * 60 * 1000

// Add one reviewed topic per entry. Only the configured URL is stored as a source.
const topics = [
  {
    id: 'mercury-solar-day',
    source: 'https://science.nasa.gov/mercury/facts/',
    facts: '水星では、ある正午から次の正午まで地球の約176日。水星が太陽を一周するのは地球の約88日。',
  },
  {
    id: 'titan-atmosphere',
    source: 'https://science.nasa.gov/saturn/moons/titan/facts/',
    facts: 'タイタンは土星の衛星。太陽系の衛星の中で、濃い大気があると知られているのはタイタンだけ。その大気の主成分は窒素。',
  },
  {
    id: 'mars-sunset',
    source: 'https://science.nasa.gov/resource/sunset-at-mars-gale-crater-curiosity/',
    facts: 'NASAの探査車が火星の青みがかった夕焼けを撮影。細かなちりがあるため、太陽の周囲で青い光が目立つ。',
  },
]

const draft = z.object({ title: z.string().trim().min(4).max(70), body: z.string().trim().min(25).max(650) })

export async function generateTrivia(env: Bindings, scheduledTime: number) {
  if (!env.AI || !(await enabled(env, 'ai', false))) return
  if (Date.now() - scheduledTime > 20 * 60_000) return
  const slot = Math.floor(scheduledTime / slotDuration)
  for (const topic of topics) {
    // A single durable reservation per slot, including on failures and retries.
    const claim = await env.DB.prepare('INSERT OR IGNORE INTO ai_runs (slot, source) VALUES (?, ?)').bind(slot, topic.id).run()
    if (!claim.meta.changes) continue
    try {
      const response = await env.AI.run(model, {
        messages: [
          { role: 'system', content: '日本語の雑学編集担当です。提示された確認済みの事実だけを使い、聞いてわかる短文に言い換えてください。出典や事実を追加しないでください。JSONで title と body の文字列だけを返してください。' },
          { role: 'user', content: topic.facts },
        ],
        max_tokens: 360,
        temperature: 0.2,
      })
      if (typeof response !== 'object' || !response || !('response' in response) || typeof response.response !== 'string') return
      const data = draft.parse(JSON.parse(response.response))
      if (!(await enabled(env, 'ai', false))) return
      const database = drizzle(env.DB)
      const titleKey = await fingerprint(data.title)
      const [duplicate] = await database.select({ id: posts.id }).from(posts).where(eq(posts.fingerprint, titleKey)).limit(1)
      if (duplicate) return
      const now = Date.now()
      await database.insert(posts).values({
        ...data, id: crypto.randomUUID(), kind: 'ai', status: 'draft', category: '宇宙', tags: [],
        source: topic.source, fingerprint: titleKey, createdAt: now, updatedAt: now,
      })
    } catch {
      console.warn('AI draft generation stopped', topic.id)
    }
    return
  }
}
