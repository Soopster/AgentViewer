'use client'
// The composer's status strip: provider chip, model, context, cost, effort and
// folder, shaped by the shown view (the git cluster beside it is the composer's).
import { Fragment, useEffect, useRef, useState } from 'react'
import type { ReadingPopover } from '@/lib/plugins/barItems'
import {
  isStripStat,
  orderStripGroups,
  shapeStripSegments,
  stripFolderLabel,
  stripSeparatorText,
  type ComposerStripPart,
  type ComposerStripSpec,
} from '@/lib/composerStrip'
import { fmtCost } from '@/lib/analytics'
import { pathBasename } from '@/lib/projectPaths'
import { BUILTIN_VIEW_SPECS, type ViewSpec } from '@/tui/viewSpec'
import type { ContextUsage } from '@/lib/types'
import { useWebViewStyle } from './webViewStyle'
import { useStripReadings } from './useStripReadings'
import { stripStatEntries, type SessionStripStats, type StripTone } from '@/lib/sessionStripStats'
import type { Session } from '@/lib/types'
import { useStripItems } from '@/lib/plugins/useStripItems'
import { modAppStore } from '@/lib/plugins/modApp'
import { webBeads } from '@/components/shell/beadsService'
import { webFocus } from '@/components/shell/focusService'
import { webProjects } from '@/components/shell/projectsService'
import { webSchedules } from '@/components/shell/schedulesService'

const STRIP_ITEM_SERVICES = { beads: webBeads, schedules: webSchedules, 'focus-mode': webFocus, projects: webProjects } as const

type Entry = {
  text: string
  fg: string
  part: ComposerStripPart
  urgent?: boolean
  percent?: number
  tightest?: boolean
  title?: string
  statRow?: boolean
  command?: string
  popover?: ReadingPopover
}

const TONES: Record<StripTone, string> = { dim: 'var(--text-3)', good: 'var(--green)', warn: 'var(--amber)', bad: 'var(--red)' }

export function useComposerStripSpec(): ComposerStripSpec &
  Pick<ViewSpec, 'stripRows' | 'stripHints' | 'stripBadge' | 'stripSeparator' | 'stripOrder' | 'stripFolderStyle'> {
  return { ...BUILTIN_VIEW_SPECS.conversation, ...useWebViewStyle() }
}

