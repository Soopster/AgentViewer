// Secret detection over transcript text. Definite rules match a credential's own
// shape; candidate rules are heuristics. Only a redacted preview and a hash
// ever leave this module.
import { createHash } from 'node:crypto'
import type { SecretConfidence } from './types'

type Rule = {
  name: string
  confidence: SecretConfidence
  pattern: RegExp
  /** Which capture group is the secret. */ group?: number
  /** Text any match holds. Most text holds none of it, and looking for it costs a fraction of the pattern. */ holds?: readonly string[]
}

const RULES: readonly Rule[] = [
  {
    name: 'private-key',
    holds: ['-----BEGIN '],
    confidence: 'definite',
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY(?: BLOCK)?-----\s*[A-Za-z0-9+/=]{40,}/g,
  },
  { name: 'aws-access-key', holds: ['AKIA', 'ASIA'], confidence: 'definite', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  {
    name: 'github-token',
    holds: ['ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'github_pat_'],
    confidence: 'definite',
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/g,
  },
  { name: 'anthropic-key', holds: ['sk-ant-'], confidence: 'definite', pattern: /\bsk-ant-[A-Za-z0-9_-]{32,}/g },
  {
    name: 'openai-key',
    holds: ['T3BlbkFJ', 'sk-proj-'],
    confidence: 'definite',
    pattern: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}T3BlbkFJ[A-Za-z0-9_-]{20,}|\bsk-proj-[A-Za-z0-9_-]{48,}/g,
  },
  { name: 'google-api-key', holds: ['AIza'], confidence: 'definite', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'slack-token', holds: ['xox'], confidence: 'definite', pattern: /\bxox[baprs]-\d{8,}-[A-Za-z0-9-]{10,}/g },
  { name: 'stripe-live-key', holds: ['k_live_'], confidence: 'definite', pattern: /\b(?:sk|rk)_live_[A-Za-z0-9]{24,}\b/g },
  { name: 'npm-token', holds: ['npm_'], confidence: 'definite', pattern: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { name: 'jwt', holds: ['.eyJ'], confidence: 'candidate', pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  {
    name: 'password-in-url',
    holds: ['://'],
    confidence: 'candidate',
    group: 1,
    pattern: /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@'"]{1,64}:([^\s/@'"]{8,128})@[A-Za-z0-9.-]+/g,
  },
  {
    name: 'assigned-secret',
    confidence: 'candidate',
    group: 1,
    pattern: /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)\b["']?\s*[:=]\s*["']([^\s"'`<>{}$]{12,200})["']/gi,
  },
]

const PLACEHOLDER = /(example|sample|dummy|placeholder|changeme|redacted|your[_-]|xxxx|\*\*\*\*|<[a-z]|^test[_-]|fake|1234567|abcdefg)/i

export function redactSecret(value: string): string {
  if (value.startsWith('-----BEGIN')) return `${value.split('-----')[1]?.trim() ?? 'PRIVATE KEY'} …`
  if (value.length <= 10) return '…'
  return `${value.slice(0, 4)}…${value.slice(-4)} (${value.length} chars)`
}

export type SecretHit = { rule: string; confidence: SecretConfidence; preview: string; hash: string }

/** Scans one string. Placeholders and example values are not reported. */
export function findSecrets(text: string, limit = 20): SecretHit[] {
  const hits: SecretHit[] = []
  const seen = new Set<string>()
  if (text.length < 12) return hits
  for (const rule of RULES) {
    if (rule.holds && !rule.holds.some((part) => text.includes(part))) continue
    for (const match of text.matchAll(rule.pattern)) {
      const value = match[rule.group ?? 0]
      if (!value || (rule.name !== 'private-key' && PLACEHOLDER.test(value))) continue
      // A run of one or two characters is a stand-in, not a key.
      if (rule.name !== 'private-key' && new Set(value.slice(-16)).size < 5) continue
      const hash = createHash('sha256').update(value).digest('hex').slice(0, 16)
      if (seen.has(hash)) continue
      seen.add(hash)
      hits.push({ rule: rule.name, confidence: rule.confidence, preview: redactSecret(value), hash })
      if (hits.length >= limit) return hits
    }
  }
  return hits
}

/** The same text with every finding replaced, for anything about to leave the machine. */
export function redactText(text: string): { text: string; count: number } {
  let count = 0
  let next = text
  for (const rule of RULES) {
    next = next.replace(rule.pattern, (...args: unknown[]) => {
      const match = args[0] as string
      const value = rule.group ? (args[rule.group] as string) : match
      if (!value || (rule.name !== 'private-key' && PLACEHOLDER.test(value))) return match
      count += 1
      return match.replace(value, `[redacted ${rule.name}]`)
    })
  }
  return { text: next, count }
}
