// Chesterton's Fence: before an agent removes code another session wrote, it is
// told why that code exists; when it removes it anyway, a person is told.
//
// The reasons come from the provenance index (file_edits): every recorded edit
// carries the prompt, session and model behind it, and attributeFileLines says
// which edit owns each line of the file today. A "fence" is a run of lines an
// edit is about to remove whose owner is a *different* session, recent enough
// that its reason is probably still live.
//
// Pure: no database, no filesystem. lib/fence/service.ts feeds it.

import { attributeFileLines, matchEditToFile } from '../provenance'
import type { PersistedFileEditRecord } from '../session-index/types'
import type { AgentProvider } from '../types'

/** Older than this, the reason behind a line is history, not a warning. */
export const FENCE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000
/** A line must say something to be worth defending: `}` and `return` are not reasons. */
const MIN_MEANINGFUL_CHARS = 8
const MAX_FENCES = 3
const SAMPLE_LINES = 3
const PROMPT_EXCERPT = 280

export type FenceActor = { provider: AgentProvider; sessionId: string }

export type Fence = {
  /** The edit that wrote the threatened lines. */
  owner: PersistedFileEditRecord
  /** How many threatened lines it owns. */
  lineCount: number
  /** A few of them, as they read in the file. */
  sample: string[]
}

export function isMeaningfulLine(line: string): boolean {
  const trimmed = line.trim()
  return trimmed.length >= MIN_MEANINGFUL_CHARS && /[A-Za-z0-9]/.test(trimmed)
}

function sameSession(record: PersistedFileEditRecord, actor: FenceActor): boolean {
  return record.provider === actor.provider && record.sessionId === actor.sessionId
}

function isRecent(record: PersistedFileEditRecord, now: number, maxAgeMs: number): boolean {
  // An edit with no timestamp cannot be shown to be old, and cannot be shown to be recent.
  return record.timestampMs !== null && now - record.timestampMs <= maxAgeMs
}

/**
 * Lines a whole-file write drops: the file's lines the new content no longer
 * holds, counted as a multiset so a duplicated line removed once still counts.
 */
export function linesDroppedByWrite(fileLines: string[], newLines: string[]): string[] {
  const remaining = new Map<string, number>()
  for (const line of newLines) remaining.set(line, (remaining.get(line) ?? 0) + 1)
  const dropped: string[] = []
  for (const line of fileLines) {
    const left = remaining.get(line) ?? 0
    if (left > 0) remaining.set(line, left - 1)
    else dropped.push(line)
  }
  return dropped
}

/**
 * Pre-edit check: which other sessions' recent lines would this edit remove?
 * `records` is every recorded edit of the file, oldest first (as the index
 * returns them); ownership is decided against all of them, so a line another
 * session rewrote since is defended by whoever wrote it last.
 */
export function findFences(input: {
  fileLines: string[]
  records: PersistedFileEditRecord[]
  removedLines: string[]
  actor: FenceActor
  now?: number
  maxAgeMs?: number
}): Fence[] {
  const { fileLines, records, removedLines, actor } = input
  const now = input.now ?? Date.now()
  const maxAgeMs = input.maxAgeMs ?? FENCE_MAX_AGE_MS
  if (removedLines.length === 0 || records.length === 0) return []

  const owners = attributeFileLines(fileLines, records)
  const byOwner = new Map<number, number[]>()
  for (const lineIdx of matchEditToFile(removedLines, fileLines)) {
    const owner = owners[lineIdx]
    if (owner < 0) continue
    const record = records[owner]
    if (sameSession(record, actor) || !isRecent(record, now, maxAgeMs)) continue
    if (!isMeaningfulLine(fileLines[lineIdx])) continue
    const lines = byOwner.get(owner)
    if (lines) lines.push(lineIdx)
    else byOwner.set(owner, [lineIdx])
  }

  return [...byOwner.entries()]
    .map(([owner, lines]) => ({
      owner: records[owner],
      lineCount: lines.length,
      sample: lines.slice(0, SAMPLE_LINES).map((idx) => fileLines[idx]),
    }))
    .sort((a, b) => b.lineCount - a.lineCount || (b.owner.timestampMs ?? 0) - (a.owner.timestampMs ?? 0))
    .slice(0, MAX_FENCES)
}

/**
 * Post-turn check, for edits no approval was asked for (accept-edits and bypass
 * modes): lines this turn removed that another session recently added, and that
 * the turn did not put back somewhere else. The file no longer holds them, so
 * this matches against what the other sessions recorded adding.
 */
