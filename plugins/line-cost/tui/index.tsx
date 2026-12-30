/** @jsxImportSource @opentui/react */
// TUI entry for Cost of code: every edited file in the repository with what it
// cost to write and how much of that is still in it; `d` groups by directory,
// `m` by model, `s` changes the order, ⏎ opens a file.
import { SpanText } from '../../../tui/opentui/shell/sdk'
import { useEffect, useMemo, useState } from 'react'
import { costLabel, coverageNote, keptShare, sortFileCosts, SORT_LABELS, type LineCostSort } from '../../../lib/lineCost/format'
import { groupFiles } from '../../../lib/lineCost/groups'
import type { LineCostReport } from '../../../lib/lineCost/model'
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

type Mode = 'files' | 'dirs' | 'models'
type Row = {
  key: string
  label: string
  spent: number
  surviving: number
  discarded: number
  rewrites: number
  unpriced: number
  model: string | null
  path: string | null
}
const SORTS: LineCostSort[] = ['spent', 'discarded', 'rewrites']

function LineCost({ services, theme, accent, width, height, placement, registerKeys, close }: TuiPluginViewProps) {
  const wheel = wheelKeys(useKeyDispatch())
  const service = services['line-cost']
  const cwd = services.repository?.cwd ?? services.session?.session?.cwd ?? null
  const openFile = services['open-file']
  const [report, setReport] = useState<LineCostReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('files')
  const [sort, setSort] = useState<LineCostSort>('spent')
  const [cursor, setCursor] = useState(0)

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
  }, [service, cwd])

  const rows = useMemo<Row[]>(() => {
    if (!report) return []
    if (mode === 'models') {
      return report.models.map((model) => ({
        key: model.model,
        label: model.model,
        spent: model.spent,
        surviving: model.surviving,
        discarded: Math.max(0, model.spent - model.surviving),
        rewrites: 0,
        unpriced: 0,
        model: null,
        path: null,
      }))
    }
    if (mode === 'dirs') {
      return sortFileCosts(
        groupFiles(report.files, 2).map((group) => ({ ...group, path: group.key })),
        sort,
      ).map((group) => ({
        key: group.key,
        label: `${group.key} (${group.files})`,
        spent: group.spent,
        surviving: group.surviving,
        discarded: group.discarded,
        rewrites: group.rewrites,
        unpriced: group.unpricedEdits,
        model: group.topModel,
        path: null,
      }))
    }
    return sortFileCosts(report.files, sort).map((file) => ({
      key: file.path,
      label: file.exists ? file.path : `${file.path} (gone)`,
      spent: file.spent,
      surviving: file.surviving,
      discarded: file.discarded,
      rewrites: file.rewrites,
      unpriced: file.unpricedEdits,
      model: file.topModel,
      path: file.exists ? file.path : null,
    }))
  }, [report, mode, sort])

  useEffect(() => {
    setCursor(0)
  }, [mode, sort])

  const open = (index: number) => {
    const row = rows[index]
    if (!row?.path || !openFile || !report) return
    if (placement === 'overlay') close()
    openFile.open(`${report.repoRoot}/${row.path}`)
  }

  useEffect(() => {
    registerKeys((key) => {
      if (key.name === 'escape' || key.sequence === 'q') {
        close()
        return true
      }
      if (key.name === 'down' || key.sequence === 'j') {
        setCursor((value) => Math.min(value + 1, Math.max(rows.length - 1, 0)))
        return true
      }
      if (key.name === 'up' || key.sequence === 'k') {
        setCursor((value) => Math.max(value - 1, 0))
        return true
      }
      if (key.sequence === 'd') {
        setMode((value) => (value === 'dirs' ? 'files' : 'dirs'))
        return true
      }
      if (key.sequence === 'm') {
        setMode((value) => (value === 'models' ? 'files' : 'models'))
        return true
      }
      if (key.sequence === 's') {
        setSort((value) => SORTS[(SORTS.indexOf(value) + 1) % SORTS.length])
        return true
      }
      if (key.name === 'return') {
        open(cursor)
        return true
      }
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
  const numbers = 50
  const totals = report?.totals
  const header = !report
    ? error
      ? 'Cost of code'
      : 'Reading the index…'
    : `${costLabel(totals!.spent)} on edits · ${costLabel(totals!.surviving)} still in the code (${keptShare(totals!.surviving, totals!.spent)}) · ${costLabel(totals!.discarded)} thrown away · ${costLabel(totals!.unattributed)} on turns with no edit`
  const note = report ? coverageNote(report) : ''
  const hints = `j/k move · d ${mode === 'dirs' ? 'files' : 'directories'} · m ${mode === 'models' ? 'files' : 'models'} · s sort: ${SORT_LABELS[sort]}${mode === 'files' && openFile ? ' · ⏎ open' : ''} · esc close`

  return (
    <box
      id="line-cost"
      {...popoverRootProps(
        docked,
        { top: Math.max(Math.floor((height - popH) / 2), 0), left: Math.max(Math.floor((width - popW) / 2), 0), width: popW, height: popH },
        MODAL_CONTENT_Z_INDEX,
      )}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={docked ? undefined : ' Cost of code '}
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
            `${(mode === 'models' ? ' model' : mode === 'dirs' ? ' directory' : ' file').padEnd(innerW - numbers)}${'spent'.padStart(9)}${'kept'.padStart(6)}${'thrown'.padStart(9)}${'rewr'.padStart(6)}  ${mode === 'models' ? '' : 'mostly'}`,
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
          <text fg={theme.dim}>This host offers no cost-of-code service.</text>
        ) : !report ? null : rows.length === 0 ? (
          <text fg={theme.dim}>No agent session recorded an edit in this repository.</text>
        ) : (
          rows.slice(start, start + listRows).map((row, offset) => {
            const index = start + offset
            const selected = index === cursor
            const priced = row.spent > 0 || row.unpriced === 0
            const figures = priced
              ? `${costLabel(row.spent).padStart(9)}${keptShare(row.surviving, row.spent).padStart(6)}${costLabel(row.discarded).padStart(9)}${String(row.rewrites || '').padStart(6)}`
              : `${'no usage'.padStart(9)}${''.padStart(21)}`
            return (
              <box
                key={row.key}
                id={`line-cost-row:${index}`}
                backgroundColor={selected ? theme.surface3 : theme.surface}
                onMouseDown={() => {
                  if (selected) open(index)
                  else setCursor(index)
                }}
              >
                <SpanText wrapMode="none" selectable={false}>
                  <span fg={theme.cyan}>{selected ? '▎' : ' '}</span>
                  <span fg={row.path || mode !== 'files' ? theme.text : theme.dim}>
                    {fitText(row.label, innerW - numbers - 1).padEnd(innerW - numbers - 1)}
                  </span>
                  <span fg={priced ? theme.text : theme.dim}>{figures}</span>
                  <span fg={theme.muted}>{`  ${fitText(row.model ?? '', Math.max(numbers - 32, 4))}`}</span>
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
  pluginId: 'line-cost',
  views: { 'line-cost': LineCost },
}
