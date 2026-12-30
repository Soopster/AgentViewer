// One content-free row per session, for export and the database replicas.
import type { ArchiveRecord } from './types'

export function sessionRow(record: ArchiveRecord) {
  const sum = <T>(values: T[], of: (value: T) => number) => values.reduce((total, value) => total + of(value), 0)
  const iso = (at: number | null) => (at === null ? null : new Date(at).toISOString())
  return {
    provider: record.provider,
    sessionId: record.sessionId,
    project: record.cwd,
    startedAt: iso(record.startedAt),
    endedAt: iso(record.endedAt),
    prompts: record.prompts,
    replies: record.replies,
    toolCalls: sum(Object.values(record.tools), (tool) => tool.calls),
    toolFailures: sum(Object.values(record.tools), (tool) => tool.errors),
    outcome: record.health.outcome,
    archetype: record.health.archetype,
    healthScore: record.health.score,
    healthGrade: record.health.grade || null,
    compactions: record.health.compactions,
    models: [...new Set(record.usage.map((bucket) => bucket.model))],
    inputTokens: sum(record.usage, (bucket) => bucket.input),
    outputTokens: sum(record.usage, (bucket) => bucket.output),
    cacheReadTokens: sum(record.usage, (bucket) => bucket.cacheRead),
    cacheWriteTokens: sum(record.usage, (bucket) => bucket.cacheWrite),
    costUsd: sum(record.usage, (bucket) => bucket.cost ?? 0),
    secretFindings: record.secrets.length,
  }
}
export type SessionRow = ReturnType<typeof sessionRow>
