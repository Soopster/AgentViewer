import { useSplitView } from 'nitro-ui-navigation'
import { List, useSafeAreaInsets, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useEffect, useMemo, useState } from 'react'
import type { Session, SessionMessage, SubagentSummary } from '../../../lib/types'
import type { Client } from '../api/client'
import { arrange, type ViewChoice } from '../api/look'
import { buildRows, plainInline, type Row } from '../api/rows'
import { sessionPath } from '../api/session'
import { useSettings } from '../state/settings'
import { useStore, type Store } from '../state/store'
import { useRemote } from '../state/useRemote'
import { Pressable } from '../ui/Button'
import { GlassButton } from '../ui/Glass'
import { Icon } from '../ui/Icon'
import { ago, compact } from '../ui/labels'
import { Notice } from '../ui/Notice'
import { Segments } from '../ui/Segments'
import { Text } from '../ui/Text'
import { useTheme } from '../ui/theme'
import { estimated, useRows } from '../ui/useRows'
import { useSwipe } from '../ui/useSwipe'
import { ChangedFiles } from './Changes'
import { EntryView, SCALE, shape, type Entry } from './Entries'

export type PanelState = {
  rows: readonly Row[]
  session: Session
  view: ViewChoice
  running: boolean
  /** The sub-agent to open on, asked for from the conversation. */ agent: string | null
  context: number | null
  /** Where the conversation's own header starts, for this one to line up with. */ top: number
}
type Tab = 'outline' | 'agents' | 'changes'
/** Kept from one conversation to the next. */
let lastTab: Tab = 'outline'

/** What belongs to the conversation beside it: its outline, its sub-agents and its changed files. */
export function Panel({ state, client, onJump, onClose }: { state: Store<PanelState>; client: Client; onJump: (row: string) => void; onClose: () => void }) {
  const theme = useTheme()
  const { left, right } = useSafeAreaInsets()
  // Alone on a phone this is a sheet, which starts below the clock already.
  const { isCollapsed } = useSplitView()
  const { rows, session, view, running, agent: asked, context, top } = useStore(state)
  const [tab, setTab] = useState(lastTab)
  const [agent, setAgent] = useState<OpenAgent | null>(null)
  useEffect(() => {
    if (!asked) return
    lastTab = 'agents'
    setTab('agents')
    setAgent({ id: asked, title: nameOf(rows, asked) ?? 'Sub-agent' })
  }, [asked])
  const choose = (next: Tab) => {
    lastTab = next
    setTab(next)
    setAgent(null)
  }
  const swipe = useSwipe({
    onRight: () => {
      if (agent) setAgent(null)
      else onClose()
    },
  })
  return (
    <View
      gestureRecognizers={swipe}
      layout={{ flex: 1, paddingTop: isCollapsed ? 14 : Math.max(12, top + 4), paddingLeft: left, paddingRight: right, gap: 10 }}
      style={{ background: theme.screen }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 }}>
        {agent ? (
          <>
            <GlassButton icon="back" label="All sub-agents" onPress={() => setAgent(null)} />
            <Text heading chrome fontSize={16} fontWeight="semibold" color={theme.text} numberOfLines={2} layout={{ flex: 1 }}>
              {agent.title}
            </Text>
          </>
        ) : (
          <View layout={{ flex: 1 }}>
            <Segments
              choices={[
                { id: 'outline', label: 'Outline' },
                { id: 'agents', label: 'Agents' },
                ...(session.cwd ? [{ id: 'changes' as const, label: 'Changes' }] : []),
              ]}
              chosen={tab}
              onChoose={choose}
            />
          </View>
        )}
        <GlassButton icon="close" label="Hide details" onPress={onClose} />
      </View>
      {agent ? (
        <AgentTranscript key={agent.id} client={client} session={session} agent={agent} view={view} />
      ) : (
        <>
          {tab === 'outline' && context !== null ? (
            <Text fontSize={13} color={theme.muted} layout={{ paddingHorizontal: 20 }}>{`${compact(context)} tokens in context`}</Text>
          ) : null}
          {tab === 'outline' ? (
            <Outline rows={rows} onJump={onJump} />
          ) : tab === 'agents' ? (
            <Agents client={client} session={session} running={running} rows={rows} onOpen={setAgent} />
          ) : (
            <ChangedFiles client={client} cwd={session.cwd!} />
          )}
        </>
      )}
    </View>
  )
}