function StripClock() {
  const [time, setTime] = useState('')
  useEffect(() => {
    const update = () => setTime(new Date().toTimeString().slice(0, 8))
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [])
  return <time style={{ color: 'var(--amber)', fontWeight: 600 }}>{time}</time>
}

export function ComposerStrip({
  label,
  model,
  effort,
  sessionName,
  accent,
  contextUsage,
  costUsd,
  cwd,
  session,
  stats,
}: {
  label: string
  model?: string
  effort?: string | null
  sessionName?: string | null
  /** CSS colour of the provider. */
  accent: string
  contextUsage: ContextUsage | null
  costUsd: number | null
  cwd: string | null | undefined
  session: Session | null | undefined
  /** Transcript readings, computed only when the view shows one. */
  stats: SessionStripStats | null
}) {
  const spec = useComposerStripSpec()
  const readings = useStripReadings(session, { limits: true, pr: spec.stripPr })
  const pluginItems = useStripItems('web', cwd ?? '', session ? `${session.provider}:${session.id}` : null, STRIP_ITEM_SERVICES, spec.stripPlugins)
  const percentage = contextUsage && Number.isFinite(contextUsage.percentage) ? Math.round(contextUsage.percentage) : null
  // Model and effort are not repeated here: the composer's settings name both.
  const entries: Entry[] = []
  // The provider icon already says whose composer this is; a view may still ask for the chip.
  const style = useWebViewStyle()
  const badge = style.stripBadge ?? 'off'
  if (percentage !== null)
    entries.push({
      text: `ctx:${percentage}%`,
      fg: percentage >= 80 ? 'var(--red)' : percentage >= 60 ? 'var(--amber)' : 'var(--green)',
      part: 'context',
      urgent: percentage >= 60,
      percent: percentage,
    })
  if (costUsd !== null && costUsd >= 0.005)
    entries.push({ text: `cost:~${fmtCost(costUsd)}`, fg: 'var(--text-3)', part: 'cost', title: 'Estimate at list price' })
  if (cwd) entries.push({ text: stripFolderLabel(cwd, spec.stripFolderStyle, pathBasename(cwd)), fg: 'var(--text-3)', part: 'folder', title: cwd })
  for (const { tone, ...entry } of [...readings, ...stripStatEntries(stats)]) entries.push({ ...entry, fg: TONES[tone] })
  for (const item of pluginItems)
    entries.push({
      text: item.text,
      fg: TONES[item.tone],
      part: item.part,
      ...(item.group === 'stats' ? { statRow: true } : {}),
      ...(item.command ? { command: item.command } : {}),
      ...(item.popover ? { popover: item.popover } : {}),
    })
  if (model) entries.push({ text: model, fg: 'var(--cyan)', part: 'model' })
  if (effort) entries.push({ text: effort, fg: 'var(--amber)', part: 'effort' })
  const shaped = shapeStripSegments(entries, spec, { muted: 'var(--text-3)', accent, bright: 'var(--text)' })
  const [first, location, last] = orderStripGroups(
    spec.stripOrder,
    shaped.filter((entry) => entry.part !== 'folder' && !(spec.stripRows === 'two' && isStripStat(entry))),
    shaped.filter((entry) => entry.part === 'folder'),
  )
  const separator = stripSeparatorText(spec.stripSeparator)
  return (
    <span className="brumby-web-composer-strip" data-testid="composer-strip">
      {style.terminalComposer && style.stripClock && (
        <>
          <StripClock />
          {separator}
        </>
      )}
      {badge === 'off' ? null : (
        <span className="brumby-web-composer-badge" style={badge === 'filled' ? { background: accent, color: 'var(--surface)' } : { color: accent }}>
          {badge === 'brackets' ? `[${label.toUpperCase()}]` : badge === 'dot' ? `● ${label.toUpperCase()}` : label.toUpperCase()}
        </span>
      )}
      {[...first, ...location, ...last].map((entry, index) => (
        <Fragment key={`${entry.part}:${entry.text}`}>
          {index > 0 || badge !== 'off' ? (
            <span className="brumby-web-composer-strip-sep" aria-hidden>
              {separator}
            </span>
          ) : null}
          <StripText entry={entry} />
        </Fragment>
      ))}
      {sessionName && (
        <span>
          {separator}
          {sessionName}
        </span>
      )}
      {spec.stripRows === 'two' ? (
        <span className="brumby-web-composer-strip-row" data-testid="composer-strip-stats">
          {shaped.filter(isStripStat).map((entry, index) => (
            <Fragment key={`${entry.part}:${entry.text}`}>
              {index > 0 ? (
                <span className="brumby-web-composer-strip-sep" aria-hidden>
                  {separator}
                </span>
              ) : null}
              <StripText entry={entry} />
            </Fragment>
          ))}
        </span>
      ) : null}
    </span>
  )
}

/** A plugin item with a popover or a command is a button; a popover wins, and a command may open its own. */
function StripText({ entry }: { entry: Entry }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: Event) => {
      if (event.type === 'keydown' ? (event as KeyboardEvent).key === 'Escape' : !root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  const { popover, command } = entry
  if (!popover && !command)
    return (
      <span style={{ color: entry.fg }} title={entry.title}>
        {entry.text}
      </span>
    )
  return (
    <span ref={root} className="brumby-web-composer-strip-anchor">
      <button
        type="button"
        className="brumby-web-composer-strip-action"
        style={{ color: entry.fg }}
        title={entry.title}
        aria-expanded={popover ? open : undefined}
        aria-haspopup={popover ? 'dialog' : undefined}
        onClick={() => {
          if (popover) setOpen((value) => !value)
          else if (command) modAppStore.host()?.runCommand(command)
        }}
      >
        {entry.text}
      </button>
      {popover && open ? (
        <div className="brumby-web-composer-strip-popover" role="dialog" aria-label={popover.title ?? 'Details'}>
          {popover.title ? <div className="brumby-web-composer-strip-popover-title">{popover.title}</div> : null}
          {popover.rows.map((row, index) =>
            row.heading ? (
              <div key={index} className="brumby-web-composer-strip-popover-heading">
                {row.label ?? row.value}
              </div>
            ) : (
              <div key={index} className="brumby-web-composer-strip-popover-row">
                <span>{row.label}</span>
                {row.value ? <span style={{ color: TONES[row.tone ?? 'dim'] }}>{row.value}</span> : null}
              </div>
            ),
          )}
          {popover.footer ? <div className="brumby-web-composer-strip-popover-footer">{popover.footer}</div> : null}
        </div>
      ) : null}
    </span>
  )
}
