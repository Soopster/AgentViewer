import { projectedPrefix } from './liveProjection'
import { packedLineCount } from '../transcriptBodies'
import type { TuiTranscriptCard } from '../../format'
import { canonicalToolName } from '../../format/tools'
import type { AgentToolGroupCard } from './types'

export type StripTodo = { status: 'completed' | 'in_progress' | 'pending' | 'other'; text: string }
export type TaskStripState = { done: number; total: number; active: string | null; todos: StripTodo[] }

const GLYPH_STATUS: Record<string, StripTodo['status']> = { '✓': 'completed', '◐': 'in_progress', '○': 'pending', '·': 'other' }
export const TODO_STRIP_GLYPH: Record<StripTodo['status'], string> = { completed: '✓', in_progress: '◐', pending: '○', other: '·' }

function todosOf(card: TuiTranscriptCard): StripTodo[] | null {
  // Accessing expandedLines materializes deferred tool output. Only inspect
  // possible TodoWrite calls, keeping the line fallback for older cards.
  if (card.toolNames?.length && !card.toolNames.some((name) => canonicalToolName(name) === 'TodoWrite')) return null
  // The worker always leaves TodoWrite bodies open, including legacy cards.
  if (packedLineCount(card) !== undefined) return null
  const lines = card.expandedLines.length > 0 ? card.expandedLines : card.lines
  if (!lines[0]?.text.startsWith('tool TodoWrite')) return null
  const todos: StripTodo[] = []
  for (const line of lines) {
    const match = line.text.match(/^ {2}(\S) (.*)$/)
    const status = match ? GLYPH_STATUS[match[1]!] : undefined
    if (status) todos.push({ status, text: match![2]!.trim() })
  }
  return todos
}

// Cached tabs remount the pane with the same immutable projection. Cache
// negative results too, since those require scanning the entire transcript.
const taskStrips = new WeakMap<readonly TuiTranscriptCard[], TaskStripState | null>()

/** The open session's current todo list, read from its newest TodoWrite call (each call restates the whole list).
 * Null when there is none, or nothing is left to do — a finished plan earns no row. */
export function latestTaskStrip(cards: readonly TuiTranscriptCard[]): TaskStripState | null {
  const cached = taskStrips.get(cards)
  if (cached !== undefined) return cached
  const strip = findTaskStrip(cards)
  taskStrips.set(cards, strip)
  return strip
}

function findTaskStrip(cards: readonly TuiTranscriptCard[]): TaskStripState | null {
  const prefix = projectedPrefix(cards)
  for (let index = cards.length - 1; index >= (prefix?.length ?? 0); index -= 1) {
    const card = cards[index]!
    const inner = (card as AgentToolGroupCard).agentToolCards
    for (let at = (inner?.length ?? 1) - 1; at >= 0; at -= 1) {
      const todos = todosOf(inner ? inner[at]! : card)
      if (!todos) continue
      const done = todos.filter((todo) => todo.status === 'completed').length
      if (todos.length === 0 || done === todos.length) return null
      return {
        done,
        total: todos.length,
        active: todos.find((todo) => todo.status === 'in_progress')?.text ?? todos.find((todo) => todo.status === 'pending')?.text ?? null,
        todos,
      }
    }
  }
  return prefix ? latestTaskStrip(prefix) : null
}

export const TASK_STRIP_EXPANDED_MAX = 8
/** Rows the strip takes out of the pane's body. */
export function taskStripRows(state: TaskStripState | null, expanded: boolean): number {
  if (!state) return 0
  return expanded ? 1 + Math.min(state.todos.length, TASK_STRIP_EXPANDED_MAX) : 1
}