type Line = { text: string; icon?: 'agent'; detail?: string; level: 0 | 1; press: () => void }
type LineRows = { line: Line }
function LineView({ line }: { line: Line }) {
  const theme = useTheme()
  return (
    <Pressable
      onPress={line.press}
      layout={{ minHeight: 44, paddingLeft: line.level ? 38 : 20, paddingRight: 20, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      {line.icon ? <Icon name={line.icon} size={18} color={theme.muted} /> : null}
      <View layout={{ flex: 1, gap: 2 }}>
        <Text fontSize={line.level ? 15 : 16} fontWeight={line.level ? 'regular' : 'medium'} color={line.level ? theme.muted : theme.text} numberOfLines={2}>
          {line.text}
        </Text>
        {line.detail ? (
          <Text fontSize={13} color={theme.muted}>
            {line.detail}
          </Text>
        ) : null}
      </View>
      {line.icon ? <Icon name="right" size={16} color={theme.faint} /> : null}
    </Pressable>
  )
}
const lineRenderers: ListRenderers<LineRows> = { line: ({ item }) => <LineView line={item.data} /> }

function Lines({ lines, empty }: { lines: ReadonlyArray<Line & { key: string }>; empty: string }) {
  const theme = useTheme()
  const { bottom } = useSafeAreaInsets()
  const items = useMemo(
    () => lines.map(({ key, ...line }): ListItem<LineRows> => ({ type: 'line', key: `${key}:${line.text.length}:${line.detail ?? ''}`, data: line })),
    [lines],
  )
  const rows = useRows<LineRows>(items, ['line'], true)
  if (!lines.length)
    return (
      <Text fontSize={16} color={theme.muted} textAlign="center" layout={{ paddingTop: 40, paddingHorizontal: 32 }}>
        {empty}
      </Text>
    )
  return (
    <List dataSource={rows} renderers={lineRenderers} estimatedItemSize={estimated(48)} layout={{ flex: 1 }} contentPadding={{ top: 0, bottom: bottom + 16 }} />
  )
}

/** What the person asked, and the headings of each answer. */
function Outline({ rows, onJump }: { rows: readonly Row[]; onJump: (row: string) => void }) {
  const lines = useMemo(
    () =>
      rows.flatMap((row) =>
        row.kind === 'user' || row.kind === 'heading'
          ? [
              {
                key: row.key,
                text: plainInline(row.text).replace(/\s+/g, ' ').trim().slice(0, 140),
                level: row.kind === 'user' ? (0 as const) : (1 as const),
                press: () => onJump(row.key),
              },
            ]
          : [],
      ),
    [rows, onJump],
  )
  return <Lines lines={lines} empty="Your messages will be listed here." />
}

type OpenAgent = { id: string; title: string }
/** What the call that started it was described as, which is shorter than the task it was given. */
function nameOf(rows: readonly Row[], id: string): string | undefined {
  for (const row of rows) if (row.kind === 'tool' && row.agent === id) return row.summary || undefined
  return undefined
}

function Agents({
  client,
  session,
  running,
  rows,
  onOpen,
}: {
  client: Client
  session: Session
  running: boolean
  rows: readonly Row[]
  onOpen: (agent: OpenAgent) => void
}) {
  // Asked for again when a turn starts or ends, which is when the list changes most.
  const { data, error, loading } = useRemote<{ subagents: SubagentSummary[] }>(client, sessionPath(session, 'subagents', { turn: running ? 1 : 0 }))
  const lines = useMemo(
    () =>
      (data?.subagents ?? []).map((agent) => {
        const title = nameOf(rows, agent.agentId) ?? (agent.taskDescription?.replace(/\s+/g, ' ').trim().slice(0, 140) || 'Sub-agent')
        return {
          key: agent.agentId,
          text: title,
          icon: 'agent' as const,
          level: 0 as const,
          press: () => onOpen({ id: agent.agentId, title }),
          detail: [agent.status, agent.messageCount ? `${agent.messageCount} messages` : '', agent.startedAt ? ago(Date.parse(agent.startedAt)) : '']
            .filter(Boolean)
            .join(' · '),
        }
      }),
    [data, rows, onOpen],
  )
  if (error) return <Notice text={`Sub-agents could not be read. ${error}`} tone="warn" />
  if (!data && loading) return <Notice text="Loading…" />
  return <Lines lines={lines} empty="No sub-agents have worked on this." />
}

type EntryRows = { entry: Entry }
const entryRenderers: ListRenderers<EntryRows> = { entry: ({ item }) => <EntryView entry={item.data} /> }

function AgentTranscript({ client, session, agent, view }: { client: Client; session: Session; agent: OpenAgent; view: ViewChoice }) {
  const { bottom } = useSafeAreaInsets()
  const settings = useSettings()
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(() => new Set())
  const { data, error, loading } = useRemote<{ messages: SessionMessage[] }>(client, sessionPath(session, `subagents/${encodeURIComponent(agent.id)}/messages`))
  const parsed = useMemo(() => (data ? buildRows(data.messages) : []), [data])
  const items = useMemo(() => {
    const scale = SCALE[settings.textSize]
    return arrange(parsed, view.look, flipped, false).map((drawn): ListItem<EntryRows> => ({
      type: 'entry',
      key: `${drawn.key}:${view.id}:${scale}:${shape(drawn)}`,
      data: {
        drawn,
        look: view.look,
        scale,
        running: false,
        client,
        toggle: () =>
          setFlipped((held) => {
            const next = new Set(held)
            if (!next.delete(drawn.key)) next.add(drawn.key)
            return next
          }),
      },
    }))
  }, [parsed, view, flipped, settings.textSize, client])
  const rows = useRows<EntryRows>(items, ['entry'])
  if (error) return <Notice text={`This sub-agent could not be read. ${error}`} tone="warn" />
  if (!data && loading) return <Notice text="Loading…" />
  if (!items.length) return <Notice text="This sub-agent has written nothing yet." />
  return (
    <List
      dataSource={rows}
      renderers={entryRenderers}
      estimatedItemSize={estimated(90)}
      layout={{ flex: 1 }}
      contentPadding={{ top: 0, bottom: bottom + 16 }}
    />
  )
}
