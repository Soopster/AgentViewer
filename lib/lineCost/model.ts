// Cost of code: what each file cost to produce, and how much of that spend is
// still in it. Joins two things the index already holds — what every message
// cost (tokens + model) and which recorded edit owns each line today
// (attributeFileLines) — through the turn that made each edit.
//
// The cost model, in order:
//   turn     a session's messages split at each prompt; its cost is the sum of
//            its messages' costs at the model's listed price.
//   edit     a turn's cost shared by the edits recorded in it, weighted by the
//            lines each added (a touch weighs 1). A turn with no edits is
//            "unattributed" (reading, planning) and is never put on a file.
//   line     an edit's cost / its added lines. A file's surviving spend is the
//            sum over its current lines of their owning edit's per-line cost.
// Unknown is not free: a turn with no recorded usage, or a model with no listed
// price, is unpriced, and its edits are counted as unpriced rather than as $0.
//
// Pure: no database, no filesystem. lib/lineCost/service.ts feeds it.

import { knownPriceForModel, usageCost } from '../analytics'
import { attributeFileLines } from '../provenance'
import { costByModel, groupFiles } from './groups'
import type { UsageRow } from '../session-index/lineCost'
import type { PersistedFileEditRecord } from '../session-index/types'
import type { AgentProvider } from '../types'

export type Turn = {
  sessionKey: string
  index: number
  /** Null when no message carried usage, or a message's model has no listed price. */
  cost: number | null
  /** The model that wrote most of the turn's output. */
  model: string | null
  editIds: number[]
}

export type EditCost = {
  editId: number
  /** Null when its turn is unpriced or unknown. */
  cost: number | null
  perLine: number | null
  model: string | null
}

export type FileCost = {
  path: string
  exists: boolean
  edits: number
  unpricedEdits: number
  spent: number
  surviving: number
  discarded: number
  /** Edits none of whose lines are in the file today. */
  rewrites: number
  lines: number
  attributedLines: number
  sessions: number
  topModel: string | null
  topProvider: AgentProvider | null
  byModel: Record<string, { spent: number; surviving: number }>
}

export type CostGroup = {
  key: string
  files: number
  edits: number
  unpricedEdits: number
  spent: number
  surviving: number
  discarded: number
  rewrites: number
  topModel: string | null
}

function messageCost(row: UsageRow): number | null {
  const tokens = row.inputTokens + row.outputTokens + row.cacheReadTokens + row.cacheWriteTokens
  if (tokens === 0) return 0
  const price = knownPriceForModel(row.model)
  if (!price) return null
  // The index does not say which cache writes were kept an hour, so they are priced at the 5-minute rate.
  return usageCost(price, { input: row.inputTokens, output: row.outputTokens, cacheRead: row.cacheReadTokens, cacheWrite: row.cacheWriteTokens }).total
}

/**
 * Split one session's usage rows (transcript order) into turns at each prompt,
 * and say which turn each message uuid belongs to. Rows before the first
 * prompt (a resumed transcript's tail, a system preamble) are turn 0.
 */
export function turnsForSession(rows: UsageRow[]): { turns: Turn[]; turnOfUuid: Map<string, number> } {
  const turns: Turn[] = []
  const turnOfUuid = new Map<string, number>()
  let current: Turn | null = null
  let usage = false
  let unpriced = false
  let outputByModel = new Map<string, number>()
  const close = () => {
    if (!current) return
    current.cost = usage && !unpriced ? current.cost : null
    let best = -1
    for (const [model, output] of outputByModel)
      if (output > best) {
        best = output
        current.model = model
      }
    turns.push(current)
  }
  for (const row of rows) {
    if (!current || row.isPrompt) {
      close()
      current = { sessionKey: row.sessionKey, index: turns.length, cost: 0, model: null, editIds: [] }
      usage = false
      unpriced = false
      outputByModel = new Map()
    }
    turnOfUuid.set(row.uuid, current.index)
    const cost = messageCost(row)
    if (row.inputTokens + row.outputTokens + row.cacheReadTokens + row.cacheWriteTokens > 0) usage = true
    if (cost === null) unpriced = true
    else current.cost = (current.cost ?? 0) + cost
    if (row.model) outputByModel.set(row.model, (outputByModel.get(row.model) ?? 0) + row.outputTokens + 1)
  }
  close()
  return { turns, turnOfUuid }
}

function editWeight(record: PersistedFileEditRecord): number {
  return Math.max(record.addedLines.length, 1)
}

/**
 * Share each turn's cost among the edits it recorded. `sessions` maps a
 * session key to its turns; an edit whose message is in no indexed turn is
 * unpriced. Returns the edit costs and the turns no edit came from.
 */
