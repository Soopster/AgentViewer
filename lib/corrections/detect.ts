// Lexical pushback detection. Free and deterministic: it runs on every indexed prompt and every live turn, so it
// never calls a model. It is tuned for recall — a model decides later which candidates are real corrections —
// but it must not flood that step with "continue" and "commit and push".

export const CANDIDATE_THRESHOLD = 2

const INTERRUPT_MARKER = /^\[Request interrupted by user/i
const ROUTINE =
  /^(continue|go on|go ahead|proceed|yes|yep|ok(ay)?|sure|thanks?( you)?|great|perfect|nice|looks good|lgtm|approved|do it|do \d+|commit( and push)?( all| those| it)?|push|implement the plan\.?)[.!\s]*$/i
const POLITE_NO = /^(no (worries|problem|rush|need|way to|longer)|no,? thanks?)\b/i

type Signal = { name: string; weight: number; pattern: RegExp }
const SIGNALS: readonly Signal[] = [
  { name: 'opens with a no', weight: 3, pattern: /^(no|nope|nah|stop|wait|undo|revert|wrong)\b/i },
  { name: 'negated imperative', weight: 2.5, pattern: /^(don'?t|do not|never|please don'?t|please do not)\b/i },
  { name: 'actually', weight: 1.5, pattern: /^actually\b/i },
  { name: 'reminds of an earlier ask', weight: 2, pattern: /\b(i said|i told you|i asked( you)?|as i said|like i said|i already said|i meant)\b/i },
  { name: 'questions what was done', weight: 2, pattern: /\bwhy (did|are|were|would|is) (you|it|this|that)\b/i },
  { name: 'points at a miss', weight: 2, pattern: /\byou (didn'?t|did not|forgot|missed|broke|removed|deleted|ignored|changed|still haven'?t)\b/i },
  { name: 'not what was wanted', weight: 2, pattern: /\b(that'?s not|that is not|this is not|this isn'?t|not what i)\b/i },
  { name: 'instead', weight: 1.5, pattern: /\b(instead( of)?|rather than)\b/i },
  { name: 'reuse', weight: 2, pattern: /\b(use the existing|reuse the|there'?s already a|we already have)\b/i },
  {
    name: 'stop doing',
    weight: 2,
    pattern: /\b(don'?t|do not|stop|never) (add|create|mock|use|change|touch|edit|delete|remove|run|commit|push|write|rewrite|guess|hard-?code)\b/i,
  },
  { name: 'should not', weight: 1.5, pattern: /\b(should(n'?t| not)|must(n'?t| not)|shouldn'?t have)\b/i },
  {
    name: 'still broken',
    weight: 1.5,
    pattern:
      /\b(still (not|doesn'?t|does not|isn'?t|broken|fails?|failing|shows?|has)|no longer|doesn'?t work|does not work|isn'?t working|not working|is broken|broke|regress(ed|ion)?|is wrong|looks (wrong|bad|off|broken)|doesn'?t look)\b/i,
  },
  { name: 'did it again', weight: 1.5, pattern: /\byou( \w+)? \w+ed\b.{0,80}\bagain\b/i },
  { name: 'again', weight: 0.5, pattern: /\bagain\b/i },
]
const REQUEST_NOT_CORRECTION = /\b(don'?t forget to|do not forget to|make sure (you|to) don'?t miss)\b/i

/** The prompt as typed: no code, no image references, no harness markup, bounded. */
export function correctionText(prompt: string): string {
  return prompt
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/\[(Image|Pasted)[^\]]*\]/gi, ' ')
    .replace(/\[local image\]\s*\S+/gi, ' ')
    .replace(/<[a-z_-]+>[\s\S]*?<\/[a-z_-]+>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 800)
}

export type CorrectionScore = { score: number; signals: string[] }

/**
 * How much `prompt` reads like pushback. `followsReply` says the prompt answered an agent's reply (a first prompt
 * cannot correct anything); `interrupted` says the person stopped the turn before typing it, the strongest signal.
 */
export function scoreCorrection(prompt: string, context: { followsReply: boolean; interrupted?: boolean; steer?: boolean }): CorrectionScore {
  if (!context.followsReply && !context.steer) return { score: 0, signals: [] }
  const trimmed = prompt.trim()
  if (!trimmed || trimmed.startsWith('/') || trimmed.startsWith('!') || INTERRUPT_MARKER.test(trimmed)) return { score: 0, signals: [] }
  const text = correctionText(trimmed)
  if (!text || ROUTINE.test(text)) return { score: 0, signals: [] }
  const signals: string[] = []
  let score = 0
  const polite = POLITE_NO.test(text)
  for (const signal of SIGNALS) {
    if (polite && signal.name === 'opens with a no') continue
    if (signal.pattern.test(text)) {
      score += signal.weight
      signals.push(signal.name)
    }
  }
  if (REQUEST_NOT_CORRECTION.test(text)) {
    score -= 2.5
    signals.push('a request, not a correction')
  }
  if (context.interrupted) {
    score += 3
    signals.push('interrupted the turn')
  }
  if (context.steer) {
    score += 1
    signals.push('redirected a running turn')
  }
  // A long specification that happens to contain "instead" is a new task, not pushback.
  if (text.length > 600 && !context.interrupted) score -= 1
  if (score > 0 && signals.length) score += 0.5
  return { score: Math.round(score * 10) / 10, signals }
}

export const isInterruptMarker = (text: string): boolean => INTERRUPT_MARKER.test(text.trim())
