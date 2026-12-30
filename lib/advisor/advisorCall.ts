// One advisor consultation: a tool-less, single-turn call that sees only the prompt it is handed and leaves nothing
// in any session store. Claude goes through Brumby's one-shot query, Codex through `codex exec --ephemeral`
// in a read-only sandbox and an empty directory. Other providers are refused by name rather than guessed at.
import { defaultReviewerFor, type SecondOpinionReviewer } from '../secondOpinion/review'
import { ReviewerUnavailableError, SECOND_OPINION_DEFAULT_MODELS, runCodexOneShot } from '../secondOpinion/reviewers'
import type { AdvisorModelRef } from './config'

export const ADVISOR_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: { advice: { type: 'string', description: 'The advice, in Markdown.' } },
  required: ['advice'],
  additionalProperties: false,
}

/** The advisor cannot be reached or is not supported; the executor is told why and carries on. */
export class AdvisorUnavailableError extends Error {}

export type AdvisorAnswer = { text: string; provider: string; model: string }
export type AdvisorCaller = (ref: AdvisorModelRef, prompt: string, signal: AbortSignal) => Promise<AdvisorAnswer>

const family = (provider: string): SecondOpinionReviewer | null =>
  provider === 'claude' || provider === 'claude-acp' ? 'claude' : provider === 'codex' || provider === 'codex-acp' ? 'codex' : null

/** The other family from the one asking: a Claude session consults Codex and anything else consults Claude. */
export function defaultAdvisorFor(askingProvider: string | undefined): AdvisorModelRef {
  const reviewer = defaultReviewerFor(askingProvider)
  return { provider: reviewer, model: SECOND_OPINION_DEFAULT_MODELS[reviewer] || undefined }
}

function adviceFrom(value: unknown): string {
  const advice = value && typeof value === 'object' ? (value as { advice?: unknown }).advice : undefined
  if (typeof advice === 'string' && advice.trim()) return advice.trim()
  throw new Error('The advisor returned no advice.')
}

/** Providers reached through their own CLI, one turn, no tools (lib/advisor/cliOneShot.ts). OpenCode is not among them: it keeps every run as a session and takes no stdin. */
export const CLI_ADVISOR_PROVIDERS = ['pi', 'copilot'] as const

async function callThroughCli(ref: AdvisorModelRef, prompt: string, signal: AbortSignal): Promise<AdvisorAnswer> {
  const { runPiOneShot, runCopilotOneShot, CliUnavailableError } = await import('./cliOneShot')
  try {
    const text =
      ref.provider === 'pi'
        ? await runPiOneShot({ prompt, model: ref.model, effort: ref.effort, signal })
        : await runCopilotOneShot({ prompt, model: ref.model, signal })
    return { text, provider: ref.provider, model: ref.model || `${ref.provider} default` }
  } catch (error) {
    if (error instanceof CliUnavailableError) throw new AdvisorUnavailableError(error.message)
    throw error
  }
}

export const callAdvisorModel: AdvisorCaller = async (ref, prompt, signal) => {
  if ((CLI_ADVISOR_PROVIDERS as readonly string[]).includes(ref.provider)) return callThroughCli(ref, prompt, signal)
  const kind = family(ref.provider)
  if (!kind) throw new AdvisorUnavailableError(`${ref.provider} cannot act as the advisor yet. Choose Claude, Codex, Pi or Copilot.`)
  const model = ref.model || SECOND_OPINION_DEFAULT_MODELS[kind]
  if (kind === 'claude') {
    const { runStructuredQuery, parseJsonObject } = await import('../oneShotLlm')
    const result = await runStructuredQuery({ prompt, schema: ADVISOR_SCHEMA, model, signal })
    // Without structured output the model's own text is still the advice.
    const parsed = result.structuredOutput ?? parseJsonObject(result.text)
    return { text: parsed ? adviceFrom(parsed) : result.text.trim() || adviceFrom(null), provider: ref.provider, model }
  }
  try {
    return {
      text: adviceFrom(await runCodexOneShot({ prompt, model, signal, schema: ADVISOR_SCHEMA, scratchPrefix: 'brumby-advisor-' })),
      provider: ref.provider,
      model: model || 'codex default',
    }
  } catch (error) {
    if (error instanceof ReviewerUnavailableError) throw new AdvisorUnavailableError(error.message)
    throw error
  }
}
