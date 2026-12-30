'use client'
import { useEffect, useMemo, useState } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button } from '@/components/ui/button'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import {
  beadTree,
  boardColumns,
  closers,
  parseQuickAdd,
  rollup,
  timeline,
  BOARD_COLUMNS,
  BEAD_TYPES,
  DEP_TYPES,
  PRIORITY_LABELS,
  STATE_GLYPH,
  STATE_LABEL,
  type Bead,
  type BeadIndex,
  type BoardColumn,
  type DepType,
} from '@/lib/beads/model'
import { useBeadsView } from '../useBeadsView'
import { subscribeBeadSeed, takeBeadSeed, type BeadSeed } from '../seed'
import { visibleIssues, TABS, type Tab } from '../viewModel'
import { GraphView } from './GraphView'
import { PRIORITY_COLOR, STATE_COLOR } from './colors'

const field = 'rounded border bg-background px-2 py-1 text-sm'
const COLUMN_TITLE: Record<BoardColumn, string> = { ready: 'Ready', blocked: 'Blocked', active: 'In progress', closed: 'Done' }
type View = ReturnType<typeof useBeadsView>

function Progress({ id, index }: { id: string; index: BeadIndex }) {
  const total = rollup(id, index),
    part = (count: number) => `${total.total ? (count / total.total) * 100 : 0}%`
  return (
    <span className="flex items-center gap-2">
      <span className="flex h-1.5 w-32 overflow-hidden rounded bg-muted" role="progressbar" aria-valuenow={total.closed} aria-valuemax={total.total}>
        <span style={{ width: part(total.closed), background: STATE_COLOR.closed }} />
        <span style={{ width: part(total.active), background: STATE_COLOR.active }} />
        <span style={{ width: part(total.ready), background: STATE_COLOR.ready }} />
      </span>
      <span className="text-xs tabular-nums text-muted-foreground">
        {total.closed}/{total.total}
      </span>
    </span>
  )
}

function Card({ bead, index, selected, select }: { bead: Bead; index: BeadIndex; selected: boolean; select: (id: string) => void }) {
  const state = index.state.get(bead.id)!,
    held = index.blockers.get(bead.id)!
  return (
    <button
      type="button"
      draggable
      aria-pressed={selected}
      onClick={() => select(bead.id)}
      onDragStart={(event) => event.dataTransfer.setData('text/x-bead', bead.id)}
      className={`block w-full rounded-md border bg-card p-2 text-left shadow-sm transition-colors hover:bg-muted/50 ${selected ? 'ring-2 ring-ring' : ''}`}
      style={{ borderLeft: `3px solid ${STATE_COLOR[state]}` }}
    >
      <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="font-mono">{bead.id}</span>
        <span style={{ color: PRIORITY_COLOR[bead.priority] }}>P{bead.priority}</span>
        {bead.type !== 'task' ? <span>{bead.type}</span> : null}
        {bead.assignee ? <span className="ml-auto truncate">@{bead.assignee}</span> : null}
      </span>
      <span className="block text-sm">{bead.title}</span>
      {state === 'blocked' && held.length ? (
        <span className="block text-[11px]" style={{ color: STATE_COLOR.blocked }}>
          waits on {held.slice(0, 3).join(', ')}
        </span>
      ) : null}
      {bead.labels.length ? (
        <span className="mt-1 flex flex-wrap gap-1">
          {bead.labels.map((label) => (
            <span key={label} className="rounded bg-muted px-1.5 text-[10px]">
              {label}
            </span>
          ))}
        </span>
      ) : null}
    </button>
  )
}

