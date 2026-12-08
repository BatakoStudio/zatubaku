import { z } from 'zod'
import { categories, limits } from '../src/content'
import type { Bindings } from './auth'
import { parseReviewVerdict, reviewPrompt } from './moderation-policy'

export const models = [
  '@cf/qwen/qwen3-30b-a3b-fp8',
  '@cf/ibm-granite/granite-4.0-h-micro',
] as const
export const modelSchema = z.enum(models)
export const generationPromptVersion = 'trivia-v1'
export const dayMs = 86_400_000
export const utcDay = (time = Date.now()) => Math.floor(time / dayMs)

export const article = z.object({
  title: z.string().trim().min(1).max(limits.title),
  body: z.string().trim().min(1).max(limits.body),
  category: z.enum(categories),
  tags: z.array(z.string().trim().min(1).max(20)).max(limits.tags),
  source: z.string().max(400),
})
const generationPrompt = `親しみやすい短い日本語の雑学を1件作る。生命、身体、財産に危害を及ぼすテーマや権利侵害の懸念がある題材は避ける。知らないことを断定しない。出典やURLを捏造しない。JSONのみ返す。title、body、category、tags を含める。titleは70字以内、bodyは1200字以内、tagsは5件以内（各20字以内）。categoryは次から選ぶ: ${categories.join('、')}。`

export function modelError(error: unknown) {
  if (error instanceof z.ZodError) return 'invalid_fields'
  if (error instanceof SyntaxError) return 'invalid_json'
  if (error instanceof Error && error.message === 'invalid_model_response') return 'empty_response'
  if (error instanceof Error && error.message === 'truncated_model_response') return 'truncated_response'
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  const message = error instanceof Error ? error.message : ''
  for (const value of ['3036', '5007', '3042', '5028', '5035', '3007', '3040']) {
    if (code === value || new RegExp(`(?:^|[ :])${value}(?=:|$)`).test(message)) {
      if (value === '3036') return 'provider_budget'
      if (value === '3007') return 'provider_timeout'
      if (value === '3040') return 'provider_busy'
      return 'model_unavailable'
    }
  }
  return 'model_response_or_request_failed'
}

export async function stopAIForToday(env: Bindings) {
  const now = Date.now()
  await env.DB.prepare("INSERT OR IGNORE INTO ai_usage VALUES (?, ?, '', 'provider_budget', 0, ?)")
    .bind(`provider-budget-${utcDay(now)}`, utcDay(now), now).run()
}

export async function reserveAI(env: Bindings, id: string, model: string, kind: string) {
  if (!env.AI || !modelSchema.safeParse(model).success) return null
  // Conservative per-request estimate, including bounded output and prompt overhead.
  const neurons = model === models[0] ? 120 : 60
  const cap = kind === 'report' ? 9000 : kind === 'member' ? 7500 : kind === 'ai' ? 5000 : 3500
  const now = Date.now()
  return env.DB.prepare(`
    INSERT OR IGNORE INTO ai_usage (id, day, model, kind, neurons, created_at)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6
    WHERE (SELECT coalesce(sum(neurons), 0) FROM ai_usage WHERE day = ?2) + ?5 <= ?7
      AND NOT EXISTS (SELECT 1 FROM ai_usage WHERE id = ?8)
      AND NOT EXISTS (
        SELECT 1 FROM ai_reviews WHERE state IN ('queued', 'running') AND
          ((?4 = 'generation' AND kind IN ('member','report')) OR
           (?4 = 'ai' AND kind IN ('member','report') AND state = 'queued'))
      )
    RETURNING id
  `).bind(id, utcDay(now), model, kind, neurons, now, cap, `provider-budget-${utcDay(now)}`).first()
}

export async function infer(env: Bindings, model: string, purpose: 'generate' | 'review', input: string) {
  const response = await env.AI!.run(model as keyof AiModels, {
    messages: [
      { role: 'system', content: purpose === 'generate' ? generationPrompt : reviewPrompt },
      { role: 'user', content: input },
    ],
    max_tokens: purpose === 'generate' ? 900 : 400,
    temperature: purpose === 'generate' ? 0.7 : 0.1,
    response_format: { type: 'json_object' },
  } as never)
  return parseModelResponse(response)
}

function parseModelResponse(response: unknown) {
  if (!response || typeof response !== 'object') throw new Error('invalid_model_response')
  let value: unknown
  if ('choices' in response && Array.isArray(response.choices)) {
    const choice = response.choices[0]
    if (choice?.finish_reason === 'length') throw new Error('truncated_model_response')
    value = choice?.message?.content
  } else if ('response' in response) {
    value = response.response
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
  if (typeof value !== 'string' || !value.trim() || value.length > 16_384) {
    throw new Error('invalid_model_response')
  }
  const trimmed = value.trim()
  const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed)
  return JSON.parse(fenced?.[1] ?? trimmed) as unknown
}

export async function generateArticle(env: Bindings, model: string, seed: string) {
  return article.omit({ source: true }).strict().parse(await infer(env, model, 'generate', seed))
}

export async function reviewArticle(env: Bindings, model: string, payload: string) {
  return parseReviewVerdict(await infer(env, model, 'review', payload))
}

export async function probeModel(env: Bindings, model: string, purpose: 'generation' | 'review') {
  if (!env.AI) return 'binding_unavailable'
  if (!await reserveAI(env, crypto.randomUUID(), model, 'model_test')) return 'unavailable'
  try {
    if (purpose === 'generation') await generateArticle(env, model, 'テスト用。身近な科学の雑学。')
    else {
      const sample = JSON.stringify({ title: '水は凍ると膨らむ', body: '水は凍ると体積が増えます。', category: '科学', tags: [], source: '' })
      if ((await reviewArticle(env, model, sample)).decision !== 'approved') return 'unexpected_decision'
    }
    return 'passed'
  } catch (error) {
    const cause = modelError(error)
    if (cause === 'provider_budget') await stopAIForToday(env)
    return cause
  }
}


// Expose the model that passed local checks. Keep the other model ID in
// modelSchema so previously queued jobs can still resolve their saved model.
export const selectableModels = {
  generation: [models[1]],
  review: [models[1]],
}
