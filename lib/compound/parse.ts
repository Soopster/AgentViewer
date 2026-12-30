// Reading Compound Engineering documents: frontmatter, unified plans and learnings. Pure.
import type { CeFinding, CePlan, CePlanUnit, CeReview, CeSolution } from './types'

/** Top-level frontmatter only: scalars, inline lists and block lists. Enough for what upstream writes. */
export function frontmatter(source: string): Record<string, string | string[]> {
  const body = source.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/)?.[1]
  const values: Record<string, string | string[]> = {}
  if (!body) return values
  const scalar = (value: string) => {
    const text = value.trim()
    const quoted = text.match(/^(["'])([\s\S]*)\1$/)
    return quoted ? quoted[2]! : text.replace(/\s+#.*$/, '')
  }
  let list: string | null = null
  for (const line of body.split(/\r?\n/)) {
    const item = list && line.match(/^\s+-\s+(.*)$|^-\s+(.*)$/)
    if (item && list) {
      ;(values[list] as string[]).push(scalar(item[1] ?? item[2] ?? ''))
      continue
    }
    const entry = line.match(/^([A-Za-z0-9_-]+):(.*)$/)
    if (!entry) continue
    const key = entry[1]!,
      value = entry[2]!.trim()
    list = null
    if (!value) {
      values[key] = []
      list = key
    } else if (value.startsWith('[') && value.endsWith(']')) values[key] = value.slice(1, -1).split(',').map(scalar).filter(Boolean)
    else values[key] = scalar(value)
  }
  return values
}

const text = (value: string | string[] | undefined) => (typeof value === 'string' ? value : '')
const list = (value: string | string[] | undefined) => (Array.isArray(value) ? value : value ? [value] : [])
export const heading = (source: string) =>
  source
    .replace(/^---[\s\S]*?\n---/, '')
    .match(/^#\s+(.+)$/m)?.[1]
    ?.trim() ?? ''
/** Fenced code is illustration, never an id or a heading. */
const prose = (source: string) => {
  let fence = ''
  return source.split(/\r?\n/).map((line) => {
    const mark = line.match(/^\s*(```+|~~~+)/)?.[1]
    if (fence) {
      if (mark && mark.startsWith(fence)) fence = ''
      return ''
    }
    if (mark) {
      fence = mark
      return ''
    }
    return line
  })
}
const ids = (lines: string[], prefix: string) =>
  new Set(lines.flatMap((line) => line.match(new RegExp(`^\\s*(?:[-*]\\s+|#{2,5}\\s+)?\\**${prefix}(\\d+)\\.`))?.[1] ?? [])).size

export function planUnits(source: string): CePlanUnit[] {
  const lines = prose(source)
  const units: CePlanUnit[] = []
  let unit: CePlanUnit | null = null,
    section = false,
    field = ''
  for (const [index, line] of lines.entries()) {
    const head = line.match(/^(#{1,6})\s+(.*)$/)
    const found = line.match(/^(?:#{3,5}\s+|[-*]\s+)\**(U\d+)\.\**\s+(.*)$/)
    if (head && head[1]!.length <= 2) {
      section = /^implementation units/i.test(head[2]!)
      unit = null
      continue
    }
    if (found && section) {
      unit = units.find((item) => item.id === found[1]) ?? null
      if (!unit) {
        unit = { id: found[1]!, title: found[2]!.replace(/\*\*/g, '').trim().slice(0, 200), dependsOn: [], files: [], line: index }
        units.push(unit)
      }
      field = ''
      continue
    }
    if (head) {
      unit = null
      continue
    }
    if (!unit) continue
    const label = line.match(/^\s*(?:[-*]\s+)?\*\*([A-Za-z ]+?):?\*\*:?(.*)$/) ?? line.match(/^\s*(?:[-*]\s+)?(Dependencies|Depends on|Files):(.*)$/i)
    if (label) field = label[1]!.trim().toLowerCase()
    const value = label ? label[2]! : line
    if (field === 'dependencies' || field === 'depends on') {
      for (const id of value.match(/\bU\d+\b/g) ?? []) if (id !== unit.id && !unit.dependsOn.includes(id)) unit.dependsOn.push(id)
    } else if (field === 'files') {
      for (const match of value.matchAll(/`([^`\s]+\/[^`\s]*|[^`\s]+\.[A-Za-z0-9]{1,8})`/g))
        if (!unit.files.includes(match[1]!) && unit.files.length < 40) unit.files.push(match[1]!)
    }
  }
  return units
}

export function parsePlan(path: string, source: string): CePlan {
  const front = frontmatter(source)
  const lines = prose(source)
  const units = planUnits(source)
  return {
    path,
    title: text(front.title) || heading(source) || path.split('/').at(-1)!,
    type: text(front.type),
    date: text(front.date),
    contract: text(front.artifact_contract),
    source: text(front.product_contract_source),
    requirements: ids(lines, 'R'),
    decisions: ids(lines, 'KTD'),
    units,
    ready: units.length > 0,
  }
}

const SEVERITY = ['critical', 'high', 'medium', 'low']

/** Silent-corruption quoting risks, as upstream's validate-frontmatter checks them. */
export function frontmatterIssues(source: string): string[] {
  const lines = source.split('\n')
  if (!lines.length || lines[0]!.trimEnd() !== '---') return ["file does not start with '---' frontmatter delimiter line"]
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---')
  if (end < 0) return ["frontmatter not closed (no '---' line after the opening delimiter)"]
  const issues: string[] = []
  for (let index = 1; index < end; index++) {
    const line = lines[index]!.replace(/\r$/, '')
    const stripped = line.trimStart()
    if (!stripped || stripped.startsWith('#') || !line.includes(':') || line !== stripped || stripped.startsWith('- ')) continue
    const key = line.slice(0, line.indexOf(':')).trim(),
      value = line.slice(line.indexOf(':') + 1).trim()
    if (!value || '"\'[{|>'.includes(value[0]!)) continue
    if (/\s#/.test(value))
      issues.push(
        `line ${index + 1}: '${key}' value contains ' #' — quote it. YAML treats space-then-# as a comment delimiter and silently drops the rest of the value.`,
      )
    if (/:\s/.test(value)) issues.push(`line ${index + 1}: '${key}' value contains ': ' — quote it. Strict YAML parsers may treat this as a nested mapping.`)
  }
  return issues
}

export function parseSolution(path: string, source: string): CeSolution {
  const front = frontmatter(source)
  const issues = frontmatterIssues(source)
  for (const key of ['module', 'date', 'problem_type', 'component', 'severity']) if (!text(front[key])) issues.push(`missing ${key}`)
  const severity = text(front.severity)
  if (severity && !SEVERITY.includes(severity)) issues.push(`severity "${severity}" is not one of ${SEVERITY.join(', ')}`)
  return {
    path,
    title: text(front.title) || heading(source) || path.split('/').at(-1)!,
    date: text(front.date),
    problemType: text(front.problem_type),
    component: text(front.component),
    module: text(front.module),
    severity,
    tags: list(front.tags),
    issues,
  }
}

/** The `ce-code-review mode:agent` result file. null when it is not one. */
export function parseReview(source: string): CeReview | null {
  let value: Record<string, unknown>
  try {
    value = JSON.parse(source) as Record<string, unknown>
  } catch {
    return null
  }
  if (!value || typeof value.status !== 'string') return null
  const finding = (item: unknown): CeFinding[] => {
    if (!item || typeof item !== 'object') return []
    const entry = item as Record<string, unknown>
    return [
      {
        severity: String(entry.severity ?? ''),
        title: String(entry.title ?? '').slice(0, 200),
        file: String(entry.file ?? ''),
        line: String(entry.line ?? ''),
      },
    ]
  }
  const findings = Array.isArray(value.findings) ? value.findings : []
  const actionable = Array.isArray(value.actionable_findings) ? value.actionable_findings : []
  return { status: value.status, verdict: String(value.verdict ?? ''), findings: findings.length, actionable: actionable.flatMap(finding).slice(0, 50) }
}
