// Turns one session's transcript into its archive record. Pure: no I/O.
import path from 'node:path'
import { knownPriceForModel, usageCost } from '../analytics'
import { CANDIDATE_THRESHOLD, isInterruptMarker, scoreCorrection } from '../corrections/detect'
import { computeHealthReport } from '../healthScore'
import { plainUserPromptText } from '../provenanceExtract'
import { mapPersistedMessages } from '../session-index/messages'
import { buildThreadedMessages } from '../threading'
import type { ApiMessage, AgentProvider, SessionMessage } from '../types'
import { findSecrets, redactText } from './secrets'
import { toolCategory, toolFacts } from './toolStats'
import type { ArchiveDay, ArchiveEdit, ArchiveFriction, ArchiveRecord, ArchiveSecret, ArchiveTurn, UsageBucket } from './types'

/** A pause longer than this ends a span of activity. */
export const IDLE_GAP_MS = 5 * 60_000
const MAX_TURNS = 300
const MAX_FRICTION = 60
const MAX_EDITS = 300
const MAX_SECRETS = 40
const MAX_SCAN_CHARS = 100_000

export type DeriveSession = {
  key: string
  provider: AgentProvider
  providerInstanceId?: string
  sessionId: string
  title: string
  cwd: string | null
  modified: number
}

const FRUSTRATION =
  /\b(wtf|ffs|still (?:broken|failing|not working|wrong)|(?:you|it) (?:broke|ignored)|not what i (?:asked|meant)|i (?:already )?told you|this is (?:wrong|broken)|stop doing)\b/i
const ASSISTANT_FRICTION = [
  ['workaround', /\b(as a workaround|worked around|work around (?:this|it|that|the))\b/i],
  [
    'deferral',
    /\b(left (?:it |this |that )?(?:for (?:later|a follow.?up))|deferred?(?: it| this)? (?:to|for)|not implemented yet|skipp(?:ed|ing) (?:it |this |that )?for now|out of scope for (?:this|now))\b/i,
  ],
] as const