export function allocateEditCosts(
  sessions: Map<string, { turns: Turn[]; turnOfUuid: Map<string, number> }>,
  edits: PersistedFileEditRecord[],
): { editCosts: Map<number, EditCost>; unattributed: number; unpricedTurns: number; pricedTurns: number } {
  const editCosts = new Map<number, EditCost>()
  const byTurn = new Map<Turn, PersistedFileEditRecord[]>()
  for (const edit of edits) {
    const session = sessions.get(edit.sessionKey)
    const index = session?.turnOfUuid.get(edit.messageUuid)
    const turn = index === undefined ? undefined : session!.turns[index]
    if (!turn) {
      editCosts.set(edit.id, { editId: edit.id, cost: null, perLine: null, model: edit.model })
      continue
    }
    turn.editIds.push(edit.id)
    const list = byTurn.get(turn)
    if (list) list.push(edit)
    else byTurn.set(turn, [edit])
  }
  let unattributed = 0
  let unpricedTurns = 0
  let pricedTurns = 0
  for (const session of sessions.values()) {
    for (const turn of session.turns) {
      if (turn.cost === null) unpricedTurns++
      else pricedTurns++
      const turnEdits = byTurn.get(turn)
      if (!turnEdits) {
        if (turn.cost !== null) unattributed += turn.cost
        continue
      }
      const total = turnEdits.reduce((sum, edit) => sum + editWeight(edit), 0)
      for (const edit of turnEdits) {
        const cost = turn.cost === null ? null : turn.cost * (editWeight(edit) / total)
        editCosts.set(edit.id, { editId: edit.id, cost, perLine: cost === null ? null : cost / editWeight(edit), model: edit.model ?? turn.model })
      }
    }
  }
  return { editCosts, unattributed, unpricedTurns, pricedTurns }
}

/**
 * One file's spend. `records` is every recorded edit of the file by sessions in
 * scope, oldest first; ownership is decided against all of them, so a line one
 * session wrote and another rewrote is the second's.
 */
export function fileCost(path: string, fileLines: string[] | null, records: PersistedFileEditRecord[], editCosts: Map<number, EditCost>): FileCost {
  const owners = fileLines ? attributeFileLines(fileLines, records) : []
  const survivingLines = new Map<number, number>()
  for (const owner of owners) if (owner >= 0) survivingLines.set(owner, (survivingLines.get(owner) ?? 0) + 1)

  const byModel: Record<string, { spent: number; surviving: number }> = {}
  const byProvider = new Map<AgentProvider, number>()
  const sessions = new Set<string>()
  let spent = 0
  let surviving = 0
  let unpricedEdits = 0
  let rewrites = 0
  records.forEach((record, index) => {
    sessions.add(record.sessionKey)
    const kept = survivingLines.get(index) ?? 0
    if (kept === 0 && record.kind !== 'touch') rewrites++
    const cost = editCosts.get(record.id)
    if (!cost || cost.cost === null || cost.perLine === null) {
      unpricedEdits++
      return
    }
    // An edit cannot keep more than it paid for, even if its lines now repeat in the file.
    const keptCost = Math.min(cost.cost, cost.perLine * kept)
    spent += cost.cost
    surviving += keptCost
    const model = cost.model ?? 'unknown'
    const bucket = (byModel[model] ??= { spent: 0, surviving: 0 })
    bucket.spent += cost.cost
    bucket.surviving += keptCost
    byProvider.set(record.provider, (byProvider.get(record.provider) ?? 0) + cost.cost)
  })
  const top = <K>(entries: Iterable<[K, number]>): K | null => {
    let best: K | null = null
    let bestValue = -1
    for (const [key, value] of entries)
      if (value > bestValue) {
        best = key
        bestValue = value
      }
    return best
  }
  return {
    path,
    exists: fileLines !== null,
    edits: records.length,
    unpricedEdits,
    spent,
    surviving,
    discarded: Math.max(0, spent - surviving),
    rewrites,
    lines: fileLines?.length ?? 0,
    attributedLines: owners.filter((owner) => owner >= 0).length,
    sessions: sessions.size,
    topModel: top(Object.entries(byModel).map(([model, value]) => [model, value.spent] as [string, number])),
    topProvider: top(byProvider),
    byModel,
  }
}

export type ModelCost = { model: string; files: number; spent: number; surviving: number }

export type LineCostReport = {
  repoRoot: string
  generatedAt: number
  sessions: number
  /** Edited files in the repository, most spent first; `truncatedFiles` more were not read. */
  files: FileCost[]
  truncatedFiles: number
  totals: {
    spent: number
    surviving: number
    discarded: number
    /** Priced turns that made no edit: reading, planning, answering. */
    unattributed: number
    rewrites: number
    edits: number
    unpricedEdits: number
    pricedTurns: number
    unpricedTurns: number
  }
  models: ModelCost[]
  /** How much of each provider's work had usage to price it. */
  coverage: { provider: AgentProvider; turns: number; pricedTurns: number }[]
}

export { costByModel, groupFiles }
