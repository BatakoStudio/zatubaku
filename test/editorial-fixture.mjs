import { registerHooks } from 'node:module'

// Load the same TS business logic used by the Workflows inside the Worker.
// The harness supplies an isolated D1 binding; inputs to AI are mocked.
const directory = new URL('../worker/', import.meta.url).href
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(directory) && specifier.startsWith('.') && !specifier.endsWith('.ts')) {
      return next(specifier + '.ts', context)
    }
    return next(specifier, context)
  },
})
const editorial = await import('../worker/editorial.ts')
export const { selectableModels, probeModel, models } = await import('../worker/ai-models.ts')
hook.deregister()

export const { editorialTick, generateOnDemand, dispatchReviews, runGeneration, claimReview, reviewAttempt, finishReview } = editorial
export const approved = { decision: 'approved', categories: [], reason: '問題なし' }

export function aiFixture(DB, result = approved) {
  const calls = []
  const env = {
    DB,
    AI: { async run(model, input) {
      calls.push({ model, input })
      const output = typeof result === 'function' ? await result(model, input) : result
      return { response: JSON.stringify(output) }
    } },
  }
  return { env, calls }
}

export async function processReview(env, id) {
  const job = await claimReview(env, id)
  if (!job) return
  const first = await reviewAttempt(env, job, 1)
  const result = first === 'error' ? await reviewAttempt(env, job, 2) : first
  await finishReview(env, job, result)
}
