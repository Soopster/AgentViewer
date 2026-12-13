'use client'
import { useEffect, useRef, useState } from 'react'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '../../../components/shell/pluginTypes'
import { useHistory, type Mode } from '../useHistory'
import { stamp, short, kind, help, questions, zooms } from '../model'
import css from './time.module.css'

import { Track, ChangeMap, tone } from './Visuals'

function Machine({ useState: useScoped, services, placement, close, mode }: WebPluginViewProps & { mode: Mode }) {
  const h = useHistory(services, mode, close, useScoped, true)
  const [filters, setFilters] = useState(false),
    [guide, setGuide] = useState(false),
    [history, setHistory] = useState(false)
  const [top, setTop] = useState(0),
    [rows, setRows] = useState(20)
  const rail = useRef<HTMLDivElement>(null),
    root = useRef<HTMLDivElement>(null),
    search = useRef<HTMLInputElement>(null)
  const f = h.filters,
    k = h.keypress
  useEffect(() => {
    if (placement === 'overlay') root.current?.focus()
    const ro = new ResizeObserver(([e]) => setRows(Math.ceil(e.contentRect.height / 60) + 3))
    ro.observe(rail.current!)
    return () => ro.disconnect()
  }, [placement])
  useEffect(() => {
    const r = rail.current!
    if (!r.clientHeight || h.index < 0) return
    const y = h.index * 60
    if (y < r.scrollTop || y + 60 > r.scrollTop + r.clientHeight) r.scrollTop = Math.max(0, y - r.clientHeight / 2)
  }, [h.index, h.list.length, history, rows])
  const first = Math.max(0, Math.min(top - 1, h.list.length - rows))
  const action = (label: string, key: string, pressed?: boolean) => (
    <button aria-pressed={pressed} onClick={() => k(key)}>
      {label}
    </button>
  )
  const choices = (name: 'provider' | 'type' | 'session', values: string[]) => (
    <select aria-label={name} value={f[name]} onChange={(e) => h.filter({ [name]: e.target.value })}>
      <option value="">All {name}s</option>
      {[...new Set([...values, f[name]])].filter(Boolean).map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  )
  const selectTab = (i: number) => {
    h.setTab(i)
    setHistory(false)
  }
  return (
    <section
      data-plugin-view="time-machine"
      aria-label="Time Machine"
      role={placement === 'overlay' ? 'dialog' : 'region'}
      ref={root}
      tabIndex={-1}
      className={css.machine + ' ' + (placement === 'overlay' ? css.overlay : '')}
      onKeyDown={(e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return
        const field = (e.target as HTMLElement).matches('input,select')
        if (field && e.key !== 'Escape') return
        if (e.key === ' ' && (e.target as HTMLElement).matches('button')) return
        const key = e.key.toLowerCase().replace('arrow', '').replace(' ', 'space')
        if (h.pending) {
          if (key === 'escape' && !h.busy) h.setPending(undefined)
          else return
        } else if (key === 'escape' && (filters || guide)) {
          setFilters(false)
          setGuide(false)
          root.current?.focus()
        } else if (key === '/') {
          setFilters(true)
          requestAnimationFrame(() => search.current?.focus())
        } else if (key === 'f') setFilters(!filters)
        else if (key === '?') setGuide(!guide)
        else if (!k(key)) return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <div className={css.bar}>
        <strong>↶ Time Machine</strong>
        <select title={h.root} aria-label="Worktree" value={h.root} onChange={(e) => h.switchTree(e.target.value)}>
          {(h.data?.worktrees ?? [h.root]).map((t) => (
            <option key={t} title={t} value={t}>
              {t.split(/[\\/]/).pop() || t}
            </option>
          ))}
        </select>
        <small>{h.data?.branch}</small>
        <span style={{ flex: 1 }} />
        {action(h.live ? '● Live' : 'Live', 'l', h.live)}
        {action('Refresh', 'r')}
        <button onClick={() => setFilters(!filters)} aria-pressed={filters}>
          Filters
        </button>
        <button onClick={() => setGuide(!guide)}>?</button>
        <button aria-label="Close" onClick={close}>
          ×
        </button>
      </div>
      {guide && (
        <div className={css.scroll} style={{ flex: 'none', maxHeight: '25%' }}>
          {help}
          <br />Bar height counts moments. Click a dot to inspect, click a group to choose, or drag across the timeline to pin A and B. Click a tile in the change map to preview a file. Only the
          latest 60 checkpoints are retained across worktrees. Older Git history follows first parents.
        </div>
      )}
      {filters && (
        <div className={css.bar + ' ' + css.filters}>
          <input
            ref={search}
            placeholder="Prompt, commit, branch…"
            value={f.query}
            onChange={(e) => h.filter({ query: e.target.value })}
          />
          <input placeholder="File or directory" value={f.file} onChange={(e) => h.filter({ file: e.target.value })} />
          {choices('type', ['turn', 'commit', 'now'])}
          {choices(
            'provider',
            h.turns.map((m) => kind(m)),
          )}
          {choices(
            'session',
            h.turns.map((m) => h.sessionKey(m.turn!)),
          )}
          {(['since', 'until'] as const).map((d) => (
            <label key={d}>
              {d} <input type="date" value={f[d]} onChange={(e) => h.filter({ [d]: e.target.value })} />
            </label>
          ))}
          <button aria-pressed={f.failed} onClick={() => h.filter({ failed: !f.failed })}>
            Failed checks
          </button>
          <button onClick={h.reset}>Clear</button>
        </div>
      )}
      {h.selected && <Track h={h} />}
      <div className={css.bar}>
        <button className={css.toggle} onClick={() => setHistory(!history)}>
          {history ? 'Details' : 'History'}
        </button>
        {action('◀', 'left')}
        {action(h.playing ? 'Pause' : '▶ Play', 'space')}
        {action('▶', 'right')}
        {action(h.speed + '×', 's')}
        <select className={css.toggle} aria-label="Zoom" value={h.zoom} onChange={(e) => h.setZoom(Number(e.target.value))}>
          {zooms.map((z, i) => (
            <option key={z} value={i}>
              {z}
            </option>
          ))}
        </select>
        {zooms.map((z, i) => (
          <button className={css.zoom} key={z} aria-pressed={h.zoom === i} onClick={() => h.setZoom(i)}>
            {z}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <small className={css.hint}>Drag across the chart to pin a range</small>
        <div className={css.pins}>
          {action('A ' + (h.a?.sha.slice(0, 7) ?? 'Start'), 'a')}
          {action('B ' + (h.b?.sha.slice(0, 7) ?? 'End'), 'b')}
          {action(h.compare ? 'Exit comparison' : 'Compare', 'c', h.compare)}
          {h.finish && <button onClick={h.swap}>Swap</button>}
        </div>
      </div>
      <div className={css.split} data-history={history}>
        <div ref={rail} className={css.rail} onScroll={(e) => setTop(Math.floor(e.currentTarget.scrollTop / 60))}>
          <div style={{ height: first * 60 }} />
          {h.list.slice(first, first + rows).map((m) => (
            <button
              key={m.id}
              title={m.label}
              aria-pressed={m === h.selected}
              onClick={() => {
                h.select(m)
                setHistory(false)
              }}
            >
              <small>
                <span style={{color:tone(kind(m))}}>● {kind(m)}</span> · {stamp(m.at)}
              </small>
              {m.label}
            </button>
          ))}
          <div style={{ height: Math.max(0, h.list.length - first - rows) * 60 }} />
          {h.more && action(h.paging ? 'Loading…' : 'Load 100 older commits', 'm')}
          <div className={css.scroll}>
            {h.list.length} moments · {h.data?.retained ?? 0}/60 checkpoints across worktrees
          </div>
        </div>
        <div className={css.detail}>
          <div className={css.bar}>
            {h.tabs.map((t, i) => (
              <button key={t} aria-pressed={h.tab === i} onClick={() => selectTab(i)}>
                {t}
              </button>
            ))}
          </div>
          <div className={css.bar}>
            <b>{h.status}</b>
            {h.basis && <small>{h.basis}</small>}
            {h.start && h.finish && (
              <small>
                {short(h.start)} → {short(h.finish)}
              </small>
            )}
          </div>
          {h.tab === 0 && h.active && h.selected ? <ChangeMap h={h}/> : h.tab === 1 && h.active ? (
            <div className={css.split}>
              {h.changes.length > 1 && (
                <nav className={css.files} aria-label="Changed files">
                  {h.changes.map((c) => (
                    <button
                      key={c.path}
                      title={c.path}
                      aria-pressed={c.path === h.active.path}
                      onClick={() => h.setFile(c.path)}
                    >
                      <span>{c.status}</span>
                      <span>{c.path}</span>
                      <small>{c.binary ? 'binary' : '+' + c.added + ' −' + c.removed}</small>
                    </button>
                  ))}
                </nav>
              )}
              <div className={css.detail}>
                <div className={css.bar}>
                  <select aria-label="Changed file" value={h.active.path} onChange={(e) => h.setFile(e.target.value)}>
                    {h.changes.map((c) => (
                      <option key={c.path} value={c.path}>
                        {c.status} {c.path}
                      </option>
                    ))}
                  </select>
                  {(['diff', 'before', 'after'] as const).map((v) => (
                    <button key={v} aria-pressed={v === h.view} onClick={() => h.setView(v)}>
                      {v}
                    </button>
                  ))}
                </div>
                <pre className={css.diff} key={h.active.path + h.view + h.selected?.id}>
                  {h.preview.split('\n').map((line, i) => (
                    <span
                      key={i}
                      style={{
                        color:
                          h.view !== 'diff'
                            ? undefined
                            : line.startsWith('+')
                              ? 'var(--green)'
                              : line.startsWith('-')
                                ? 'var(--red)'
                                : line.startsWith('@@')
                                  ? 'var(--ink)'
                                  : undefined,
                      }}
                    >
                      {line || ' '}
                    </span>
                  ))}
                </pre>
              </div>
            </div>
          ) : (
            <div className={css.scroll} key={h.selected?.id + h.tab.toString()}>
              {h.notes.map((line, i) =>
                i === 0 ? <small key={i}>{line}</small> : i === 1 ? <h3 key={i}>{line}</h3> : <p key={i}>{line}</p>,
              )}
            </div>
          )}
        </div>
      </div>
      {h.notice && (
        <div role="status" className={css.bar}>
          {h.notice}
          {h.created && (
            <>
              <button onClick={() => h.switchTree(h.created!)}>Explore worktree</button>
              {h.canIde && <button onClick={() => void h.openIde()}>Open in IDE</button>}
            </>
          )}
          <button onClick={() => h.setNotice('')}>Dismiss</button>
        </div>
      )}
      <div className={css.bar}>
        {action('Open session', 'o')}
        {action('Branch from here', 'w')}
        <select aria-label="Ask about history" disabled={!h.canAsk} value="" onChange={(e) => void h.ask(e.target.value)}>
          <option disabled value="">
            Ask about history…
          </option>
          {questions.map((q) => (
            <option key={q}>{q}</option>
          ))}
        </select>
        <small className={css.hint}>{h.canAsk ? 'Creates an editable draft' : 'Open a composer to ask'} </small>
      </div>
      {h.pending && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Create historical worktree"
          className={css.scroll}
          style={{ position: 'absolute', inset: 0, background: 'var(--surface)', padding: '8%' }}
        >
          <h3>Branch from {short(h.pending)}?</h3>
          <p>{h.pending.label}</p>
          <p>
            agent/history-{h.pending.sha.slice(0, 10)} in {h.branchInfo?.destination} (suffix if needed).
          </p>
          <p>
            {h.pending.turn
              ? 'Recreate the state before this prompt, including eligible untracked files, as unstaged changes on its original base.'
              : 'Start clean at this commit.'}{' '}
            Your current checkout stays in place.
          </p>
          <pre style={{ whiteSpace: 'pre-wrap' }}>
            {h.branchInfo
              ? 'Base ' +
                h.branchInfo.base.slice(0, 10) +
                ' · ' +
                h.branchInfo.files.length +
                ' unstaged changes\n' +
                h.branchInfo.files.join('\n')
              : h.previewError || 'Checking snapshot…'}
          </pre>
          <button autoFocus disabled={h.busy} onClick={() => h.setPending(undefined)}>
            Cancel
          </button>{' '}
          <button disabled={h.busy || !h.branchInfo} onClick={() => void h.create()}>
            {h.busy ? 'Creating…' : 'Create worktree'}
          </button>
        </div>
      )}
    </section>
  )
}
function view(mode: Mode) {
  return function View(props: WebPluginViewProps) {
    return <Machine key={props.services.repository?.cwd} {...props} mode={mode} />
  }
}
export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'time-machine',
  views: { 'time-machine': view('all'), 'time-machine-session': view('session'), 'time-machine-compare': view('compare') },
}
