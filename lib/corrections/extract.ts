// Turning candidates into rules: one tool-less model call per batch. Only the candidates' own text is sent —
// never the rest of their sessions, and never another session's text.
import type { ModelAsk } from '../plugins/modelService'
import { parseJsonObject } from '../oneShotLlm'
import { correctionText } from './detect'
import type { CorrectionCandidate, CorrectionTrigger } from './types'

export const EXTRACT_BATCH = 20
export const RULE_MAX_CHARS = 200
export const correctionsModel = (): string => process.env.BRUMBY_CORRECTIONS_MODEL?.trim() || 'claude-haiku-5-5'

export type ExtractedCorrection = { candidateId: string; isCorrection: boolean; rule: string; appliesWhen: CorrectionTrigger; scope: 'repo' | 'global' }

const SYSTEM = [
  'You read short exchanges between a person and a coding agent and decide whether the person was correcting the agent.',
  'A correction is pushback on something the agent did or said: a wrong approach, an unwanted change, a forgotten instruction, a broken result.',
  'A new request, a follow-up task, a question, a bug report about pre-existing code, or approval is NOT a correction.',
  'For each correction, write the lesson as one imperative rule an agent could follow next time, at most 200 characters, general enough to apply again but specific to what was corrected ("Reuse existing helpers in lib/ before writing new ones", not "Fix the bug").',
  'Say when it applies: keywords (a few words a future request would contain), paths (files or directories, if any), tools (tool names, if any).',
  'scope is "global" when the lesson is about how this person likes agents to work anywhere, "repo" when it is about this codebase.',
  'Reply with JSON only: {"results":[{"id":"…","isCorrection":true|false,"rule":"…","keywords":[],"paths":[],"tools":[],"scope":"repo"|"global"}]} with one entry per exchange, in order.',
].join('\n')

export function extractPrompt(candidates: readonly CorrectionCandidate[]): string {
  return candidates
    .map((candidate) =>
      [
        `### id: ${candidate.id}`,
        `Agent's reply before (end of it): ${candidate.prior.slice(-1200) || '(none recorded)'}`,
        candidate.interrupted ? 'The person interrupted the agent before writing:' : 'The person then wrote:',
        correctionText(candidate.prompt),
      ].join('\n'),
    )
    .join('\n\n')
}

const strings = (value: unknown, max: number, each = 80): string[] =>
  Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, each))
        .slice(0, max)
    : []

/** The model's answer for each candidate it was asked about. Anything malformed, or about another id, is dropped. */
export function parseExtraction(text: string, candidates: readonly CorrectionCandidate[]): ExtractedCorrection[] {
  const parsed = parseJsonObject(text) as { results?: unknown } | null
  if (!parsed || !Array.isArray(parsed.results)) return []
  const ids = new Set(candidates.map((candidate) => candidate.id)),
    seen = new Set<string>()
  const out: ExtractedCorrection[] = []
  for (const raw of parsed.results as Record<string, unknown>[]) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !ids.has(raw.id) || seen.has(raw.id)) continue
    seen.add(raw.id)
    const rule = typeof raw.rule === 'string' ? raw.rule.replace(/\s+/g, ' ').trim().slice(0, RULE_MAX_CHARS) : ''
    const isCorrection = raw.isCorrection === true && rule.length >= 8
    out.push({
      candidateId: raw.id,
      isCorrection,
      rule,
      scope: raw.scope === 'global' ? 'global' : 'repo',
      appliesWhen: { keywords: strings(raw.keywords, 8, 40), paths: strings(raw.paths, 6, 200), tools: strings(raw.tools, 6, 60) },
    })
  }
  return out
}

export async function extractCorrections(candidates: readonly CorrectionCandidate[], ask: ModelAsk, signal?: AbortSignal): Promise<ExtractedCorrection[]> {
  if (!candidates.length) return []
  const text = await ask({ system: SYSTEM, prompt: extractPrompt(candidates), signal, model: correctionsModel() })
  return parseExtraction(text, candidates)
}
