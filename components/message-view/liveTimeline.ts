import { messageOwner } from '../../lib/composerTranscript'
import type { TimelineRow } from './types'

function ownerKey(row: TimelineRow) {
  return `${messageOwner(row.message)}\u0000${row.message.uuid}`
}

// One merge function per immutable history. Ordinary prose only appends.
// Index on the first possible replacement, then visit just the live IDs.
// A project feed may contain the same provider UUID in multiple sessions.
export function createLiveTimelineMerge(persisted: TimelineRow[]) {
  let positions: Map<string, number | number[]> | undefined
  return (live: TimelineRow[]) => {
    if (!persisted.length) return live
    if (!live.length) return persisted
    let merged: TimelineRow[] | undefined
    let replaced: Set<string> | undefined
    for (const row of live) {
      if (
        !row.message.blocks.some(
          (block) => (block.type === 'thinking' && block.reasoning) || (row.message.provider === 'codex' && block.type === 'tool_thread'),
        )
      )
        continue
      if (!positions) {
        positions = new Map()
        for (let i = 0; i < persisted.length; i++) {
          const key = ownerKey(persisted[i]!)
          const previous = positions.get(key)
          if (previous === undefined) positions.set(key, i)
          else if (typeof previous === 'number') positions.set(key, [previous, i])
          else previous.push(i)
        }
      }
      const key = ownerKey(row)
      const indices = positions.get(key)
      if (indices === undefined) continue
      merged ??= persisted.slice()
      replaced ??= new Set()
      replaced.add(key)
      for (const i of typeof indices === 'number' ? [indices] : indices) {
        merged[i] = { ...persisted[i]!, message: row.message }
      }
    }
    if (!merged || !replaced) return persisted.concat(live)
    for (const row of live) if (!replaced.has(ownerKey(row))) merged.push(row)
    return merged
  }
}