function Detail({ bead, view, services }: { bead: Bead; view: View; services: WebPluginViewProps['services'] }) {
  const { index, issues, busy } = view
  const [note, setNote] = useState(''),
    [on, setOn] = useState(''),
    [kind, setKind] = useState<DepType>('blocks'),
    [armed, setArmed] = useState<string | null>(null)
  useEffect(() => {
    setNote('')
    setOn('')
    setArmed(null)
  }, [bead.id])
  const session = services.session?.session,
    ref = session?.provider ? { sessionId: session.sessionId, provider: session.provider } : null
  const provider = session?.provider ?? 'claude'
  const state = index.state.get(bead.id)!,
    children = index.children.get(bead.id)
  const twice = (key: string, label: string, run: () => void, enabled = true) => (
    <Button
      size="sm"
      variant={armed === key ? 'destructive' : 'outline'}
      disabled={busy || !enabled}
      onClick={() => {
        if (armed === key) {
          setArmed(null)
          run()
        } else setArmed(key)
      }}
    >
      {armed === key ? `Confirm: ${label}` : label}
    </Button>
  )
  return (
    <aside aria-label="Issue details" className="flex w-full shrink-0 flex-col gap-3 overflow-auto rounded-md border bg-card p-3 text-sm lg:w-96">
      <div className="flex items-center gap-2 text-xs">
        <span className="font-mono text-muted-foreground">{bead.id}</span>
        <span style={{ color: STATE_COLOR[state] }}>
          {STATE_GLYPH[state]} {STATE_LABEL[state]}
        </span>
      </div>
      <input
        aria-label="Title"
        key={`t${bead.id}${bead.title}`}
        className={`${field} font-medium`}
        defaultValue={bead.title}
        onBlur={(event) => {
          if (event.target.value.trim() && event.target.value !== bead.title)
            void view.apply({ type: 'update', id: bead.id, patch: { title: event.target.value } })
        }}
      />
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Priority"
          className={field}
          value={bead.priority}
          onChange={(event) => void view.apply({ type: 'update', id: bead.id, patch: { priority: Number(event.target.value) } })}
        >
          {PRIORITY_LABELS.map((label, at) => (
            <option key={label} value={at}>
              P{at} {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Type"
          className={field}
          value={bead.type}
          disabled={bead.type === 'gate'}
          onChange={(event) => void view.apply({ type: 'update', id: bead.id, patch: { type: event.target.value as Bead['type'] } })}
        >
          {BEAD_TYPES.filter((type) => type !== 'gate' || bead.type === 'gate').map((type) => (
            <option key={type}>{type}</option>
          ))}
        </select>
      </div>
      <textarea
        aria-label="Description"
        key={`d${bead.id}${bead.description}`}
        className={`${field} min-h-24`}
        placeholder="Description and acceptance criteria"
        defaultValue={bead.description}
        onBlur={(event) => {
          if (event.target.value.trim() !== bead.description) void view.apply({ type: 'update', id: bead.id, patch: { description: event.target.value } })
        }}
      />
      {bead.gate ? (
        <p className="text-xs" style={{ color: STATE_COLOR.waiting }}>
          Gate: {bead.gate.kind}
          {bead.gate.ref ? ` ${bead.gate.ref}` : ''}
          {bead.gate.until ? ` until ${new Date(bead.gate.until).toLocaleString()}` : ''}
          {bead.gate.kind === 'human' ? ' — closing it lets the work continue' : ''}
        </p>
      ) : null}
      {children ? <Progress id={bead.id} index={index} /> : null}
      <div className="flex flex-wrap gap-2">
        {state === 'closed' ? (
          <Button size="sm" disabled={busy} onClick={() => void view.apply({ type: 'reopen', id: bead.id })}>
            Reopen
          </Button>
        ) : (
          <>
            {bead.type !== 'gate' ? (
              state === 'active' ? (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void view.apply({ type: 'release', id: bead.id })}>
                  Release
                </Button>
              ) : (
                <Button size="sm" disabled={busy || state !== 'ready'} onClick={() => void view.apply({ type: 'claim', id: bead.id })}>
                  Claim
                </Button>
              )
            ) : null}
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                void view.apply({ type: 'close', id: bead.id, reason: note })
                setNote('')
              }}
            >
              {bead.type === 'gate' ? 'Approve gate' : 'Close'}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void view.apply({ type: 'defer', id: bead.id })}>
              Defer
            </Button>
          </>
        )}
        {twice('remove', 'Remove', () => void view.apply({ type: 'remove', id: bead.id }))}
      </div>
      {children ? (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !note.trim()}
            title="Replace the closed steps with the summary in the note box"
            onClick={() => {
              void view.apply({ type: 'squash', id: bead.id, summary: note })
              setNote('')
            }}
          >
            Squash with note
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !note.trim()}
            title="Save these steps as a formula, named by the note box"
            onClick={() => {
              void view.distill(bead.id, note)
              setNote('')
            }}
          >
            Save as formula
          </Button>
          {twice('burn', 'Burn', () => void view.apply({ type: 'burn', id: bead.id }), !!(bead.formula || bead.ephemeral))}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2 border-t pt-2">
        {twice('dispatch', `Dispatch to ${provider}`, () => void view.dispatch(bead.id, provider), state === 'ready' && !children)}
        {children ? twice('team', 'Hand to a team', () => void view.coordinate(bead.id, provider), state !== 'closed') : null}
        <Button
          size="sm"
          variant="ghost"
          disabled={busy || !ref}
          onClick={() => {
            if (ref) void view.apply({ type: 'link', id: bead.id, session: { ...ref, at: Date.now() } })
          }}
        >
          Link this session
        </Button>
      </div>
      {bead.sessions.length ? (
        <div className="text-xs">
          <p className="text-muted-foreground">Sessions</p>
          {bead.sessions.map((item) => (
            <button
              key={item.sessionId}
              type="button"
              className="block max-w-full truncate underline disabled:no-underline"
              disabled={!services['session-navigation']}
              onClick={() => services['session-navigation']?.open(item as never)}
            >
              {item.provider} · {item.sessionId}
            </button>
          ))}
        </div>
      ) : null}
      <div className="text-xs">
        <p className="text-muted-foreground">Depends on</p>
        {bead.deps.map((dep) => (
          <p key={dep.on} className="flex gap-2">
            <span className="truncate">
              {dep.type} {dep.on} {index.byId.get(dep.on)?.title}
            </span>
            <button
              type="button"
              aria-label={`Remove dependency on ${dep.on}`}
              className="ml-auto"
              onClick={() => void view.apply({ type: 'dep-remove', id: bead.id, on: dep.on })}
            >
              ×
            </button>
          </p>
        ))}
        <form
          className="mt-1 flex gap-1"
          onSubmit={(event) => {
            event.preventDefault()
            if (on) void view.apply({ type: 'dep-add', id: bead.id, on, dep: kind })
            setOn('')
          }}
        >
          <select aria-label="Dependency type" className={field} value={kind} onChange={(event) => setKind(event.target.value as DepType)}>
            {DEP_TYPES.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
          <select aria-label="Depends on issue" className={`${field} min-w-0 flex-1`} value={on} onChange={(event) => setOn(event.target.value)}>
            <option value="">Add…</option>
            {issues
              .filter((other) => other.id !== bead.id)
              .map((other) => (
                <option key={other.id} value={other.id}>
                  {other.id} {other.title.slice(0, 60)}
                </option>
              ))}
          </select>
          <Button size="sm" type="submit" variant="outline" disabled={!on || busy}>
            Add
          </Button>
        </form>
      </div>
      {bead.closeReason ? (
        <p className="text-xs">
          Closed by {bead.closedBy}: {bead.closeReason}
        </p>
      ) : null}
      <div className="text-xs">
        <p className="text-muted-foreground">Comments</p>
        {bead.comments.map((comment, at) => (
          <p key={at} className="whitespace-pre-wrap">
            <b>{comment.by}</b> {comment.text}
          </p>
        ))}
        <textarea
          aria-label="Note"
          className={`${field} mt-1 w-full`}
          placeholder="A comment, close reason, squash summary or formula name"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !note.trim()}
          onClick={() => {
            void view.apply({ type: 'comment', id: bead.id, text: note })
            setNote('')
          }}
        >
          Comment
        </Button>
      </div>
    </aside>
  )
}

