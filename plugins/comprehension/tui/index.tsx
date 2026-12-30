/** @jsxImportSource @opentui/react */
// TUI entry for Comprehension debt: files ranked by agent-written lines no
// person has had on screen. ⏎ opens a file at its longest unread run (the
// editor records what you then read), `r` twice marks a file read, `d` groups
// by directory.
import { SpanText } from '../../../tui/opentui/shell/sdk'
import { useEffect, useMemo, useState } from 'react'
import { groupComprehension, unseenShare, type ComprehensionReport } from '../../../lib/comprehension/model'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import {
  fitText,
  KeyHints,
  MODAL_CONTENT_Z_INDEX,
  popoverFrameCells,
  popoverRootProps,
  type TuiPluginView,
  type TuiPluginViewProps,
  useKeyDispatch,
  wheelKeys,
} from '../../../tui/opentui/shell/sdk'

type Row = { key: string; label: string; agentLines: number; unseenLines: number; path: string | null; line: number | null; age: string }

function age(ms: number | null): string {
  if (!ms) return ''
  const minutes = Math.round((Date.now() - ms) / 60_000)
  return minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.round(minutes / 60)}h` : `${Math.round(minutes / 1440)}d`
}

function Comprehension({ services, theme, accent, width, height, placement, registerKeys, close }: TuiPluginViewProps) {
  const wheel = wheelKeys(useKeyDispatch())
  const service = services.comprehension
  const cwd = services.repository?.cwd ?? services.session?.session?.cwd ?? null
  const openFile = services['open-file']
  const [report, setReport] = useState<ComprehensionReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dirs, setDirs] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [armed, setArmed] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!service) return undefined
    const controller = new AbortController()
    service
      .report(cwd, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setReport(next)
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause))
      })
    return () => controller.abort()
  }, [service, cwd, reload])

  const rows = useMemo<Row[]>(() => {
    if (!report) return []
    if (dirs)
      return groupComprehension(report.files, 2).map((group) => ({
        key: group.key,
        label: `${group.key} (${group.files})`,
        agentLines: group.agentLines,
        unseenLines: group.unseenLines,
        path: null,
        line: null,
        age: '',
      }))
    return report.files.map((file) => ({
      key: file.path,
      label: file.path,
      agentLines: file.agentLines,
      unseenLines: file.unseenLines,
      path: file.path,
      line: file.unseenRuns[0] ? file.unseenRuns[0].start + 1 : null,
      age: age(file.newestAgentEditAt),
    }))
  }, [report, dirs])
  useEffect(() => {
    setCursor(0)
    setArmed(null)
  }, [dirs])

  const open = (index: number) => {
    const row = rows[index]
    if (!row?.path || !openFile || !report) return
    if (placement === 'overlay') close()
    openFile.open(`${report.repoRoot}/${row.path}`, row.line)
  }
  const markRead = (index: number) => {
    const row = rows[index]
    if (!row?.path || !service || !report) return
    if (armed !== row.path) {
      setArmed(row.path)
      return
    }
    setArmed(null)
    void service.markRead(`${report.repoRoot}/${row.path}`).then(() => {
      services.notices?.show('info', `Marked ${row.path} read`)
      setReload((value) => value + 1)
    })
  }

  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape' || key.sequence === 'q') {
        if (armed) setArmed(null)
        else close()
        return true
      }
      if (key.name === 'down' || key.sequence === 'j') {
        setArmed(null)
        setCursor((value) => Math.min(value + 1, Math.max(rows.length - 1, 0)))
        return true
      }
      if (key.name === 'up' || key.sequence === 'k') {
        setArmed(null)
        setCursor((value) => Math.max(value - 1, 0))
        return true
      }
      if (key.sequence === 'd') {
        setDirs((value) => !value)
        return true
      }
      if (key.sequence === 'r') {
        markRead(cursor)
        return true
      }
      if (key.name === 'return') {
        open(cursor)
        return true
      }
      setArmed(null)
      return placement === 'overlay'
    })
    return () => registerKeys(null)
  })

  const docked = placement !== 'overlay'
  const frame = popoverFrameCells(docked)
  const popW = docked ? width : Math.min(width - 4, 120)
  const popH = docked ? height : Math.min(height - 2, 36)
  const innerW = popW - frame - 2
  const listRows = Math.max(popH - frame - 6, 3)
  const start = Math.max(0, Math.min(cursor - Math.floor(listRows / 2), rows.length - listRows))
  const numbers = 34
  const totals = report?.totals
  const header = !report
    ? error
      ? 'Comprehension debt'
      : 'Reading the index…'
    : `${totals!.unseenLines.toLocaleString('en-US')} of ${totals!.agentLines.toLocaleString('en-US')} agent-written lines never on a person's screen (${unseenShare(totals!.unseenLines, totals!.agentLines)})`
  const note = !report
    ? ''
    : `${totals!.filesFullyUnseen} of ${totals!.files} files not read at all · seen lines come from the editor, open edit cards and files marked read`
  const selectedPath = rows[cursor]?.path
  const hints =
    armed && armed === selectedPath
      ? `r again marks ${armed} read · esc keeps it`
      : `j/k move · d ${dirs ? 'files' : 'directories'}${!dirs && openFile ? ' · ⏎ open at the unread code' : ''}${!dirs ? ' · r mark read' : ''} · esc close`

  return (
    <box
      id="comprehension"
      {...popoverRootProps(
        docked,
        { top: Math.max(Math.floor((height - popH) / 2), 0), left: Math.max(Math.floor((width - popW) / 2), 0), width: popW, height: popH },
        MODAL_CONTENT_Z_INDEX,
      )}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={docked ? undefined : ' Comprehension debt '}
      titleColor={accent}
    >
      <box paddingX={1} backgroundColor={theme.surface2} flexDirection="column">
        <text fg={accent} wrapMode="none">
          {fitText(header, innerW)}
        </text>
        <text fg={theme.muted} wrapMode="none">
          {fitText(note || ' ', innerW)}
        </text>
      </box>
      <box paddingX={1}>
        <text fg={theme.dim} wrapMode="none" selectable={false}>
          {fitText(
            `${(dirs ? ' directory' : ' file').padEnd(innerW - numbers)}${'unread'.padStart(9)}${'of'.padStart(8)}${'share'.padStart(7)}${'newest'.padStart(9)}`,
            innerW,
          )}
        </text>
      </box>
      <box paddingX={1} flexDirection="column" height={listRows} {...wheel}>
        {error ? (
          <text fg={theme.red} wrapMode="word" width={innerW}>
            {error}
          </text>
        ) : !service ? (
          <text fg={theme.dim}>This host offers no comprehension service.</text>
        ) : !report ? null : rows.length === 0 ? (
          <text fg={theme.dim}>No code in this repository is attributed to an agent session.</text>
        ) : (
          rows.slice(start, start + listRows).map((row, offset) => {
            const index = start + offset
            const selected = index === cursor
            const share = row.agentLines ? row.unseenLines / row.agentLines : 0
            const tone = row.unseenLines === 0 ? theme.green : share >= 0.75 ? theme.red : share >= 0.25 ? theme.amber : theme.text
            return (
              <box
                key={row.key}
                id={`comprehension-row:${index}`}
                backgroundColor={selected ? theme.surface3 : theme.surface}
                onMouseDown={() => {
                  if (selected) open(index)
                  else setCursor(index)
                }}
              >
                <SpanText wrapMode="none" selectable={false}>
                  <span fg={theme.cyan}>{selected ? '▎' : ' '}</span>
                  <span fg={theme.text}>{fitText(row.label, innerW - numbers - 1).padEnd(innerW - numbers - 1)}</span>
                  <span fg={tone}>{String(row.unseenLines).padStart(9)}</span>
                  <span fg={theme.muted}>{String(row.agentLines).padStart(8)}</span>
                  <span fg={tone}>{unseenShare(row.unseenLines, row.agentLines).padStart(7)}</span>
                  <span fg={theme.muted}>{row.age.padStart(9)}</span>
                </SpanText>
              </box>
            )
          })
        )}
      </box>
      <box paddingX={1} backgroundColor={theme.surface2}>
        <KeyHints hint={hints} theme={theme} fg={theme.dim} width={innerW} />
      </box>
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'comprehension',
  views: { comprehension: Comprehension },
}
