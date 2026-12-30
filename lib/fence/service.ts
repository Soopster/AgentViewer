// Server half of Chesterton's Fence: reads the provenance index and the file on
// disk for the pure checks in ./fence.ts, and remembers what it has already
// shown so an agent that has read the reason is not held a second time.
//
// Node only. Reached from plugins/chestertons-fence/server.ts.

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { extractFileEditsFromMessage, extractFileEditsFromToolUse, plainUserPromptText, type ExtractedFileEdit } from '../provenanceExtract'
import { readFileEditsForFile, readPersistedSessionRecord } from '../sessionPersistence'
import type { PersistedFileEditRecord } from '../session-index/types'
import type { SessionMessage } from '../types'
import { findRepoRoot } from '../worktreeTasks'
import { findFences, findReverts, formatFenceWarning, formatRevertNote, linesDroppedByWrite, type Fence, type FenceActor } from './fence'

const MAX_FILE_BYTES = 2 * 1024 * 1024
/** Held edits and settled turns remembered per process; old entries fall off the front. */
const MEMORY_LIMIT = 2_000
const TURN_MESSAGES = 80

type FenceMemory = { warned: Map<string, number>; settled: Set<string> }

declare global {
  // Survives a Next dev reload, like the behavior host that calls it.
  // eslint-disable-next-line no-var
  var __brumbyFenceMemory: FenceMemory | undefined
}

function memory(): FenceMemory {
  return (globalThis.__brumbyFenceMemory ??= { warned: new Map(), settled: new Set() })
}

function remember<T>(collection: Map<string, T> | Set<string>, key: string, value?: T): void {
  if (collection instanceof Map) collection.set(key, value as T)
  else collection.add(key)
  while (collection.size > MEMORY_LIMIT) {
    const oldest = collection.keys().next().value
    if (oldest === undefined) break
    collection.delete(oldest)
  }
}

function actorKey(actor: FenceActor): string {
  return `${actor.provider}:${actor.sessionId}`
}

/** One hold per session, file and set of defending edits: the same reason is never shown twice. */
function warningKey(actor: FenceActor, file: string, fences: Fence[]): string {
  const owners = fences
    .map((fence) => fence.owner.id)
    .sort((a, b) => a - b)
    .join(',')
  return createHash('sha1')
    .update(`${actorKey(actor)}\0${file}\0${owners}`)
    .digest('hex')
}

/** Whether this session was shown any reason for this file: the revert check names a different edit set. */
function fileKey(actor: FenceActor, file: string): string {
  return `file\0${actorKey(actor)}\0${file}`
}

async function sessionCwd(actor: FenceActor): Promise<string> {
  try {
    const record = await readPersistedSessionRecord(actor.provider, actor.sessionId)
    if (record?.cwd && path.isAbsolute(record.cwd)) return record.cwd
  } catch {
    // fall through
  }
  return process.cwd()
}

async function readLines(absPath: string): Promise<string[] | null> {
  try {
    const stat = await fs.stat(absPath)
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null
    const lines = (await fs.readFile(absPath, 'utf-8')).split('\n')
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    return lines
  } catch {
    return null
  }
}

async function recordsFor(absPath: string): Promise<PersistedFileEditRecord[]> {
  const repoRoot = await findRepoRoot(path.dirname(absPath)).catch(() => null)
  const rel = repoRoot ? path.relative(repoRoot, absPath) : null
  return readFileEditsForFile(absPath, rel && !rel.startsWith('..') ? rel : null)
}

function resolve(cwd: string, filePath: string): string {
  return path.isAbsolute(filePath) ? filePath : path.resolve(cwd, filePath)
}

/**
 * Codex's approval carries its patch as a map of path to change
 * (`{ update: { unified_diff } }`, `{ add: { content } }`, or flat
 * `{ type, unified_diff }`), not as the `FileChange` item its transcript
 * records. Translate it so the one extractor reads both.
 */