function Beads({ services, placement, close, useState: scoped }: WebPluginViewProps) {
  const view = useBeadsView(services.beads!, services.repository!.cwd)
  const { issues, index, snapshot, busy } = view
  const [tab, setTab] = scoped<Tab>('tab', 'Board'),
    [selectedId, setSelected] = scoped<string | null>('selected', null)
  const [query, setQuery] = scoped('query', ''),
    [mine, setMine] = scoped('mine', false),
    [root, setRoot] = scoped('root', '')
  const [folded, setFolded] = scoped<string[]>('folded', [])
  const [title, setTitle] = useState(''),
    [formula, setFormula] = useState(''),
    [subject, setSubject] = useState('')
  const session = services.session?.session
  const [seed, setSeed] = useState<BeadSeed | null>(null),
    [compacting, setCompacting] = useState(false)
  useEffect(() => {
    const accept = (value: BeadSeed) => {
      setSeed(value)
      setTitle(value.title)
    }
    const waiting = takeBeadSeed()
    if (waiting) accept(waiting)
    return subscribeBeadSeed(accept)
  }, [])
  const shown = useMemo(
    () => new Set(visibleIssues(issues, query, session?.sessionId ?? null, mine).map((bead) => bead.id)),
    [issues, query, mine, session?.sessionId],
  )
  const columns = useMemo(() => boardColumns(issues, index), [issues, index])
  const days = useMemo(() => timeline(issues, 30).map((day) => ({ ...day, label: day.day.slice(5) })), [issues])
  const selected = selectedId ? index.byId.get(selectedId) : undefined
  const epics = issues.filter((bead) => index.children.get(bead.id)?.length)
  useEffect(() => {
    if (placement !== 'overlay') return
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (selectedId) setSelected(null)
      else close()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [placement, close, selectedId, setSelected])

  // Dropping a card on a lane says what it should become; Blocked is computed, never assigned.
  const drop = (column: BoardColumn, id: string) => {
    const bead = index.byId.get(id),
      state = index.state.get(id)
    if (!bead) return
    if (column === 'closed') void view.apply({ type: 'close', id })
    else if (column === 'active') void view.apply({ type: 'claim', id })
    else if (column === 'ready') void view.apply({ type: state === 'closed' || state === 'deferred' ? 'reopen' : 'release', id })
    else view.setNotice({ text: 'An issue is blocked by its dependencies: add one from its details.', failed: false })
  }

  const body = (
    <section data-plugin-view="beads" aria-label="Beads" className="flex h-full min-h-0 flex-col gap-3 overflow-hidden bg-background p-4 text-foreground">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">◈ Beads</h2>
        <span className="mr-auto text-xs text-muted-foreground">
          {services.repository!.cwd.split('/').pop()} · {columns.ready.length} ready · {columns.active.length} in progress · {columns.blocked.length} blocked
        </span>
        <div role="tablist" aria-label="Beads views" className="flex rounded-md border p-0.5">
          {TABS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              className={`rounded px-3 py-1 text-xs ${tab === name ? 'bg-muted font-medium' : 'text-muted-foreground'}`}
              onClick={() => setTab(name)}
            >
              {name}
            </button>
          ))}
        </div>
        <input aria-label="Search issues" className={field} placeholder="Search" value={query} onChange={(event) => setQuery(event.target.value)} />
        {session ? (
          <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={mine} onChange={(event) => setMine(event.target.checked)} />
            This session
          </label>
        ) : null}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void view.checkGates()}>
          Check gates
        </Button>
        <Button
          size="sm"
          variant={compacting ? 'destructive' : 'ghost'}
          disabled={busy}
          onBlur={() => setCompacting(false)}
          onClick={() => {
            if (compacting) void view.apply({ type: 'compact', olderThanDays: 30 })
            setCompacting(!compacting)
          }}
        >
          {compacting ? 'Confirm: drop old detail' : 'Compact'}
        </Button>
        {placement === 'overlay' ? (
          <Button size="sm" variant="ghost" onClick={close}>
            Close
          </Button>
        ) : null}
      </header>
      <div className="flex flex-wrap gap-2">
        <form
          className="flex min-w-64 flex-1 gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (!title.trim()) return
            void view
              .apply({
                type: 'create',
                issue: { ...parseQuickAdd(title), ...(seed?.description ? { description: seed.description } : {}) },
                ...(seed?.session ? { session: { ...seed.session, at: Date.now() } } : {}),
              })
              .then((value) => {
                if (value) {
                  setTitle('')
                  setSeed(null)
                  setSelected(value.result.id ?? null)
                }
              })
          }}
        >
          <input
            aria-label="New issue"
            className={`${field} flex-1`}
            placeholder="New issue…  !1 priority · #label · type:bug · @parent-id"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          {seed?.description ? (
            <button type="button" className="rounded bg-muted px-2 text-xs" title={seed.description.slice(0, 600)} onClick={() => setSeed(null)}>
              + description from reply ×
            </button>
          ) : null}
          <Button size="sm" type="submit" disabled={busy || !title.trim()}>
            Create
          </Button>
        </form>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (formula)
              void view.apply({ type: 'pour', formula, vars: subject ? { name: subject, version: subject } : {} }).then((value) => {
                if (value) {
                  setSubject('')
                  setSelected(value.result.id ?? null)
                }
              })
          }}
        >
          <select aria-label="Formula" className={field} value={formula} onChange={(event) => setFormula(event.target.value)}>
            <option value="">Formula…</option>
            {snapshot?.formulas.map((item) => (
              <option key={item.formula} value={item.formula}>
                {item.formula}
              </option>
            ))}
          </select>
          <input
            aria-label="Formula subject"
            className={`${field} w-40`}
            placeholder="name or version"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
          />
          <Button size="sm" type="submit" variant="outline" disabled={busy || !formula}>
            Pour
          </Button>
        </form>
      </div>
      <p role="status" className="min-h-4 text-xs" style={view.notice?.failed ? { color: STATE_COLOR.blocked } : undefined}>
        {busy ? 'Working…' : (view.notice?.text ?? snapshot?.problems[0] ?? '')}
      </p>
      <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {snapshot && !issues.length ? (
            <div className="grid flex-1 place-items-center text-center">
              <div>
                <p className="font-medium">No issues in this repository yet</p>
                <p className="text-sm text-muted-foreground">Create one above, or pour a formula (feature, bugfix, release) to get a dependency graph.</p>
              </div>
            </div>
          ) : tab === 'Board' ? (
            <div className="grid min-h-0 flex-1 auto-cols-[minmax(220px,1fr)] grid-flow-col gap-3 overflow-x-auto">
              {BOARD_COLUMNS.map((column) => (
                <section
                  key={column}
                  aria-label={COLUMN_TITLE[column]}
                  className="flex min-h-0 flex-col rounded-md bg-muted/30 p-2"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault()
                    drop(column, event.dataTransfer.getData('text/x-bead'))
                  }}
                >
                  <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
                    <span style={{ color: STATE_COLOR[column] }}>{STATE_GLYPH[column]}</span>
                    {COLUMN_TITLE[column]}
                    <span className="text-muted-foreground">{columns[column].filter((bead) => shown.has(bead.id)).length}</span>
                  </h3>
                  <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto">
                    {columns[column]
                      .filter((bead) => shown.has(bead.id))
                      .slice(0, 100)
                      .map((bead) => (
                        <Card key={bead.id} bead={bead} index={index} selected={selectedId === bead.id} select={setSelected} />
                      ))}
                  </div>
                </section>
              ))}
            </div>
          ) : tab === 'Graph' ? (
            <>
              <select
                aria-label="Graph scope"
                className={`${field} mb-2 self-start`}
                value={index.byId.has(root) ? root : ''}
                onChange={(event) => setRoot(event.target.value)}
              >
                <option value="">Whole repository</option>
                {epics.map((bead) => (
                  <option key={bead.id} value={bead.id}>
                    {bead.id} {bead.title.slice(0, 60)}
                  </option>
                ))}
              </select>
              <GraphView
                issues={issues}
                index={index}
                root={index.byId.has(root) ? root : undefined}
                shown={shown}
                selected={selectedId}
                select={setSelected}
                link={(id, on) => void view.apply({ type: 'dep-add', id, on })}
                unlink={(id, on) => void view.apply({ type: 'dep-remove', id, on })}
              />
            </>
          ) : tab === 'Epics' ? (
            <ul className="min-h-0 flex-1 overflow-auto">
              {beadTree(issues, index, new Set(folded))
                .filter((row) => shown.has(row.bead.id))
                .map(({ bead, depth, hasChildren }) => (
                  <li
                    key={bead.id}
                    className={`flex items-center gap-2 rounded py-1 pr-2 ${selectedId === bead.id ? 'bg-muted' : 'hover:bg-muted/50'}`}
                    style={{ paddingLeft: 8 + depth * 22 }}
                  >
                    {hasChildren ? (
                      <button
                        type="button"
                        aria-label={folded.includes(bead.id) ? 'Expand' : 'Collapse'}
                        className="w-4 text-muted-foreground"
                        onClick={() => setFolded(folded.includes(bead.id) ? folded.filter((id) => id !== bead.id) : [...folded, bead.id])}
                      >
                        {folded.includes(bead.id) ? '▸' : '▾'}
                      </button>
                    ) : (
                      <span className="w-4" />
                    )}
                    <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm" onClick={() => setSelected(bead.id)}>
                      <span style={{ color: STATE_COLOR[index.state.get(bead.id)!] }}>{STATE_GLYPH[index.state.get(bead.id)!]}</span>
                      <span className="font-mono text-xs text-muted-foreground">{bead.id}</span>
                      <span className={`truncate ${hasChildren ? 'font-medium' : ''}`}>{bead.title}</span>
                    </button>
                    {hasChildren ? <Progress id={bead.id} index={index} /> : null}
                  </li>
                ))}
            </ul>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto">
              <figure>
                <figcaption className="text-xs text-muted-foreground">Burn-up, 30 days: done against open</figcaption>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={days}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                      <XAxis dataKey="label" fontSize={10} />
                      <YAxis allowDecimals={false} fontSize={10} />
                      <Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)' }} />
                      <Area type="monotone" dataKey="done" stackId="a" stroke={STATE_COLOR.closed} fill={STATE_COLOR.closed} fillOpacity={0.35} />
                      <Area type="monotone" dataKey="open" stackId="a" stroke={STATE_COLOR.ready} fill={STATE_COLOR.ready} fillOpacity={0.25} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </figure>
              <figure>
                <figcaption className="text-xs text-muted-foreground">Throughput: created and closed per day</figcaption>
                <div className="h-32">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={days}>
                      <XAxis dataKey="label" fontSize={10} />
                      <YAxis allowDecimals={false} fontSize={10} />
                      <Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)' }} />
                      <Bar dataKey="created" fill={STATE_COLOR.ready} />
                      <Bar dataKey="closed" fill={STATE_COLOR.closed} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </figure>
              <p className="text-xs text-muted-foreground">
                Closed by{' '}
                {closers(issues)
                  .map((item) => `${item.by} (${item.count})`)
                  .join(', ') || 'nobody yet'}
              </p>
              <ol className="text-sm">
                {[...(snapshot?.board.events ?? [])]
                  .reverse()
                  .filter((event) => shown.has(event.id))
                  .slice(0, 100)
                  .map((event, at) => (
                    <li key={at}>
                      <button type="button" className="flex w-full gap-2 rounded px-1 text-left hover:bg-muted/50" onClick={() => setSelected(event.id)}>
                        <time className="w-32 shrink-0 text-xs text-muted-foreground">
                          {new Date(event.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </time>
                        <span className="truncate">
                          <b>{event.by}</b> {event.kind} <span className="font-mono text-xs">{event.id}</span> {index.byId.get(event.id)?.title}
                        </span>
                      </button>
                    </li>
                  ))}
              </ol>
            </div>
          )}
        </div>
        {selected ? <Detail bead={selected} view={view} services={services} /> : null}
      </div>
    </section>
  )
  return placement === 'overlay' ? (
    <div role="dialog" aria-modal="true" aria-label="Beads" className="fixed inset-0 z-50 grid place-items-center bg-black/40">
      <div className="h-[94vh] w-[min(1500px,97vw)] overflow-hidden rounded-lg border shadow-xl">{body}</div>
    </div>
  ) : (
    body
  )
}

export const module: PluginViewModule<WebPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'beads', views: { beads: Beads } }
