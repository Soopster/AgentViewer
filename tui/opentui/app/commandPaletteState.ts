// The command palette's own state and keys. The root knows whether it is open and which commands exist, and no more.
import type { KeyEvent } from '@opentui/core'
import type { Cell } from '../cell'
import { COMMAND_CATEGORY_ORDER } from './commands'
import type { PaletteCommand, PaletteRow } from './types'

export type CommandPaletteState = {
  readonly query: string
  readonly index: number
  readonly guide?: ReturnType<typeof import('./shortcutGuide').shortcutGuide>
}
export const EMPTY_COMMAND_PALETTE: CommandPaletteState = { query: '', index: 0 }
export type CommandPaletteCell = Cell<CommandPaletteState>

/** The commands in the order the rows show them, which is the order the selection counts in. */
export function filterPaletteCommands(commands: readonly PaletteCommand[], query: string): PaletteCommand[] {
  const q = query.toLowerCase()
  if (!q) return COMMAND_CATEGORY_ORDER.flatMap((category) => commands.filter((cmd) => cmd.category === category))
  const shortcut = q.replace(/(?:ctrl|control)\+/g, '⌃').replace(/shift\+/g, '⇧')
  return commands.filter(
    (cmd) => `${cmd.label} ${cmd.key} ${cmd.category}`.toLowerCase().includes(q) || (q !== shortcut && cmd.key.toLowerCase().includes(shortcut)),
  )
}

/** The filtered commands as rows, under category headings while nothing is typed. */
export function commandPaletteRows(filtered: readonly PaletteCommand[], query: string): PaletteRow[] {
  const entries = filtered.map((cmd, cmdIndex): PaletteRow & { kind: 'cmd' } => ({ kind: 'cmd', cmd, cmdIndex }))
  if (query) return entries
  return COMMAND_CATEGORY_ORDER.flatMap((category): PaletteRow[] => {
    const rows = entries.filter((entry) => entry.cmd.category === category)
    return rows.length ? [{ kind: 'header', label: category }, ...rows] : []
  })
}

const PAGE = 10

/** One key while the palette is open. It takes every key. */
export function handleCommandPaletteKey(
  key: Pick<KeyEvent, 'name' | 'ctrl' | 'meta'>,
  sequence: string,
  {
    palette,
    toggleGuide,
    commands,
    run,
    close,
  }: {
    toggleGuide: () => void
    palette: CommandPaletteCell
    commands: readonly PaletteCommand[]
    run: (commandId: string) => void
    close: () => void
  },
): void {
  const { query, index, guide } = palette.get()
  if (key.name === 'tab') {
    toggleGuide()
    return
  }
  commands = guide?.commands ?? commands
  if (key.name === 'escape' || sequence === '?') {
    close()
    return
  }
  const type = (next: string) => palette.set({ guide, query: next, index: 0 })
  const move = (to: number) => {
    const last = Math.max(0, filterPaletteCommands(commands, query).length - 1)
    palette.set({ guide, query, index: Math.max(0, Math.min(last, to)) })
  }
  if (key.name === 'down' || (key.ctrl && key.name === 'j')) move(index + 1)
  else if (key.name === 'up' || (key.ctrl && key.name === 'k')) move(index - 1)
  else if (key.name === 'pagedown') move(index + PAGE)
  else if (key.name === 'pageup') move(index - PAGE)
  else if (key.name === 'home') move(0)
  else if (key.name === 'end') move(Infinity)
  else if (key.name === 'return') {
    const command = filterPaletteCommands(commands, query)[index]
    if (command) run(command.id)
  } else if (key.name === 'backspace' || key.name === 'delete') type(query.slice(0, -1))
  else if (!key.ctrl && !key.meta && sequence.length === 1 && sequence >= ' ') type(query + sequence)
}