export function codexApprovalAsFileChange(toolName: string, input: Record<string, unknown>): [string, Record<string, unknown>] {
  const map = input.fileChanges ?? input.changes
  if (!map || typeof map !== 'object' || Array.isArray(map)) return [toolName, input]
  const changes: { path: string; diff: string }[] = []
  for (const [filePath, raw] of Object.entries(map as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue
    const change = raw as Record<string, unknown>
    const inner = (change.update ?? change.add ?? change) as Record<string, unknown>
    const diff =
      typeof inner.unified_diff === 'string'
        ? inner.unified_diff
        : typeof inner.content === 'string'
          ? inner.content
              .split('\n')
              .map((line) => `+${line}`)
              .join('\n')
          : null
    if (diff) changes.push({ path: filePath, diff })
  }
  return changes.length ? ['FileChange', { changes }] : [toolName, input]
}

/** What a pending edit would remove from the file as it is now. */
function removedBy(edit: ExtractedFileEdit, fileLines: string[]): string[] {
  if (edit.kind === 'write') return linesDroppedByWrite(fileLines, edit.addedLines)
  return edit.removedLines
}

/**
 * The permission check. Returns the text to hold the edit with, or null to let
 * the ordinary approval proceed. Any doubt — unreadable file, unindexed edit,
 * a reason already shown — is null: this never blocks on its own failure.
 */
export async function checkFenceForEdit(input: {
  actor: FenceActor
  toolName: string
  toolInput: Record<string, unknown>
  now?: number
}): Promise<string | null> {
  const edits = extractFileEditsFromToolUse(...codexApprovalAsFileChange(input.toolName, input.toolInput), null)
  if (edits.length === 0) return null
  const cwd = await sessionCwd(input.actor)
  const now = input.now ?? Date.now()
  for (const edit of edits) {
    const absPath = resolve(cwd, edit.filePath)
    const fileLines = await readLines(absPath)
    if (!fileLines) continue
    const removed = removedBy(edit, fileLines)
    if (removed.length === 0) continue
    const records = await recordsFor(absPath)
    const fences = findFences({ fileLines, records, removedLines: removed, actor: input.actor, now })
    if (fences.length === 0) continue
    const key = warningKey(input.actor, absPath, fences)
    if (memory().warned.has(key)) continue
    remember(memory().warned, key, now)
    remember(memory().warned, fileKey(input.actor, absPath), now)
    return formatFenceWarning(path.relative(cwd, absPath) || absPath, fences, now)
  }
  return null
}

/** The settled turn's messages: everything after the newest prompt a person (or a follow-up) typed. */
export function lastTurnMessages(messages: SessionMessage[]): SessionMessage[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (plainUserPromptText(messages[i])) return messages.slice(i + 1)
  }
  return messages
}

export type RevertReport = { filePath: string; title: string; detail: string }

/**
 * The after-turn check: reverts that landed, whether or not anyone was asked.
 * Each assistant message is judged once per process, so a turn observed twice
 * reports once.
 */
export async function findTurnReverts(input: { actor: FenceActor; messages: SessionMessage[]; now?: number }): Promise<RevertReport[]> {
  const now = input.now ?? Date.now()
  const fresh = lastTurnMessages(input.messages).filter((message) => {
    if (message.type !== 'assistant' || !message.uuid) return false
    const key = `${actorKey(input.actor)}\0${message.uuid}`
    if (memory().settled.has(key)) return false
    remember(memory().settled, key)
    return true
  })
  const byFile = new Map<string, { removed: string[]; added: string[] }>()
  const cwd = await sessionCwd(input.actor)
  for (const message of fresh) {
    for (const edit of extractFileEditsFromMessage(message)) {
      // A whole-file write does not say what it replaced; the pre-edit check is the only one that can see that.
      if (edit.kind === 'write' || edit.removedLines.length === 0) continue
      const absPath = resolve(cwd, edit.filePath)
      const entry = byFile.get(absPath) ?? { removed: [], added: [] }
      entry.removed.push(...edit.removedLines)
      entry.added.push(...edit.addedLines)
      byFile.set(absPath, entry)
    }
  }
  const reports: RevertReport[] = []
  for (const [absPath, change] of byFile) {
    const records = await recordsFor(absPath)
    const fences = findReverts({ removedLines: change.removed, addedLines: change.added, records, actor: input.actor, now })
    if (fences.length === 0) continue
    const warned = memory().warned.has(fileKey(input.actor, absPath))
    const relative = path.relative(cwd, absPath) || absPath
    reports.push({ filePath: relative, ...formatRevertNote(relative, fences, warned, now) })
  }
  return reports
}