/** A prompt or title as a person typed it: injected blocks (memory, pasted text, reminders) dropped. */
export function typedText(text: string): string {
  const cleaned = text
    .replace(/<([a-z][\w-]*)\b[^>]*>[\s\S]*?(?:<\/\1\b[^>]*>|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return (
    cleaned ||
    text
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

export function localDay(ms: number): string {
  const date = new Date(ms)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function activityIntervals(times: readonly number[], gap = IDLE_GAP_MS): [number, number][] {
  const spans: [number, number][] = []
  for (const time of [...times].sort((a, b) => a - b)) {
    const last = spans.at(-1)
    if (last && time - last[1] <= gap) last[1] = time
    else spans.push([time, time])
  }
  return spans
}

/** Every string in a message payload, with what kind of block held it. */
function messageStrings(message: SessionMessage): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = []
  let budget = MAX_SCAN_CHARS
  const walk = (value: unknown, where: string, depth: number) => {
    if (budget <= 0 || depth > 6) return
    if (typeof value === 'string') {
      const text = value.slice(0, budget)
      budget -= text.length
      out.push({ where, text })
    } else if (Array.isArray(value)) {
      for (const item of value) walk(item, where, depth + 1)
    } else if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>
      if (record.type === 'image') return
      const next = record.type === 'tool_use' ? `${String(record.name ?? 'tool')} input` : record.type === 'tool_result' ? 'tool output' : where
      for (const [key, item] of Object.entries(record)) {
        if (key !== 'type' && key !== 'id' && key !== 'signature' && key !== 'tool_use_id') walk(item, next, depth + 1)
      }
    }
  }
  walk((message.message as Partial<ApiMessage> | undefined)?.content, message.type === 'user' ? 'prompt' : message.type, 0)
  return out
}

function relativeEditPath(filePath: string, cwd: string | null): string {
  if (!cwd || !path.isAbsolute(filePath)) return filePath
  const relative = path.relative(cwd, filePath)
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : filePath
}

export function deriveRecord(session: DeriveSession, messages: SessionMessage[], now = Date.now()): ArchiveRecord {
  const rows = mapPersistedMessages(session.provider, session.sessionId, messages)
  const usage = new Map<string, UsageBucket>()
  const { tools, sequences, vitals } = toolFacts(messages)
  const days = new Map<string, ArchiveDay>()
  const skills: Record<string, number> = {}
  const turns: ArchiveTurn[] = []
  const friction: ArchiveFriction[] = []
  const edits: ArchiveEdit[] = []
  const secrets: ArchiveSecret[] = []
  const secretHashes = new Set<string>()
  const subagentStarts = new Map<string, number>()
  const subagentRuns: [number, number][] = []
  const times: number[] = []
  let prompts = 0
  let opening = ''
  let replies = 0
  let turn: { at: number; first: number | null; last: number } | null = null
  let interrupted = false
  let replied = false
  let failingRun = 0

  const closeTurn = () => {
    if (turn && turns.length < MAX_TURNS)
      turns.push({ at: turn.at, firstResponseMs: turn.first === null ? null : turn.first - turn.at, durationMs: turn.last - turn.at })
    turn = null
  }

  for (const [index, row] of rows.entries()) {
    const at = row.timestampMs ?? 0
    const message = messages[index]
    if (at) times.push(at)
    const date = localDay(at || session.modified)
    const day = days.get(date) ?? {
      day: date,
      user: 0,
      assistant: 0,
      other: 0,
      output: 0,
      hours: new Array<number>(24).fill(0),
      chars: 0,
      tools: {},
      skills: {},
    }
    days.set(date, day)
    if (row.isPrompt) day.user += 1
    else if (row.type === 'assistant') day.assistant += 1
    else day.other += 1
    day.output += row.outputTokens
    const parts = (message.message as Partial<ApiMessage> | undefined)?.content
    // Only what the agent wrote: the indexed text also carries tool names and inputs.
    if (row.type === 'assistant')
      day.chars +=
        typeof parts === 'string'
          ? parts.length
          : Array.isArray(parts)
            ? parts.reduce((total, block) => total + (block.type === 'text' ? String(block.text).length : 0), 0)
            : 0
    if (at) day.hours[new Date(at).getHours()] += 1
    const raw = message.type === 'user' ? plainUserPromptText(message) : null
    if (raw && isInterruptMarker(raw)) {
      interrupted = true
      friction.push({ at, kind: 'interrupt', text: 'Turn interrupted by the user', uuid: row.uuid })
    } else if (row.isPrompt && raw) {
      closeTurn()
      prompts += 1
      opening ||= redactText(typedText(raw).slice(0, 1024)).text
      if (at) turn = { at, first: null, last: at }
      if (scoreCorrection(raw, { followsReply: replied, interrupted }).score >= CANDIDATE_THRESHOLD) {
        friction.push({ at, kind: 'correction', text: typedText(raw).slice(0, 200), uuid: row.uuid })
      }
      if (FRUSTRATION.test(typedText(raw))) friction.push({ at, kind: 'frustration', text: typedText(raw).slice(0, 200), uuid: row.uuid })
      interrupted = false
    } else if (row.type === 'assistant') {
      for (const [kind, pattern] of ASSISTANT_FRICTION) {
        const sentence = row.text.split(/(?<=[.!?])\s+|\n+/).find((part) => pattern.test(part))
        if (sentence) friction.push({ at, kind, text: sentence.replace(/\s+/g, ' ').slice(0, 200), uuid: row.uuid })
      }
      replies += 1
      replied = true
      if (turn && at) {
        turn.first ??= at
        turn.last = Math.max(turn.last, at)
      }
    } else if (turn && at) turn.last = Math.max(turn.last, at)

    if (row.inputTokens || row.outputTokens || row.cacheReadTokens || row.cacheWriteTokens) {
      const model = row.model ?? 'unknown'
      const price = knownPriceForModel(row.model)
      const cacheWrite1h = row.cacheWriteTokens ? ((message.message as Partial<ApiMessage>).usage?.cache_creation_1h_input_tokens ?? 0) : 0
      const cost = price
        ? usageCost(price, { input: row.inputTokens, output: row.outputTokens, cacheRead: row.cacheReadTokens, cacheWrite: row.cacheWriteTokens, cacheWrite1h })
            .total
        : null
      const hour = at ? at - (at % 3_600_000) : undefined
      const bucket = usage.get(`${date} ${hour} ${model}`) ?? {
        day: date,
        at: hour,
        model,
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        cost: price ? 0 : null,
      }
      bucket.input += row.inputTokens
      bucket.output += row.outputTokens
      bucket.cacheRead += row.cacheReadTokens
      bucket.cacheWrite += row.cacheWriteTokens
      if (cost !== null) bucket.cost = (bucket.cost ?? 0) + cost
      usage.set(`${date} ${hour} ${model}`, bucket)
    }

    for (const name of row.toolNames) {
      const category = toolCategory(name)
      day.tools[category] = (day.tools[category] ?? 0) + 1
      if (row.errorTools.includes(name)) {
        failingRun += 1
        // Three in a row is a session stuck, not one bad command.
        if (failingRun === 3) friction.push({ at, kind: 'tool-failures', text: `${name} failed three or more times in a row`, uuid: row.uuid })
      } else failingRun = 0
    }
    for (const edit of row.fileEdits) {
      if (edits.length < MAX_EDITS) edits.push({ path: relativeEditPath(edit.filePath, session.cwd), at, tool: edit.tool, uuid: row.uuid })
    }

    const content = (message.message as Partial<ApiMessage> | undefined)?.content
    if (Array.isArray(content)) {
      for (const block of content as unknown as Record<string, unknown>[]) {
        if (block?.type === 'tool_result' && at) {
          const started = subagentStarts.get(String(block.tool_use_id))
          if (started && at > started) subagentRuns.push([started, at])
        }
        if (block?.type !== 'tool_use') continue
        if ((block.name === 'Task' || block.name === 'Agent') && at) subagentStarts.set(String(block.id), at)
        const input = (block.input ?? {}) as Record<string, unknown>
        const filePath = typeof input.file_path === 'string' ? input.file_path : typeof input.path === 'string' ? input.path : ''
        const skill = block.name === 'Skill' && typeof input.skill === 'string' ? input.skill : /(?:^|[\\/])([^\\/]+)[\\/]SKILL\.md$/.exec(filePath)?.[1]
        if (skill) {
          skills[skill] = (skills[skill] ?? 0) + 1
          day.skills[skill] = (day.skills[skill] ?? 0) + 1
        }
      }
    }

    if (secrets.length < MAX_SECRETS) {
      for (const { where, text } of messageStrings(message)) {
        for (const hit of findSecrets(text)) {
          if (secretHashes.has(hit.hash) || secrets.length >= MAX_SECRETS) continue
          secretHashes.add(hit.hash)
          secrets.push({ ...hit, at, uuid: row.uuid, where })
        }
      }
    }
  }
  closeTurn()

  const threaded = buildThreadedMessages(messages)
  const model = rows.findLast((row) => row.model)?.model ?? undefined
  const health = computeHealthReport({ info: model ? ({ currentModel: model } as never) : null, threadedMessages: threaded, rawMessages: messages }, now)
  const lastReply = rows.findLast((row) => row.type === 'assistant')
  // The scorer marks a final reply that gives up as a low-confidence completion.
  if (health.outcome.outcome === 'completed' && health.outcome.confidence === 'low' && lastReply)
    friction.push({ at: lastReply.timestampMs ?? 0, kind: 'gave-up', text: lastReply.text.replace(/\s+/g, ' ').slice(0, 200), uuid: lastReply.uuid })

  const intervals = activityIntervals(times)
  return {
    ...session,
    title: typedText(session.title).slice(0, 160) || session.sessionId,
    startedAt: intervals[0]?.[0] ?? null,
    endedAt: intervals.at(-1)?.[1] ?? null,
    prompts,
    opening,
    replies,
    intervals,
    subagentRuns,
    usage: [...usage.values()],
    tools,
    days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    sequences,
    vitals,
    skills,
    turns,
    health: {
      score: health.score,
      grade: health.grade,
      basis: health.basis,
      outcome: health.outcome.outcome,
      archetype: health.archetype,
      penalties: health.penalties,
      compactions: health.compactions,
      midTaskCompactions: health.midTaskCompactions,
    },
    friction: friction.slice(-MAX_FRICTION),
    edits,
    secrets,
  }
}
