/** @jsxImportSource @opentui/react */
import { useComposerSlashCommands } from '../../../../lib/plugins/useComposerSlashCommands'
import { useMemo, useRef } from 'react'
import { useDerived, useDerivedCell, type Cell, type ReadableCell } from '../../cell'
import { type Session } from '../../../../lib/types'
import {
  getSlashCommandSuggestions,
  filterSlashCommands,
  markSkillCommands,
  groupSkillCommands,
  type SlashCommandSuggestion,
} from '../../../../lib/slashCommands'
import { type readViewSessionComposerOptions } from '../../../../lib/sessionBackend'
import { TUI_HANDOFF_COMMAND } from '../composerConstants'

export type ComposerSlashMenu = { open: boolean; line: string; commands: SlashCommandSuggestion[] }
const CLOSED_SLASH_MENU: ComposerSlashMenu = { open: false, line: '', commands: [] }

export type UseComposerWaitingStatusSeedGroupContext = {
  composerWaitingSeedCell: Cell<string>
  composerTargetSession: Session | null
  composerDraftCell: ReadableCell<string>
  composerSlashDismissedCell: Cell<boolean>
  selectedSession: Session | null
  composerLiveSlashCommandsCell: Cell<SlashCommandSuggestion[]>
}

export function useComposerWaitingStatusSeedGroup(ctx: UseComposerWaitingStatusSeedGroupContext) {
  const { composerWaitingSeedCell, composerTargetSession, composerDraftCell, composerSlashDismissedCell, selectedSession, composerLiveSlashCommandsCell } = ctx

  const composerWaitingStatusSeedCell = useDerivedCell(
    [composerWaitingSeedCell],
    () => composerWaitingSeedCell.get() || `${composerTargetSession?.provider ?? 'unknown'}:${composerTargetSession?.sessionId ?? 'pending'}`,
    [composerTargetSession?.provider, composerTargetSession?.sessionId],
  )
  const pluginSlashCommands = useComposerSlashCommands('tui', composerTargetSession?.provider ?? selectedSession?.provider ?? 'claude')
  const provider = selectedSession?.provider ?? 'claude'
  const availableCommandsCell = useDerivedCell<SlashCommandSuggestion[]>(
    [composerLiveSlashCommandsCell],
    () => {
      const composerLiveSlashCommands = composerLiveSlashCommandsCell.get()
      const baseline = [...getSlashCommandSuggestions(provider), TUI_HANDOFF_COMMAND]
      const merged: SlashCommandSuggestion[] = [...pluginSlashCommands]
      const localNames = new Set(merged.map((entry) => entry.command))
      merged.push(...markSkillCommands(composerLiveSlashCommands, baseline).filter((entry) => !localNames.has(entry.command)))
      const seen = new Set(merged.map((entry) => entry.command))
      for (const entry of baseline) {
        if (!seen.has(entry.command)) {
          merged.push(entry)
          seen.add(entry.command)
        }
      }
      return merged
    },
    [provider, pluginSlashCommands],
  )
  // The / menu follows the draft by itself. The root knows only that it is open and how many rows it takes.
  const slashLine = useDerivedCell(
    [composerDraftCell],
    () => {
      const draft = composerDraftCell.get()
      if (!draft.startsWith('/')) return ''
      const end = draft.indexOf('\n')
      return end < 0 ? draft : draft.slice(0, end)
    },
    [],
  )
  const composerSlashCell = useDerivedCell<ComposerSlashMenu>(
    [slashLine, composerSlashDismissedCell, availableCommandsCell],
    () => {
      const line = slashLine.get()
      if (!line || composerSlashDismissedCell.get()) return CLOSED_SLASH_MENU
      const query = line.slice(1)
      return { open: true, line, commands: groupSkillCommands(filterSlashCommands(availableCommandsCell.get(), query), query) }
    },
    [],
  )
  const composerSlashOpen = useDerived([composerSlashCell], () => composerSlashCell.get().open)

  const composerAffordancesCacheRef = useRef(
    new Map<
      string,
      {
        commands: SlashCommandSuggestion[]
        options: Awaited<ReturnType<typeof readViewSessionComposerOptions>>
        ts: number
      }
    >(),
  )
  // Composer affordances (slash commands, agent pickers). For Claude,
  // readViewSessionSlashCommands SPAWNS a full `claude` CLI subprocess
  // (createSessionControlQuery → query({resume}), ~1–3s of a CPU core) — so:
  // - never track the live selection or a raw `selectedSession` object (one
  //   spawn per scrub step / per 5s sessions poll — the original progressive
  //   scrub slowdown);
  // - key on the SETTLED committedSessionKey with a per-session TTL cache so
  //   revisits spawn nothing;
  // - for Claude, DON'T fetch on settle at all. Scrubbing across N distinct
  //   sessions still spawned one CLI per settle, sustaining 3–5 concurrent
  //   node processes for the whole scrub — enough system CPU pressure to
  //   starve the render loop for seconds (measured: multi-second commit gaps
  //   mid-scrub). Slash commands and agent pickers only matter once the user
  //   actually engages the composer, so the Claude fetch is deferred to
  //   composerActive. Other providers answer over their SDK/server (no
  //   subprocess) and keep the eager fetch, e.g. for the OpenCode agent chip.
  const committedSessionKeyRef = useRef<string | null>(null)

  return {
    composerWaitingStatusSeedCell,
    composerSlashOpen,
    composerSlashCell,
    composerAffordancesCacheRef,
    committedSessionKeyRef,
  }
}
