/** @jsxImportSource @opentui/react */
import { SpanText } from '../../../tui/opentui/shell/sdk'
import { useEffect, useRef, useState } from 'react'
import type { ScrollBoxRenderable } from '@opentui/core'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import {
  fitText,
  selectMouse,
  popoverRootProps,
  PopoverDetachButton,
  type TuiPluginView,
  type TuiPluginViewProps,
} from '../../../tui/opentui/shell/sdk'
import { useHistory, type Mode } from '../useHistory'
import { Timeline } from './Timeline'
import type { Moment } from '../../../lib/plugins/timeMachine'
import { stamp, kind, short, help, questions, zooms } from '../model'

const fields = ['query', 'file', 'provider', 'session', 'type', 'since', 'until'] as const
function Machine({
  useState: useScoped,
  services,
  mode,
  width,
  height,
  theme: t,
  placement,
  close,
  detach,
  zIndex,
  accent,
  registerKeys,
  setCapture,
}: TuiPluginViewProps & { mode: Mode }) {
  const docked = placement !== 'overlay'
  const w = Math.max(1, width - (docked ? 0 : 2)),
    wide = w >= 88
  const roomy = w >= 88 && height >= 26
  const triple = w >= 144 && height >= 24
  const h = useHistory(services, mode, close, useScoped, triple)
  const showFiles = triple && h.tab <= 1
  const [filesFocused, focusFiles] = useState(false)
  const [cluster, setCluster] = useState<Moment[]>([])
  const [cursor, setCursor] = useState(0)
  const [split, setSplit] = useState(true)
  const [detail, setDetail] = useState(false)
  const [menu, setMenu] = useState<'' | 'filters' | 'help' | 'ask' | 'actions'>('')
  const [field, setField] = useState(0)
  const [editing, edit] = useState(false)
  const [offset, setOffset] = useState(0)
  const scroll = useRef<ScrollBoxRenderable>(null)
  const lanes =
    roomy && height >= 38
      ? [...new Set(h.list.filter((m) => m.kind !== 'now').map(kind))]
          .sort((a, b) => (a === 'Git' ? -1 : b === 'Git' ? 1 : a.localeCompare(b)))
          .slice(0, 5)
      : []
  const bodyHeight = Math.max(3, height - (docked ? 0 : 2) - (roomy ? 12 : 9) - lanes.length)
  const lines = Math.max(1, Math.floor((bodyHeight - 1) / (roomy ? 2 : 1)))
  const left = wide ? Math.min(86, Math.floor(w * (triple ? 0.29 : 0.37))) : w
  const fileWidth = Math.min(76, Math.floor(w * 0.255))
  const previewWidth = w - (wide ? left : 0) - (showFiles ? fileWidth : 0)
  const first = Math.max(0, Math.min(h.index - Math.floor(lines / 2), h.list.length - lines))
  const fileIndex = h.changes.indexOf(h.active)
  const fileRows = Math.max(1, bodyHeight - 3)
  const fileStart = Math.max(0, Math.min(fileIndex - Math.floor(fileRows / 2), h.changes.length - fileRows))
  const preview = (h.tab === 1 || showFiles) && !!h.active
  const fileFocus = showFiles && filesFocused && detail
  function choose(m: Moment) {
    h.select(m)
    setCluster([])
    setDetail(!wide)
    focusFiles(false)
  }
  const k = h.keypress
  function cycleFile(delta: number) {
    if (h.changes.length)
      h.setFile(h.changes[(h.changes.indexOf(h.active) + delta + h.changes.length) % h.changes.length].path)
  }
  function action(key: string) {
    if (cluster.length) {
      if (key === 'escape') setCluster([])
      if (key === 'up' || key === 'down')
        setCursor(Math.min(cluster.length - 1, Math.max(0, cursor + (key === 'up' ? -1 : 1))))
      if (key === 'return' && cluster[cursor]) choose(cluster[cursor])
      return
    }
    if (key === 'split' || (key === 'd' && !menu)) {
      setSplit(!split)
      return
    }
    if (key === 'history') {
      setDetail(false)
      focusFiles(false)
      return
    }
    if (key === 'files') {
      setDetail(true)
      focusFiles(true)
      return
    }
    if (fileFocus && (key === 'up' || key === 'down')) {
      cycleFile(key === 'up' ? -1 : 1)
      return
    }
    if (key === 'escape') {
      if (editing) edit(false)
      else if (menu) setMenu('')
      else if (h.pending) {
        if (!h.busy) h.setPending(undefined)
      } else if (!wide && detail) setDetail(false)
      else k(key)
      return
    }
    if (h.pending) {
      if (key === 'y') void h.create()
      else if (key === 'n' && !h.busy) h.setPending(undefined)
      return
    }
    if (key === 'f' || key === '/') {
      setMenu(menu === 'filters' && key === 'f' ? '' : 'filters')
      setField(0)
      edit(key === '/')
      return
    }
    if (key === '?') {
      setMenu(menu === 'help' ? '' : 'help')
      return
    }
    if (key === 'q') {
      setMenu('ask')
      return
    }
    if (key === 'x') {
      setMenu(menu === 'actions' ? '' : 'actions')
      return
    }
    if (menu === 'ask' && questions[Number(key) - 1]) {
      void h.ask(questions[Number(key) - 1])
      return
    }
    if (menu === 'filters') {
      if (key === 'up' || key === 'down') setField((field + (key === 'up' ? 6 : 1)) % 7)
      if (key === 'return') edit(true)
      if (key === 'left' || key === 'right') {
        const name = fields[field]
        const options =
          name === 'provider'
            ? h.turns.map((m) => m.turn?.provider ?? '')
            : name === 'session'
              ? h.turns.map((m) => h.sessionKey(m.turn!))
              : name === 'type'
                ? ['turn', 'commit', 'now']
                : []
        if (options.length) {
          const values = [...new Set(['', ...options])]
          const index = values.indexOf(h.filters[name])
          h.filter({ [name]: values[(index + (key === 'left' ? values.length - 1 : 1)) % values.length] })
        }
      }
      if (key === 'd') h.filter({ failed: !h.filters.failed })
      if (key === 'z') h.reset()
      if (key === 't' && h.data) {
        const ts = h.data.worktrees
        h.switchTree(ts[(ts.indexOf(h.root) + 1) % ts.length])
      }
      return
    }
    setMenu('')
    if (key === 'tab') {
      if (showFiles && !detail) {
        setDetail(true)
        focusFiles(true)
      } else if (fileFocus) focusFiles(false)
      else {
        setDetail(!detail)
        focusFiles(false)
      }
      return
    }
    if (key === 'return') {
      setDetail(true)
      focusFiles(false)
      h.setTab(1)
      return
    }
    if (key === 'pagedown' || key === 'pageup') {
      if (nativeDiff || content.length <= 400) {
        scroll.current?.scrollBy((key === 'pagedown' ? 1 : -1) * Math.max(1, bodyHeight - 5))
        return
      }
      setOffset((x) =>
        Math.max(0, Math.min(Math.floor((content.length - 1) / 400) * 400, x + (key === 'pagedown' ? 400 : -400))),
      )
      scroll.current?.scrollTo(0)
      return
    }
    if (key === 'v') {
      if(h.tab===0)h.setTab(1)
      h.setView(h.view === 'diff' ? 'before' : h.view === 'before' ? 'after' : 'diff')
      return
    }
    if (key === '[' || key === ']') {
      cycleFile(key === '[' ? -1 : 1)
      return
    }
    if (key === 'u' && h.finish) {
      h.swap()
      return
    }
    if (key === 'e' && h.created) {
      h.switchTree(h.created)
      return
    }
    if (key === 'i' && h.created) {
      void h.openIde()
      return
    }
    if (key === 'j' || key === 'k' || (detail && (key === 'up' || key === 'down'))) {
      scroll.current?.scrollBy(key === 'k' || key === 'up' ? -3 : 3)
      return
    }
    if (['1', '2', '3', '4'].includes(key)) {
      focusFiles(false)
      h.setTab(Number(key) - 1)
      setDetail(true)
      return
    }
    if (key === 'c') {
      setDetail(true)
      focusFiles(false)
    }
    k(key)
  }
  useEffect(() => {
    registerKeys((event) => {
      if (event.ctrl || event.meta || event.eventType === 'release') return false
      const key = event.name
      if (editing && key !== 'escape') {
        const name = fields[field],
          val = h.filters[name]
        if (key === 'return') edit(false)
        else if (key === 'backspace') h.filter({ [name]: val.slice(0, -1) })
        else if (event.sequence.length === 1) h.filter({ [name]: val + event.sequence })
      } else action(event.sequence?.length === 1 && event.sequence >= '!' ? event.sequence.toLowerCase() : key)
      return true
    })
    return () => registerKeys(null)
  }, [registerKeys, action])
  useEffect(() => {
    setCapture(true)
    return () => setCapture(false)
  }, [setCapture])
  useEffect(() => {
    setOffset(0)
    scroll.current?.scrollTo(0)
  }, [h.selected?.id, h.tab, h.active?.path, h.view, menu])
  function button(label: string, key: string, on = false) {
    return (
      <box
        key={key}
        height={1}
        flexShrink={0}
        backgroundColor={on ? t.surface3 : undefined}
        onMouseDown={(e) => {
          if (e.button === 0) action(key)
        }}
      >
        <text fg={on ? accent : t.muted} wrapMode="none">
          {' ' + label + ' '}
        </text>
      </box>
    )
  }
  const controls = [
    ['◀', 'left'],
    [h.playing ? 'Pause' : 'Play', 'space'],
    ['▶', 'right'],
    [h.speed + '×', 's'],
    ['−', '-'],
    [zooms[h.zoom], '+'],
    ['A', 'a'],
    ['B', 'b'],
    ['Compare', 'c'],
    ['Swap', 'u'],
    ['Live', 'l'],
    ['Filter', 'f'],
    ['More', 'm'],
    ['Refresh', 'r'],
    ['Session', 'o'],
    ['Branch', 'w'],
    ['Ask', 'q'],
    ['Help', '?'],
    ['Close', 'escape'],
  ]
  const content = preview
    ? h.preview.split('\n')
    : [
        ...h.notes,
        ...h.overviewFiles.map(
          (f) => f.status + ' ' + f.path + (f.binary ? ' · binary' : '  +' + f.added + ' −' + f.removed),
        ),
      ]
  const nativeDiff =
    preview &&
    (h.tab===0||h.view === 'diff') &&
    h.preview.includes('\n@@ ') &&
    content.length < 1200 &&
    !h.preview.includes('preview truncated')
  const useSplit = split && previewWidth >= 92
  const badge = (m: Moment) => (m.kind === 'now' ? t.green : m.kind === 'commit' ? t.cyan : t.violet)
  return (
    <box
      {...popoverRootProps(docked, { width, height, left: 0, top: 0 }, zIndex)}
      {...(!docked ? { border: true, borderColor: t.border2, title: ' ↶ Time Machine ', titleColor: accent } : {})}
      flexDirection="column"
      backgroundColor={t.surface}
      overflow="hidden"
    >
      {!docked && detach && <PopoverDetachButton theme={t} onPress={detach} />}
      <box height={1} flexDirection="row" backgroundColor={t.surface2}>
        {button(h.live ? '● LIVE' : h.playing ? '▶ PLAYING' : 'Ⅱ PAUSED', h.playing ? 'space' : 'l', h.live || h.playing)}
        <box flexGrow={1} minWidth={0}>
          <text fg={t.text} wrapMode="none">
            {wide
              ? ' ' +
                (h.root.split('/').pop() || h.root) +
                ' / ' +
                (h.data?.branch ?? '…') +
                '   ' +
                h.list.length +
                ' moments · ' +
                (h.data?.retained ?? 0) +
                '/60 snapshots'
              : h.data?.branch}
          </text>
        </box>
        {button('Actions', 'x')}
        {wide && button('Refresh', 'r')}
        {button('Filters', 'f')}
        {button('?', '?')}
        {button('×', 'escape')}
      </box>
      <Timeline
        lanes={lanes}
        h={h}
        width={w}
        theme={t}
        accent={accent}
        roomy={roomy}
        openCluster={(items) => {
          setCursor(0)
          setCluster(items)
        }}
      />
      <box height={1} flexDirection="row" backgroundColor={t.surface2}>
        {controls.slice(0, 4).map(([label, key]) => button(label, key, key === 'space' && h.playing))}
        {wide ? (
          <>
            {zooms.map((z, i) => (
              <box key={z} onMouseDown={() => h.setZoom(i)} backgroundColor={h.zoom === i ? t.surface3 : undefined}>
                <text fg={h.zoom === i ? accent : t.muted}>{' ' + z + ' '}</text>
              </box>
            ))}
          </>
        ) : (
          <>
            {button('−', '-')}
            {button(zooms[h.zoom], '+')}
          </>
        )}
        <box flexGrow={1} />
        {w >= 120 && <text fg={t.dim}>{'● Turns   ■ Commits   ◆ Groups   ! Failed   '}</text>}
        {button(h.a && wide ? 'A ' + h.a.sha.slice(0, 6) : 'A', 'a', !!h.a)}
        {button(h.b && wide ? 'B ' + h.b.sha.slice(0, 6) : 'B', 'b', !!h.b)}
        {button(h.compare ? 'Exit' : 'Compare', 'c', h.compare)}
        {wide && h.finish && button('Swap', 'u')}
      </box>
      <text fg={t.amber} wrapMode="none">
        {' ' +
          h.status +
          '    ' +
          (h.start && h.finish ? short(h.start) + ' → ' + short(h.finish) : h.basis || h.notes[2] || '')}
      </text>
      {cluster.length ? (
        <box flexGrow={1} paddingX={1}>
          <text fg={accent}>{cluster.length + ' moments in this interval · ↑ ↓ choose · Enter inspect · Esc back'}</text>
          <select
            {...selectMouse({ activateOnFirstClick: true })}
            height={Math.max(2, bodyHeight - 1)}
            focused={false}
            options={cluster.map((m) => ({
              name: stamp(m.at) + '  ' + kind(m) + '  ' + m.label,
              description: '',
              value: m.id,
            }))}
            selectedIndex={cursor}
            onChange={(i) => setCursor(i)}
            onSelect={(i) => choose(cluster[i])}
            showDescription={false}
            itemSpacing={0}
            textColor={t.text}
            selectedTextColor={accent}
            selectedBackgroundColor={t.surface3}
            backgroundColor={t.surface}
          />
        </box>
      ) : h.pending ? (
        <scrollbox flexGrow={1}>
          <text fg={accent}>
            {'Branch from ' +
              short(h.pending) +
              ' · ' +
              h.pending.label +
              '?\nagent/history-' +
              h.pending.sha.slice(0, 10) +
              ' in ' +
              (h.branchInfo?.destination ?? '…') +
              ' (suffix if needed)\n' +
              (h.pending.turn
                ? 'Pre-turn snapshot, including new files, as unstaged edits on the original base.'
                : 'Clean checkout of this commit.')}
          </text>
          <text fg={t.text}>
            {h.branchInfo
              ? 'Base ' + h.branchInfo.base.slice(0, 10) + ' · ' + h.branchInfo.files.length + ' unstaged changes'
              : h.previewError || 'Checking snapshot…'}
          </text>
          {h.busy ? (
            <text>Creating…</text>
          ) : (
            <box flexDirection="row">
              {h.branchInfo && button('Y Create', 'y')}
              {button('N Cancel', 'n')}
            </box>
          )}
          <text fg={t.muted}>{h.branchInfo?.files.join('\n')}</text>
        </scrollbox>
      ) : menu ? (
        <scrollbox flexGrow={1} ref={scroll}>
          {menu === 'help' ? (
            <text fg={t.text}>
              {help +
                '\nDrag Scrub to step through moments. Wheel over Activity to zoom. Click ◆ to choose a moment. Drag A and B to compare.\nTab History/files/preview · D Split diff · 1–4 Tabs · [ ] Files · V Diff/before/after · J/K Scroll · S Speed · U Swap · Q Ask · M Older · X Actions\n● Turn · ■ Commit · ◆ Cluster · ◉ Now · lower dots are nearby checks. Retention is shared across worktrees.'}
            </text>
          ) : menu === 'actions' ? (
            controls.map(([label, key]) => button(label + '  ' + key, key))
          ) : menu === 'ask' ? (
            questions.map((q, i) => button(i + 1 + ' ' + q, String(i + 1)))
          ) : (
            <box>
              <text fg={t.dim}>Enter edit · ←/→ choices · Dates YYYY-MM-DD</text>
              {fields.map((name, i) => (
                <box
                  key={name}
                  onMouseDown={() => {
                    setField(i)
                    edit(true)
                  }}
                >
                  <text fg={field === i ? accent : t.text}>
                    {name + '  ' + h.filters[name] + (editing && field === i ? '▏' : '')}
                  </text>
                </box>
              ))}
              {button('D Failed checks', 'd', h.filters.failed)}
              {button('T Next worktree', 't')}
              {button('Z Clear', 'z')}
            </box>
          )}
          {button('Back', 'escape')}
        </scrollbox>
      ) : (
        <box flexDirection="row" flexGrow={1} minHeight={0} overflow="hidden">
          {(wide || !detail) && (
            <box
              width={left}
              flexShrink={0}
              border={wide ? ['right'] : false}
              borderColor={!detail ? accent : t.border2}
              overflow="hidden"
              backgroundColor={t.surface}
              onMouseScroll={(e) => h.keypress(e.scroll?.direction === 'up' ? 'up' : 'down')}
            >
              <box height={1} flexDirection="row" backgroundColor={t.surface2}>
                {button('History', 'history', !detail)}
                <text fg={t.dim}>{h.index + 1 + '/' + h.list.length}</text>
                <box flexGrow={1} />
                {h.more && button('M Older', 'm')}
                {!wide && button('Details', 'return')}
              </box>
              {h.list.slice(first, first + lines).map((m) => {
                const on = m === h.selected
                const time = new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
                return (
                  <box
                    key={m.id}
                    height={roomy ? 2 : 1}
                    flexShrink={0}
                    backgroundColor={on ? t.surface3 : undefined}
                    onMouseDown={() => choose(m)}
                  >
                    {roomy && (
                      <SpanText wrapMode="none" fg={t.dim}>
                        <span fg={on ? accent : t.dim}>{on ? ' ▶ ' : '   '}</span>
                        <span fg={badge(m)}>{fitText(kind(m), 8)}</span>
                        {new Date(m.at).toLocaleDateString([], { month: 'short', day: 'numeric' }) + '  ' + time}
                        <span fg={t.amber}>{h.a?.id === m.id ? '  A' : h.b?.id === m.id ? '  B' : ''}</span>
                      </SpanText>
                    )}
                    <text wrapMode="none" fg={on ? accent : t.text}>
                      {fitText((roomy ? '   ' : time + ' ' + kind(m) + ' ') + m.label, left - 2)}
                    </text>
                  </box>
                )
              })}
            </box>
          )}
          {showFiles && (
            <box
              width={fileWidth}
              flexShrink={0}
              border={['right']}
              borderColor={fileFocus ? accent : t.border2}
              backgroundColor={t.surface}
              overflow="hidden"
              onMouseScroll={(e) => cycleFile(e.scroll?.direction === 'up' ? -1 : 1)}
            >
              <box height={1} flexDirection="row" backgroundColor={t.surface2}>
                {button('Changed files', 'files', fileFocus)}
                <text fg={t.dim}>{fileIndex + 1 + '/' + h.changes.length}</text>
                <box flexGrow={1} />
                {button('‹', '[')}
                {button('›', ']')}
              </box>
              <text fg={t.muted} wrapMode="none">
                {' ' + (h.selected ? short(h.selected) : '')}
              </text>
              {h.changes.slice(fileStart, fileStart + fileRows).map((f) => {
                const stats = f.binary ? 'binary' : '+' + f.added + ' −' + f.removed
                const len = fileWidth - stats.length - 6
                const path = f.path.length > len ? '…' + f.path.slice(1 - len) : f.path
                return (
                  <box
                    key={f.path}
                    height={1}
                    backgroundColor={h.active === f ? t.surface3 : undefined}
                    onMouseDown={() => {
                      h.setFile(f.path)
                      action('files')
                    }}
                  >
                    <SpanText wrapMode="none">
                      <span fg={f.status === 'A' ? t.green : f.status === 'D' ? t.red : t.amber}>
                        {' ' + f.status + ' '}
                      </span>
                      <span fg={h.active === f ? accent : t.text}>{fitText(path, len)}</span>
                      <span fg={t.muted}>{' ' + stats}</span>
                    </SpanText>
                  </box>
                )
              })}
              {!h.changes.length && <text fg={t.dim}>{' ' + h.status}</text>}
            </box>
          )}
          {(wide || detail) && (
            <box flexGrow={1} minWidth={0} overflow="hidden" backgroundColor={t.bg}>
              <box height={1} flexDirection="row" backgroundColor={t.surface2}>
                {!wide && button('←', 'tab')}
                {h.tabs.map((x, i) => button(i + 1 + (previewWidth < 52 ? x[0] : ' ' + x), String(i + 1), h.tab === i))}
                <box flexGrow={1} />
                {nativeDiff && previewWidth >= 92 && button(useSplit ? 'D Split' : 'D Unified', 'split', useSplit)}
              </box>
              {preview && h.tab === 0 && (
                <box paddingX={1} backgroundColor={t.surface} height={2} overflow="hidden">
                  <text fg={accent} wrapMode="none">
                    {fitText(h.selected?.label ?? '', previewWidth - 2)}
                  </text>
                  <text fg={t.muted} wrapMode="none">
                    {fitText(h.notes[0] ?? '', previewWidth - 2)}
                  </text>
                </box>
              )}
              {preview && (
                <box height={1} flexDirection="row" backgroundColor={t.surface}>
                  {!showFiles && button('‹', '[')}
                  {!showFiles && button('›', ']')}
                  {button(h.tab===0?'diff':h.view, 'v', detail && !fileFocus)}
                  <text fg={accent} wrapMode="none">
                    {h.active.path}
                  </text>
                </box>
              )}
              <scrollbox
                ref={scroll}
                flexGrow={1}
                minHeight={0}
                onMouseDown={() => {
                  setDetail(true)
                  focusFiles(false)
                }}
              >
                {nativeDiff ? (
                  <diff
                    key={h.active.path + useSplit}
                    diff={h.preview}
                    view={useSplit ? 'split' : 'unified'}
                    showLineNumbers
                    wrapMode="word"
                    fg={t.text}
                    lineNumberFg={t.muted}
                    lineNumberBg={t.surface2}
                    addedBg={t.diffAddBg}
                    removedBg={t.diffRemoveBg}
                    contextBg={t.bg}
                    addedSignColor={t.green}
                    removedSignColor={t.red}
                  />
                ) : (
                  content.slice(offset, offset + 400).map((line, i) => (
                    <text
                      key={i}
                      onMouseDown={() => {
                        if (preview) return
                        const f = h.overviewFiles[offset + i - h.notes.length]
                        if (f) {
                          h.setFile(f.path)
                          h.setTab(1)
                        }
                      }}
                      fg={
                        preview && (h.tab===0||h.view === 'diff') && line.startsWith('+')
                          ? t.green
                          : preview && (h.tab===0||h.view === 'diff') && line.startsWith('-')
                            ? t.red
                            : i === 0
                              ? accent
                              : t.text
                      }
                    >
                      {' ' + (line || ' ')}
                    </text>
                  ))
                )}
                {!nativeDiff && offset > 0 && button('Previous page', 'pageup')}
                {!nativeDiff && content.length > offset + 400 && button('Next page', 'pagedown')}
              </scrollbox>
            </box>
          )}
        </box>
      )}
      <box height={1} flexDirection="row">
        {h.created && button('E Explore', 'e')}
        {h.created && h.canIde && button('I IDE', 'i')}
        <text wrapMode="none" fg={t.amber}>
          {h.notice || (roomy ? ' Drag A/B to pin  ·  Wheel zoom  ·  ◆ Choose event  ·  [ ] Files  ·  V File view' : '')}
        </text>
      </box>
      <box height={1} flexDirection="row">
        {button('Tab Pane', 'tab')}
        {button('Q Ask', 'q')}
        {button('W Branch', 'w')}
        {button('O Session', 'o')}
        {button('/ Search', '/')}
        {button('Esc Back', 'escape')}
      </box>
    </box>
  )
}
function view(mode: Mode) {
  return function View(props: TuiPluginViewProps) {
    return <Machine key={props.services.repository?.cwd} {...props} mode={mode} />
  }
}
export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'time-machine',
  views: { 'time-machine': view('all'), 'time-machine-session': view('session'), 'time-machine-compare': view('compare') },
}
