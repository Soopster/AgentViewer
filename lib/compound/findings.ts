// A port of Compound Engineering's findings-mechanics.py (MIT): validation, exact dedup, confidence
// gates and numbering over reviewer returns. Pure.
const SEVERITIES = ['P0', 'P1', 'P2', 'P3']
const CONFIDENCES = [0, 25, 50, 75, 100]
const AUTOFIX = ['gated_auto', 'manual', 'advisory']
const OWNERS = ['downstream-resolver', 'human', 'release']

type Finding = Record<string, any>
type Member = [Finding, string, string[]]

const object = (value: unknown): value is Finding => !!value && typeof value === 'object' && !Array.isArray(value)
const filled = (value: unknown): value is string => typeof value === 'string' && !!value.trim()
const validReturn = (value: unknown): value is Finding =>
  object(value) &&
  typeof value.reviewer === 'string' &&
  Array.isArray(value.findings) &&
  Array.isArray(value.residual_risks) &&
  Array.isArray(value.testing_gaps)
function validFinding(value: unknown): value is Finding {
  if (!object(value)) return false
  if (!['title', 'severity', 'file', 'autofix_class', 'owner'].every((key) => typeof value[key] === 'string')) return false
  if (!['requires_verification', 'pre_existing'].every((key) => typeof value[key] === 'boolean')) return false
  if ('first_evidence' in value && !filled(value.first_evidence)) return false
  const line = value.line
  return (
    (Number.isInteger(line) ? line > 0 : filled(line)) &&
    SEVERITIES.includes(value.severity) &&
    CONFIDENCES.includes(value.confidence) &&
    AUTOFIX.includes(value.autofix_class) &&
    OWNERS.includes(value.owner)
  )
}
const fingerprint = (finding: Finding) =>
  [finding.file.trim().toLowerCase(), String(finding.line).trim(), finding.title.toLowerCase().split(/\s+/).filter(Boolean).join(' ')].join('\0')
const peer = (name: string) => name.startsWith('adversarial-')
const order = (a: Finding, b: Finding) =>
  SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
  b.confidence - a.confidence ||
  compare(a.file.toLowerCase(), b.file.toLowerCase()) ||
  compare(String(a.line), String(b.line)) ||
  compare(a.title.toLowerCase(), b.title.toLowerCase())
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function merge(group: Member[]): Finding {
  group.sort((a, b) => SEVERITIES.indexOf(a[0].severity) - SEVERITIES.indexOf(b[0].severity) || b[0].confidence - a[0].confidence)
  const merged: Finding = { ...group[0]![0] }
  merged.pre_existing = group.every((item) => item[0].pre_existing)
  const reviewers: string[] = [],
    independent = new Set<string>()
  for (const [finding, reviewer, names] of group) {
    for (const name of Array.isArray(finding.reviewers) ? finding.reviewers : [reviewer])
      if (typeof name === 'string' && !reviewers.includes(name)) reviewers.push(name)
    for (const name of names) independent.add(name)
    if (AUTOFIX.indexOf(finding.autofix_class) > AUTOFIX.indexOf(merged.autofix_class)) merged.autofix_class = finding.autofix_class
    if (OWNERS.indexOf(finding.owner) > OWNERS.indexOf(merged.owner)) merged.owner = finding.owner
    merged.requires_verification = merged.requires_verification || finding.requires_verification
    if (!filled(merged.first_evidence) && filled(finding.first_evidence)) merged.first_evidence = finding.first_evidence
    if (!merged.suggested_fix && finding.suggested_fix) merged.suggested_fix = finding.suggested_fix
    if (!merged.settled_conflict && finding.settled_conflict) merged.settled_conflict = finding.settled_conflict
  }
  let confidence = Math.max(...group.map((item) => item[0].confidence))
  const evidence = filled(merged.first_evidence)
  if (confidence >= 75 && !evidence) confidence = 50
  // Reviewers in one process share a model, so only a verified cross-model peer corroborates.
  if (independent.size >= 2 && evidence && [...independent].some(peer)) confidence = ({ 50: 75, 75: 100 } as Record<number, number>)[confidence] ?? confidence
  merged.confidence = confidence
  merged.reviewers = reviewers
  merged.independent_reviewers = reviewers.filter((name) => independent.has(name))
  return merged
}

export function findingsMechanics(payload: unknown): Record<string, unknown> {
  if (!Array.isArray(payload)) return { status: 'failed', reason: 'expected an array of reviewer returns' }
  let malformedReturns = 0,
    malformedFindings = 0,
    backfilled = 0
  const grouped = new Map<string, Member[]>()
  const risks: unknown[] = [],
    gaps: unknown[] = []
  for (const source of payload) {
    if (!validReturn(source)) {
      malformedReturns++
      continue
    }
    const reviewer: string = source.reviewer
    risks.push(...source.residual_risks)
    gaps.push(...source.testing_gaps)
    for (const item of source.findings) {
      let finding: unknown = item,
        filledIn = false
      if (object(item)) {
        const copy: Finding = { ...item }
        const evidence = copy.evidence
        if (
          [75, 100].includes(copy.confidence) &&
          (!('first_evidence' in copy) || typeof copy.first_evidence === 'string') &&
          !filled(copy.first_evidence) &&
          Array.isArray(evidence) &&
          filled(evidence[0])
        ) {
          copy.first_evidence = evidence[0]
          filledIn = true
        }
        finding = copy
      }
      if (!validFinding(finding)) {
        malformedFindings++
        continue
      }
      if (filledIn) backfilled++
      if (reviewer === 'fast-pass') finding.confidence = Math.min(finding.confidence, 50)
      let names: string[] = []
      if (reviewer === 'synthesis') {
        const supplied = new Set(Array.isArray(finding.reviewers) ? finding.reviewers.filter((name: unknown) => typeof name === 'string') : [])
        names = (Array.isArray(finding.independent_reviewers) ? finding.independent_reviewers : []).filter(
          (name: unknown): name is string => typeof name === 'string' && supplied.has(name),
        )
      } else if (reviewer !== 'fast-pass' && (!peer(reviewer) || source.independence_verified === true)) names = [reviewer]
      const key = fingerprint(finding)
      grouped.set(key, [...(grouped.get(key) ?? []), [finding, reviewer, names]])
    }
  }
  const survivors: Finding[] = [],
    suppressed: Finding[] = [],
    existing: Finding[] = []
  const counts: Record<string, number> = {}
  for (const finding of [...grouped.values()].map(merge)) {
    if (finding.pre_existing) existing.push(finding)
    else if (finding.confidence < 75 && finding.severity !== 'P0' && !finding.settled_conflict) {
      counts[finding.confidence] = (counts[finding.confidence] ?? 0) + 1
      suppressed.push(finding)
    } else survivors.push(finding)
  }
  suppressed.sort(order)
  survivors.sort(order)
  survivors.forEach((finding, index) => {
    finding['#'] = index + 1
  })
  return {
    status: 'complete',
    findings: survivors,
    suppressed_findings: suppressed,
    pre_existing_findings: existing,
    residual_risks: risks,
    testing_gaps: gaps,
    suppressed_by_confidence: counts,
    malformed_returns: malformedReturns,
    malformed_findings: malformedFindings,
    first_evidence_backfilled: backfilled,
  }
}