export function findReverts(input: {
  removedLines: string[]
  addedLines: string[]
  records: PersistedFileEditRecord[]
  actor: FenceActor
  now?: number
  maxAgeMs?: number
}): Fence[] {
  const now = input.now ?? Date.now()
  const maxAgeMs = input.maxAgeMs ?? FENCE_MAX_AGE_MS
  const putBack = new Set(input.addedLines)
  const gone = input.removedLines.filter((line) => isMeaningfulLine(line) && !putBack.has(line))
  if (gone.length === 0) return []

  // The newest edit that added a line owns it. Only a recent other session's is a
  // reason undone: the actor's own (or an old one) written last makes the line not
  // another session's to defend, even if another session also added it earlier.
  const claimed = new Map<string, number>()
  input.records.forEach((record, index) => {
    const defends = !sameSession(record, input.actor) && isRecent(record, now, maxAgeMs)
    for (const line of record.addedLines) claimed.set(line, defends ? index : -1)
  })
  const byOwner = new Map<number, string[]>()
  for (const line of gone) {
    const owner = claimed.get(line)
    if (owner === undefined || owner < 0) continue
    const lines = byOwner.get(owner)
    if (lines) lines.push(line)
    else byOwner.set(owner, [line])
  }
  return [...byOwner.entries()]
    .map(([owner, lines]) => ({ owner: input.records[owner], lineCount: lines.length, sample: lines.slice(0, SAMPLE_LINES) }))
    .sort((a, b) => b.lineCount - a.lineCount)
    .slice(0, MAX_FENCES)
}

const PROVIDER_NAMES: Record<string, string> = { claude: 'Claude', codex: 'Codex', opencode: 'OpenCode', copilot: 'Copilot', pi: 'Pi' }

function providerName(provider: string): string {
  return PROVIDER_NAMES[provider] ?? provider
}

function ago(timestampMs: number | null, now: number): string {
  if (timestampMs === null) return 'at an unknown time'
  const minutes = Math.max(0, Math.round((now - timestampMs) / 60_000))
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 48) return `${hours}h ago`
  return `${Math.round(hours / 24)}d ago`
}

function excerpt(text: string | null, limit: number): string | null {
  if (!text) return null
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > limit ? `${flat.slice(0, limit - 1)}…` : flat
}

/** One line naming who wrote a fence: "Codex, 2d ago, in "Fix tab double-render"". */
export function describeFenceOwner(fence: Fence, now = Date.now()): string {
  const owner = fence.owner
  const title = owner.sessionTitle ? ` in "${excerpt(owner.sessionTitle, 80)}"` : ''
  const model = owner.model ? ` (${owner.model})` : ''
  return `${providerName(owner.provider)}${model}, ${ago(owner.timestampMs, now)}${title}`
}

/**
 * What the agent reads when its edit is held back. It is a denial reason, so
 * it ends with what to do: the agent decides, and the same edit is not held a
 * second time.
 */
export function formatFenceWarning(filePath: string, fences: Fence[], now = Date.now()): string {
  const parts = [
    `Held once by Chesterton's Fence: this edit removes ${fences.reduce((sum, f) => sum + f.lineCount, 0)} line(s) of ${filePath} that another agent session wrote recently, for a reason you may not have seen.`,
  ]
  fences.forEach((fence, index) => {
    const prompt = excerpt(fence.owner.prompt, PROMPT_EXCERPT)
    parts.push(
      [
        `${index + 1}. ${fence.lineCount} line(s) written by ${describeFenceOwner(fence, now)}.`,
        prompt ? `   That session was asked: "${prompt}"` : "   That session's prompt was not recorded.",
        ...fence.sample.map((line) => `   | ${line.trim().slice(0, 160)}`),
      ].join('\n'),
    )
  })
  parts.push(
    'If removing this code is still right, say in one sentence why it is safe given the reason above, then retry the same edit; it will not be held again. If it is not, change your approach.',
  )
  return parts.join('\n\n')
}

/** The attention note a person reads after a revert landed. */
export function formatRevertNote(filePath: string, fences: Fence[], warned: boolean, now = Date.now()): { title: string; detail: string } {
  const lines = fences.reduce((sum, fence) => sum + fence.lineCount, 0)
  const first = fences[0]
  const base = filePath.split('/').pop() || filePath
  return {
    title: `Undid ${providerName(first.owner.provider)}'s work in ${base} (${lines} line${lines === 1 ? '' : 's'})`,
    detail: [
      warned ? 'The agent was shown the reason and went ahead.' : 'No approval was asked, so the agent was not shown the reason first.',
      ...fences.map((fence) => {
        const prompt = excerpt(fence.owner.prompt, 160)
        return `${describeFenceOwner(fence, now)}${prompt ? `: "${prompt}"` : ''}`
      }),
    ].join('\n'),
  }
}
