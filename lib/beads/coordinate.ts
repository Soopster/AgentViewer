// The Coordinator bridge: an epic's unfinished steps become a playbook (one phase per
// dependency layer), and what the team finishes is written back onto the issues.

import { indexBeads, type Bead, type BeadBoard } from './model'
import { applyBeadOperation } from './operations'

const plain = (text: string) => text.replace(/\{\{/g, '{ {')

/** Pure: the playbook for an epic. Throws when there is nothing a team could do. */
export function epicPlaybook(board: BeadBoard, epicId: string, now = Date.now()) {
  const index = indexBeads(board.issues, now)
  const epic = index.byId.get(epicId)
  if (!epic) throw new Error(`No issue "${epicId}"`)
  const inside: Bead[] = []
  const walk = (id: string) => {
    for (const child of index.children.get(id) ?? []) {
      if (index.children.get(child.id)?.length) walk(child.id)
      else if (index.state.get(child.id) !== 'closed') inside.push(child)
    }
  }
  walk(epic.id)
  const work = inside.filter((bead) => bead.type !== 'gate' && index.state.get(bead.id) !== 'deferred')
  if (!work.length) throw new Error(`${epic.id} has no unfinished work for a team`)
  const ids = new Set(work.map((bead) => bead.id))
  // Waiting on an epic means waiting on its unfinished work.
  const leaves = (id: string, seen: Set<string>): string[] => {
    const children = index.children.get(id)
    if (!children?.length || seen.has(id)) return [id]
    seen.add(id)
    return children.filter((child) => index.state.get(child.id) !== 'closed').flatMap((child) => leaves(child.id, seen))
  }
  const needs = (id: string): string[] => (index.blockers.get(id) ?? []).flatMap((need) => leaves(need, new Set()))
  // A step that waits on something no teammate can finish (a gate, outside work) is left for later.
  const outside = (bead: Bead, seen = new Set<string>()): boolean =>
    !seen.has(bead.id) && (seen.add(bead.id), needs(bead.id).some((id) => !ids.has(id) || outside(index.byId.get(id)!, seen)))
  const doable = work.filter((bead) => !outside(bead))
  if (!doable.length) throw new Error(`Everything left in ${epic.id} waits on a gate or work outside the epic`)
  const depths = new Map<string, number>()
  const depth = (id: string): number => {
    const known = depths.get(id)
    if (known !== undefined) return known
    depths.set(id, 0)
    const value = Math.max(0, ...needs(id).map((need) => depth(need) + 1))
    depths.set(id, value)
    return value
  }
  const layers: string[][] = []
  for (const bead of doable) (layers[depth(bead.id)] ??= []).push(bead.id)
  const phases = layers
    .filter((layer) => layer?.length)
    .map((layer, at) => ({
      title: `Wave ${at + 1}`,
      tasks: layer.map((id) => {
        const bead = index.byId.get(id)!
        return {
          key: id,
          title: plain(`[${id}] ${bead.title}`).slice(0, 200),
          role: 'teammate' as const,
          detail: plain(
            `${bead.description || bead.title}\n\nPart of ${epic.id}: ${epic.title}. Finish by saying what you changed and how you verified it.`,
          ).slice(0, 8000),
          dependsOn: [...new Set(needs(id))],
        }
      }),
    }))
  return { name: `beads-${epic.id.replace(/[^a-z0-9]+/g, '-')}`.slice(0, 64), description: plain(epic.title).slice(0, 200), maxAgents: 4, phases }
}

export type TeamTask = { title: string; status: string; resultSummary?: string; ownerAgentId?: string }

/** Pure: brings issues up to what the team's board says. Idempotent; returns whether anything changed. */
export function applyTeamTasks(board: BeadBoard, tasks: readonly TeamTask[], now = Date.now()): boolean {
  let changed = false
  for (const task of tasks) {
    const id = /^\[([a-z]{1,8}-[a-z0-9.]+)\] /.exec(task.title)?.[1]
    const bead = id ? board.issues.find((item) => item.id === id) : undefined
    if (!bead || bead.status === 'closed') continue
    const by = `team:${task.ownerAgentId ?? 'coordinator'}`
    if (task.status === 'completed') {
      applyBeadOperation(board, { type: 'close', id: bead.id, reason: task.resultSummary ?? 'completed by the team' }, { by, now })
      changed = true
    } else if (task.status === 'failed') {
      const text = `Team task failed: ${task.resultSummary ?? 'no reason given'}`.slice(0, 4000)
      if (bead.comments.some((comment) => comment.text === text)) continue
      applyBeadOperation(board, { type: 'release', id: bead.id }, { by, now })
      applyBeadOperation(board, { type: 'comment', id: bead.id, text }, { by, now })
      changed = true
    } else if (
      (task.status === 'claimed' || task.status === 'planning' || task.status === 'planned' || task.status === 'in_progress') &&
      bead.status !== 'in_progress'
    ) {
      bead.status = 'in_progress'
      bead.assignee = by
      bead.updatedAt = now
      board.events.push({ at: now, id: bead.id, kind: 'claimed', by })
      changed = true
    }
  }
  return changed
}
