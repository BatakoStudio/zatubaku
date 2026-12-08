import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers'
import type { Bindings } from './auth'
import { claimReview, finishReview, reviewAttempt, runGeneration, type Job } from './editorial'

const once = { retries: { limit: 0, delay: '1 second' }, timeout: '2 minutes' } as const

export class ArticleGenerationWorkflow extends WorkflowEntrypoint<Bindings, Job> {
  async run(event: WorkflowEvent<Job>, step: WorkflowStep) {
    await step.do('generate and store article', once, () => runGeneration(this.env, event.payload.id))
  }
}

export class ArticleReviewWorkflow extends WorkflowEntrypoint<Bindings, Job> {
  async run(event: WorkflowEvent<Job>, step: WorkflowStep) {
    const job = await step.do('claim review', once, () => claimReview(this.env, event.payload.id))
    if (!job) return
    let result = await step.do('review attempt 1', once, () => reviewAttempt(this.env, job, 1))
    if (result === 'error') {
      await step.sleep('retry delay', '30 seconds')
      result = await step.do('review attempt 2', once, () => reviewAttempt(this.env, job, 2))
    }
    await step.do('apply reviewed version', once, () => finishReview(this.env, job, result))
  }
}
