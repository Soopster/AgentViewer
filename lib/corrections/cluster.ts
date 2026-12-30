// Clustering corrections into rules, and choosing which rules a turn is shown. Pure: no Node imports.
import { jaccardSimilarity, searchTokens } from '../textSimilarity'
import type { CorrectionRule, CorrectionTrigger } from './types'

/** Two phrasings of one correction share at least this much of their wording. */
export const MERGE_SIMILARITY = 0.35
/** Lower, when they also share a trigger (a path, a tool or a keyword). */
export const MERGE_SIMILARITY_WITH_TRIGGER = 0.2

const tokenSet = (text: string) => new Set(searchTokens(text))
const lower = (values: readonly string[]) => values.map((value) => value.toLowerCase())
const shares = (a: readonly string[], b: readonly string[]) => {
  const set = new Set(lower(a))
  return lower(b).some((value) => set.has(value))
}

export function triggersOverlap(a: CorrectionTrigger, b: CorrectionTrigger): boolean {
  return shares(a.paths, b.paths) || shares(a.tools, b.tools) || shares(a.keywords, b.keywords)
}

/** Rules a correction could belong to: its repository's and global ones. */
export const ruleInScope = (rule: Pick<CorrectionRule, 'scope' | 'repo'>, repo: string | null): boolean =>
  rule.scope === 'global' || (repo !== null && rule.repo === repo)

/** The rule a new correction restates, or null when it is a new one. */
export function matchRule(
  rules: readonly CorrectionRule[],
  correction: { text: string; appliesWhen: CorrectionTrigger; repo: string | null },
): CorrectionRule | null {
  const tokens = tokenSet(`${correction.text} ${correction.appliesWhen.keywords.join(' ')}`)
  let best: { rule: CorrectionRule; similarity: number } | null = null
  for (const rule of rules) {
    if (!ruleInScope(rule, correction.repo)) continue
    const similarity = jaccardSimilarity(tokens, tokenSet(`${rule.text} ${rule.appliesWhen.keywords.join(' ')}`))
    const needed = triggersOverlap(rule.appliesWhen, correction.appliesWhen) ? MERGE_SIMILARITY_WITH_TRIGGER : MERGE_SIMILARITY
    if (similarity >= needed && (!best || similarity > best.similarity)) best = { rule, similarity }
  }
  return best?.rule ?? null
}

export const MAX_INJECTED_RULES = 4
export const MAX_INJECTED_CHARS = 1500
/** On a session's first turn, this many standing rules are shown even without a match. */
export const STANDING_RULES = 2

const pathHit = (path: string, message: string) => {
  const needle = path
    .toLowerCase()
    .replace(/^\.?\//, '')
    .replace(/\*+/g, '')
  return needle.length >= 3 && message.includes(needle)
}

/** How relevant a rule is to a message: paths and keywords it names, then shared wording. */
export function ruleRelevance(rule: CorrectionRule, message: string): number {
  const text = message.toLowerCase()
  const paths = rule.appliesWhen.paths.filter((path) => pathHit(path, text)).length
  const keywords = rule.appliesWhen.keywords.filter((keyword) => keyword.length >= 3 && text.includes(keyword.toLowerCase())).length
  const words = tokenSet(text),
    ruleWords = tokenSet(rule.text)
  let shared = 0
  for (const word of ruleWords) if (word.length >= 4 && words.has(word)) shared++
  return paths * 3 + keywords * 2 + Math.min(shared, 3)
}

export type RuleSelection = { rules: CorrectionRule[]; text: string }

/**
 * Rules to put in front of a turn: active ones in scope that this session has not been shown (`seen` holds
 * `id@version`), relevant to the message, at most four. A session's first turn also gets its standing rules —
 * the ones with the most evidence — since nothing in a first message may name what they are about.
 */
export function selectRules(
  rules: readonly CorrectionRule[],
  input: { repo: string | null; message: string; first: boolean; seen: ReadonlySet<string> },
): RuleSelection {
  const eligible = rules.filter((rule) => rule.status === 'active' && ruleInScope(rule, input.repo) && !input.seen.has(ruleKey(rule)))
  const scored = eligible.map((rule) => ({ rule, score: ruleRelevance(rule, input.message) }))
  const relevant = scored.filter((item) => item.score >= 2).sort((a, b) => b.score - a.score || b.rule.evidence.length - a.rule.evidence.length)
  const standing = input.first
    ? scored
        .filter((item) => !relevant.includes(item))
        .sort((a, b) => b.rule.evidence.length - a.rule.evidence.length)
        .slice(0, STANDING_RULES)
    : []
  const chosen: CorrectionRule[] = []
  let chars = 0
  for (const { rule } of [...relevant, ...standing]) {
    if (chosen.length >= MAX_INJECTED_RULES || chars + rule.text.length > MAX_INJECTED_CHARS) break
    chosen.push(rule)
    chars += rule.text.length
  }
  return { rules: chosen, text: chosen.length ? formatRules(chosen) : '' }
}

export const ruleKey = (rule: Pick<CorrectionRule, 'id' | 'version'>): string => `${rule.id}@${rule.version}`

export const CORRECTIONS_TAG = 'brumby_corrections'

function formatRules(rules: readonly CorrectionRule[]): string {
  const lines = rules.map((rule) => `- ${rule.text} (corrected ${rule.evidence.length}× before)`)
  return ['The person you are working with has corrected agents on these points before. Follow them unless this request says otherwise:', ...lines].join('\n')
}
