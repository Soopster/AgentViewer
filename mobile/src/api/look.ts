// Brumby's transcript views on a phone: the terminal's and web's own specs (tui/viewSpec.ts), read as
// what a phone can draw. No Nitro imports: the smoke runs it under Bun.
import {
  builtinViewSpec,
  customViewSpec,
  normalizeBuiltinViewOverrides,
  normalizeCustomViews,
  TRANSCRIPT_VIEW_DESCRIPTIONS,
  TRANSCRIPT_VIEW_DISPLAY_NAMES,
  VIEW_SPEC_BASES,
  type BuiltinViewOverrides,
  type CustomView,
  type ViewSpec,
} from '../../../tui/viewSpec'
import type { Row } from './rows'

export type ToolRow = Extract<Row, { kind: 'tool' }>
export type Look = {
  prompt: 'bubble' | 'card' | 'band' | 'ruled' | 'plain'
  promptMarker: string
  replyMarker: string
  markerColor: ViewSpec['markerColor']
  boldPrompts: boolean
  /** How calls are drawn; `counts` joins a run of them into one line. */
  tools: 'none' | 'cards' | 'lines' | 'log' | 'shell' | 'previews' | 'counts'
  thinking: 'none' | 'plain' | 'amber'
  /** Which rows start unfolded. */
  open: 'none' | 'edits' | 'tools' | 'all'
  replies: boolean
  notices: boolean
  turns: 'none' | 'gap' | 'rule' | 'time'
  dense: boolean
  times: boolean
  theme: string | null
}

/** The phone's own look, which no other surface has. */
export const PHONE_VIEW = 'phone'
const PHONE_LOOK: Look = {
  prompt: 'bubble',
  promptMarker: '',
  replyMarker: '',
  markerColor: 'role',
  boldPrompts: false,
  tools: 'counts',
  thinking: 'none',
  open: 'none',
  replies: true,
  notices: true,
  turns: 'none',
  dense: false,
  times: false,
  theme: null,
}

export function lookOf(spec: ViewSpec): Look {
  const cards = spec.flow === 'cards'
  const marked = spec.messageLayout === 'markers'
  const prose = spec.cardFilter === 'prose' || spec.cardFilter === 'prompts'
  return {
    prompt:
      spec.messageLayout === 'bubbles'
        ? 'bubble'
        : cards
          ? 'card'
          : spec.promptBand === 'ruled'
            ? 'ruled'
            : ['plain', 'continuous', 'faint'].includes(spec.promptBand)
              ? 'plain'
              : 'band',
    promptMarker: marked ? spec.promptMarker : '',
    replyMarker: !marked || cards || spec.replyMarker === 'blank' ? '' : spec.replyMarker === 'tone' ? '●' : spec.replyMarker,
    markerColor: spec.markerColor,
    boldPrompts: spec.userBold,
    tools:
      prose || spec.showToolCalls === false
        ? 'none'
        : spec.toolRows === 'compact-counts' || spec.toolGrouping === 'agents'
          ? 'counts'
          : spec.toolRows === 'command-previews' || spec.toolRows === 'tree-previews'
            ? 'previews'
            : spec.toolRows === 'activity-log'
              ? 'log'
              : spec.toolRows === 'dollar-shell'
                ? 'shell'
                : cards
                  ? 'cards'
                  : 'lines',
    thinking: prose || !spec.showThinking || spec.thinking === 'details-only' ? 'none' : spec.thinking === 'amber-italic' ? 'amber' : 'plain',
    open: spec.foldDefault === 'expand-all' ? 'all' : spec.foldDefault === 'tools-open' ? 'tools' : spec.foldDefault === 'diffs-open' ? 'edits' : 'none',
    replies: spec.cardFilter !== 'prompts',
    notices: !prose && spec.showBackgroundNotifications,
    turns: spec.turnBoundaries === 'none' ? 'none' : spec.turnBoundaries === 'gaps' ? 'gap' : spec.turnBoundaries === 'rules' ? 'rule' : 'time',
    dense: spec.density === 'dense',
    times: spec.promptTimestamps,
    theme: spec.viewTheme,
  }
}

/** The views made and edited on one computer, as `GET /api/views` returns them. */
export type SavedViews = { views: CustomView[]; builtins: BuiltinViewOverrides }
export const NO_VIEWS: SavedViews = { views: [], builtins: {} }

/** Checked field by field: the computer may run a newer Brumby than this app was built from. */
export function readViews(raw: unknown): SavedViews {
  const held = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  return { views: normalizeCustomViews(held.views), builtins: normalizeBuiltinViewOverrides(held.builtins) }
}

export type ViewChoice = { id: string; label: string; text: string; yours: boolean; look: Look }

/** A person's own views carry their computer in their id: two computers can each have a `view-1`. */
export function viewChoices(machine: string, saved: SavedViews): ViewChoice[] {
  return [
    { id: PHONE_VIEW, label: 'Phone', text: 'Bubbles and folded steps, made for this screen', yours: false, look: PHONE_LOOK },
    ...saved.views.map((view) => ({
      id: `${machine}:${view.id}`,
      label: view.name,
      text: `Yours, based on ${TRANSCRIPT_VIEW_DISPLAY_NAMES[view.base]}`,
      yours: true,
      look: lookOf(customViewSpec(view)),
    })),
    // Engineering is Stream inside a desktop workspace, which a phone has no room for.
    // The computers' own Phone view is this app's look drawn for a desk, so it is not offered twice.
    ...VIEW_SPEC_BASES.filter((id) => id !== PHONE_VIEW).map((id) => ({
      id,
      label: TRANSCRIPT_VIEW_DISPLAY_NAMES[id],
      text: TRANSCRIPT_VIEW_DESCRIPTIONS[id],
      yours: false,
      look: lookOf(builtinViewSpec(id, saved.builtins)),
    })),
  ]
}

/** The chosen view, or the phone's own when this computer does not have it. */
export const chosenView = (choices: readonly ViewChoice[], id: string): ViewChoice => choices.find((choice) => choice.id === id) ?? choices[0]!

export type Drawn =
  | { type: 'row'; key: string; row: Row; lead: boolean; open: boolean }
  | { type: 'calls'; key: string; text: string; state: ToolRow['state']; /** How many of them failed. */ failed: number; open: boolean }
  | { type: 'turn'; key: string; text: string }

const EDITS = /^(edit|multiedit|write|notebookedit|apply_patch|update|create|str_replace)/i
const SHELL = /^(bash|shell|exec|exec_command|local_shell|run_command|powershell)/i
const READS = /^(read|view|cat|open)/i
const SEARCHES = /^(grep|glob|search|find|ls|list|websearch|webfetch|toolsearch)/i
export const isShell = (name: string) => SHELL.test(name)

function countCalls(calls: readonly ToolRow[]): string {
  const counts = new Map<string, number>()
  for (const { name } of calls) {
    const kind = SHELL.test(name)
      ? 'Ran|command'
      : EDITS.test(name)
        ? 'Edited|file'
        : READS.test(name)
          ? 'Read|file'
          : SEARCHES.test(name)
            ? 'Made|search'
            : 'Used|tool'
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }
  return [...counts]
    .map(([kind, count], index) => {
      const [verb, noun] = kind.split('|') as [string, string]
      return `${index ? verb.toLowerCase() : verb} ${count === 1 ? 'a' : count} ${count === 1 ? noun : noun === 'search' ? 'searches' : `${noun}s`}`
    })
    .join(', ')
}

export function spent(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

/** `flipped` holds the keys a person folded or unfolded, against how the view starts them. */
export function arrange(rows: readonly Row[], look: Look, flipped: ReadonlySet<string>, running: boolean): Drawn[] {
  const drawn: Drawn[] = []
  let calls: ToolRow[] = []
  let started: number | undefined
  let ended: number | undefined
  let prompt = ''
  let replying = false
  const startsOpen = (row: Row) =>
    row.kind === 'thinking'
      ? look.open === 'all'
      : row.kind === 'tool' && (look.open === 'all' || look.open === 'tools' || (look.open === 'edits' && EDITS.test(row.name)))
  const add = (row: Row, lead: boolean) => {
    drawn.push({ type: 'row', key: row.key, row, lead, open: startsOpen(row) !== flipped.has(row.key) })
  }
  const flush = () => {
    if (!calls.length) return
    // The first call names the run, so the line keeps its place while the run grows.
    const key = `calls:${calls[0]!.key}`
    const open = (look.open === 'all' || look.open === 'tools') !== flipped.has(key)
    drawn.push({
      type: 'calls',
      key,
      text: countCalls(calls),
      open,
      failed: calls.filter((call) => call.state === 'failed').length,
      state: calls.some((call) => call.state === 'running') ? 'running' : calls.some((call) => call.state === 'failed') ? 'failed' : 'done',
    })
    if (open) for (const call of calls) add(call, false)
    calls = []
  }
  const endTurn = (finished: boolean) => {
    flush()
    if (!prompt || !drawn.length) return
    if (look.turns === 'time' && finished && started !== undefined && ended !== undefined && ended > started)
      drawn.push({ type: 'turn', key: `turn:${prompt}`, text: `Worked for ${spent(ended - started)}` })
    else if (look.turns === 'rule' && finished) drawn.push({ type: 'turn', key: `turn:${prompt}`, text: '' })
  }
  for (const row of rows) {
    if (row.kind === 'user') {
      endTurn(true)
      prompt = row.key
      started = row.at
      ended = undefined
      replying = false
      add(row, true)
      continue
    }
    ended = row.at ?? ended
    if (row.kind === 'tool') {
      if (look.tools === 'none') continue
      replying = false
      // A sub-agent opens beside the conversation, so it is not folded away.
      if (look.tools === 'counts' && !row.agent) calls.push(row)
      else {
        flush()
        add(row, true)
      }
      continue
    }
    if (row.kind === 'thinking' ? look.thinking === 'none' : row.kind === 'note' ? !look.notices && row.notice === true : false) continue
    if (!look.replies) continue
    flush()
    const prose = row.kind === 'text' || row.kind === 'heading' || row.kind === 'code'
    add(row, prose && !replying)
    replying = prose
  }
  // After the last turn there is nothing to rule off from.
  if (look.turns === 'rule') flush()
  else endTurn(!running)
  return drawn
}
