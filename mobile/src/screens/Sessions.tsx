import { useNavigation, useSplitView, type SplitNavigationProp } from 'nitro-ui-navigation'
import { List, ScrollView, ScrollViewContent, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useEffect, useMemo, useState } from 'react'
import { pathBasename } from '../../../lib/projectPaths'
import type { AgentProvider, Session } from '../../../lib/types'
import type { Machine } from '../api/pairing'
import { alertId } from '../api/alerts'
import { sessionKey } from '../api/session'
import type { Routes } from '../routes'
import { activity, refreshSessions, sessionList } from '../state/activity'
import { askedSearch } from '../state/alerts'
import { openSession } from '../state/openSession'
import { useSettings } from '../state/settings'
import { CHROME_SCALE, useScaled } from '../state/display'
import { clientFor } from '../state/machines'
import { useStore } from '../state/store'
import { useRemote } from '../state/useRemote'
import { Pressable } from '../ui/Button'
import { Chip, GlassButton } from '../ui/Glass'
import { Header } from '../ui/Header'
import { Icon, providerIcon } from '../ui/Icon'
import { agentId, agentName, ago, sessionPlace, sessionTitle } from '../ui/labels'
import { SessionMenu } from './SessionMenu'
import { connectionText, Notice } from '../ui/Notice'
import { ChoiceSheet, type Choice } from '../ui/Sheet'
import { Text, TextInput } from '../ui/Text'
import { useTheme } from '../ui/theme'
import { estimated, useRows } from '../ui/useRows'

type Status = 'waiting' | 'running' | 'idle'
type SessionRow = { session: Session; machine: string; status: Status; time: string; earlier: boolean; menu?: () => void }
type Section = { title: string; project: boolean; count: number; open: boolean; toggle: () => void }
type Match = { session: Session; machine: string; snippet: string }
type Rows = { section: Section; session: SessionRow; heading: string; match: Match; empty: string }
/** The part of lib/session-index/types.ts's PersistedSearchResponse read here. */
type Found = {
  results: Array<{
    session: { provider: AgentProvider; sessionId: string; title?: string | null; cwd?: string | null }
    matches: Array<{ snippet: string }>
    nativeSnippet?: string
  }>
}

const DAY_MS = 24 * 60 * 60 * 1000
/** Sections that start closed, in the order shown. */
const FOLDED = ['Snoozed', 'Settled', 'Earlier'] as const
type Folded = (typeof FOLDED)[number]
const EVERY = ''
/** Sections that are not projects. The space keeps them apart from a folder of the same name. */
const NEEDS = ' Needs you',
  WORKING = ' Working',
  PINNED = ' Pinned',
  RECENT = ' Recent'
const rank = (section: string) => (section === NEEDS ? 0 : section === WORKING ? 1 : section === PINNED ? 2 : 3)

function SectionRow({ section }: { section: Section }) {
  const theme = useTheme()
  return (
    <Pressable
      onPress={section.toggle}
      value={section.open ? 'Expanded' : 'Collapsed'}
      layout={{ minHeight: 54, paddingVertical: 8, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      {section.project ? (
        <View layout={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }} style={{ background: theme.primary, cornerRadius: 8 }}>
          <Text fontSize={15} fontWeight="bold" color={theme.onPrimary} numberOfLines={1} iosRenderer="core-text">
            {section.title.slice(0, 1).toUpperCase()}
          </Text>
        </View>
      ) : null}
      <Text
        fontSize={section.project ? 18 : 15}
        fontWeight="semibold"
        color={section.project ? theme.text : theme.muted}
        numberOfLines={1}
        iosRenderer="core-text"
        layout={{ flex: 1 }}
      >
        {section.title}
      </Text>
      {section.open && section.project ? null : (
        <Text fontSize={15} color={theme.muted} numberOfLines={1} iosRenderer="core-text">
          {String(section.count)}
        </Text>
      )}
      <Icon name={section.open ? 'down' : 'right'} size={17} color={theme.muted} />
    </Pressable>
  )
}

export function SessionItem({ row }: { row: SessionRow }) {
  const { isCollapsed } = useSplitView()
  const open = useStore(openSession) === alertId(row.machine, sessionKey(row.session)) && !isCollapsed
  const theme = useTheme()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const { rowIcon, rowTime, rowDetail } = useSettings()
  const detail = rowDetail === 'agent' ? sessionPlace(row.session) : rowDetail === 'folder' ? (row.session.cwd ?? '') : ''
  const status = row.status === 'waiting' ? { text: 'Needs you', color: theme.warn } : row.status === 'running' ? { text: 'Working', color: theme.good } : null
  return (
    <Pressable
      onPress={() => navigation.showDetail('Conversation', { machine: row.machine, session: row.session })}
      onHold={row.menu}
      selected={open}
      style={{ background: open ? theme.raised : '#00000000', cornerRadius: 16 }}
      layout={{ minHeight: rowDetail === 'none' ? 48 : 62, paddingVertical: 8, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      {rowIcon ? (
        <View layout={{ width: 28, alignItems: 'center' }}>
          <Icon name={providerIcon(row.session.provider)} size={18} color={theme.muted} />
        </View>
      ) : null}
      <View layout={{ flex: 1, gap: 2 }}>
        <Text fontSize={17} color={row.earlier ? theme.muted : theme.text} numberOfLines={1} iosRenderer="core-text">
          {sessionTitle(row.session)}
        </Text>
        {detail ? (
          <Text fontSize={13} color={theme.muted} numberOfLines={1} iosRenderer="core-text">
            {detail}
          </Text>
        ) : null}
      </View>
      {row.status === 'waiting' ? <Icon name="alert" size={16} color={theme.warn} /> : null}
      {status || rowTime ? (
        <Text fontSize={14} fontWeight={status ? 'semibold' : 'regular'} color={status?.color ?? theme.muted} numberOfLines={1} iosRenderer="core-text">
          {status?.text ?? row.time}
        </Text>
      ) : null}
    </Pressable>
  )
}

function Heading({ text }: { text: string }) {
  const theme = useTheme()
  return (
    <Text fontSize={15} fontWeight="semibold" color={theme.muted} layout={{ paddingHorizontal: 20, paddingTop: 18, paddingBottom: 8 }}>
      {text}
    </Text>
  )
}
function MatchRow({ match }: { match: Match }) {
  const theme = useTheme()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  return (
    <Pressable
      onPress={() => navigation.showDetail('Conversation', { machine: match.machine, session: match.session })}
      layout={{ minHeight: 66, paddingVertical: 8, paddingHorizontal: 20, justifyContent: 'center', gap: 2 }}
    >
      <Text fontSize={16} fontWeight="medium" color={theme.text} numberOfLines={1} iosRenderer="core-text">
        {sessionTitle(match.session)}
      </Text>
      <Text fontSize={13} color={theme.muted} numberOfLines={1} iosRenderer="core-text">
        {match.snippet}
      </Text>
    </Pressable>
  )
}

function Empty({ text }: { text: string }) {
  const theme = useTheme()
  return (
    <Text fontSize={16} color={theme.muted} textAlign="center" layout={{ paddingHorizontal: 36, paddingTop: 60 }}>
      {text}
    </Text>
  )
}

const renderers: ListRenderers<Rows> = {
  section: ({ item }) => <SectionRow section={item.data} />,
  session: ({ item }) => <SessionItem row={item.data} />,
  heading: ({ item }) => <Heading text={item.data} />,
  match: ({ item }) => <MatchRow match={item.data} />,
  empty: ({ item }) => <Empty text={item.data} />,
}

const project = (session: Session) => pathBasename(session.cwd) || 'No folder'

/** `only` is what the Activity tab shows: sessions at work and those waiting for an answer. */
export function Sessions({ machine, only = false, bottom }: { machine: Machine; only?: boolean; bottom: number }) {
  const theme = useTheme()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const scaled = useScaled()
  const [acting, setActing] = useState<Session | null>(null)
  const live = useStore(activity)
  const list = useStore(sessionList)
  const { hiddenAgents, groupByProject, workingFirst, earlierAfterDays, rowDetail } = useSettings()
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  const [unfolded, setUnfolded] = useState<ReadonlySet<Folded>>(() => new Set())
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const siriAsked = useStore(askedSearch)
  const [siriSearch, setSiriSearch] = useState('')
  useEffect(() => {
    if (siriAsked === null) return
    askedSearch.set(null)
    setSearching(true)
    setQuery(siriAsked)
    setSiriSearch(siriAsked)
  }, [siriAsked])
  const [inProject, setInProject] = useState(EVERY)
  const [withAgent, setWithAgent] = useState(EVERY)
  const [sheet, setSheet] = useState<'project' | 'agent' | null>(null)

  const [asked, setAsked] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setAsked(query.trim()), 400)
    return () => clearTimeout(timer)
  }, [query])
  const found = useRemote<Found>(
    clientFor(machine),
    asked.length > 2 ? `/api/session-index/search?limit=20&messagesOnly=1&q=${encodeURIComponent(asked)}` : null,
  )

  const choices = useMemo(() => {
    const count = (name: (session: Session) => string): Choice[] => {
      const counts = new Map<string, number>()
      for (const session of list.sessions ?? []) counts.set(name(session), (counts.get(name(session)) ?? 0) + 1)
      return [...counts].map(([id, total]) => ({ id, label: id, detail: String(total) }))
    }
    return {
      project: [{ id: EVERY, label: 'All projects' }, ...count(project)],
      agent: [{ id: EVERY, label: 'All agents' }, ...count(agentName)],
    }
  }, [list.sessions])

  const items = useMemo(() => {
    const now = Date.now()
    const words = query.trim().toLowerCase()
    const groups = new Map<string, ListItem<Rows>[]>()
    const folded = new Map<Folded, ListItem<Rows>[]>()
    for (const session of list.sessions ?? []) {
      if (inProject && project(session) !== inProject) continue
      if (!only && hiddenAgents.includes(agentId(session))) continue
      if (withAgent && agentName(session) !== withAgent) continue
      if (words && !`${sessionTitle(session)} ${session.cwd ?? ''}`.toLowerCase().includes(words)) continue
      const key = sessionKey(session)
      const asks = live.running?.get(key)
      const status: Status = asks?.length ? 'waiting' : asks ? 'running' : 'idle'
      if (only && status === 'idle') continue
      const { inbox } = session
      const resting = status === 'idle' && !words
      const old = earlierAfterDays > 0 && now - (session.lastModified ?? 0) > earlierAfterDays * DAY_MS
      const fold: Folded | null = !resting
        ? null
        : (inbox?.snoozedUntil ?? 0) > now
          ? 'Snoozed'
          : inbox?.settledAt
            ? 'Settled'
            : inbox?.pinnedAt
              ? null
              : old
                ? 'Earlier'
                : null
      const row: ListItem<Rows> = {
        type: 'session',
        key: `${key}:${rowDetail === 'none' ? 1 : 2}`,
        data: { session, machine: machine.id, status, time: ago(session.lastModified, now), earlier: fold !== null, menu: () => setActing(session) },
      }
      if (fold) {
        folded.set(fold, [...(folded.get(fold) ?? []), row])
        continue
      }
      const atWork = status !== 'idle' && (only || workingFirst)
      const name = atWork ? (only && status === 'waiting' ? NEEDS : WORKING) : inbox?.pinnedAt ? PINNED : groupByProject ? project(session) : RECENT
      const group = groups.get(name)
      if (!group) groups.set(name, [row])
      else if (status === 'waiting') group.unshift(row)
      else group.push(row)
    }
    const rows: ListItem<Rows>[] = []
    for (const [title, group] of [...groups].sort(([a], [b]) => rank(a) - rank(b))) {
      const open = !closed.has(title)
      const toggle = () =>
        setClosed((held) => {
          const next = new Set(held)
          if (!next.delete(title)) next.add(title)
          return next
        })
      rows.push({ type: 'section', key: `project:${title}`, data: { title: title.trim(), project: !title.startsWith(' '), count: group.length, open, toggle } })
      if (open) rows.push(...group)
    }
    for (const title of FOLDED) {
      const group = folded.get(title)
      if (!group) continue
      const open = unfolded.has(title)
      const toggle = () =>
        setUnfolded((held) => {
          const next = new Set(held)
          if (!next.delete(title)) next.add(title)
          return next
        })
      rows.push({ type: 'section', key: `folded:${title}`, data: { title, project: false, count: group.length, open, toggle } })
      if (open) rows.push(...group)
    }
    const hits = found.data?.results.filter((result) => result.matches.length || result.nativeSnippet) ?? []
    if (words && hits.length) {
      rows.push({ type: 'heading', key: 'messages', data: 'In messages' })
      for (const { session, matches, nativeSnippet } of hits) {
        const known = list.sessions?.find((held) => held.sessionId === session.sessionId && (held.provider ?? 'claude') === session.provider)
        rows.push({
          type: 'match',
          key: `match:${session.provider}:${session.sessionId}`,
          data: {
            machine: machine.id,
            snippet: (matches[0]?.snippet ?? nativeSnippet ?? '')
              .replace(/<\/?(?:mark|b)>/g, '')
              .replace(/\s+/g, ' ')
              .trim(),
            session:
              known ??
              ({ sessionId: session.sessionId, provider: session.provider, cwd: session.cwd ?? undefined, customTitle: session.title ?? undefined } as Session),
          },
        })
      }
    }
    if (!rows.length && list.sessions)
      rows.push({
        type: 'empty',
        key: `empty:${words}`,
        data: only
          ? 'Nothing is running. Sessions at work or waiting for you show here.'
          : list.sessions.length
            ? 'No session matches.'
            : 'No sessions on this computer yet.',
      })
    return rows
  }, [
    machine.id,
    list.sessions,
    live.running,
    query,
    inProject,
    withAgent,
    closed,
    unfolded,
    found.data,
    only,
    hiddenAgents,
    groupByProject,
    workingFirst,
    earlierAfterDays,
    rowDetail,
  ])
  const rows = useRows<Rows>(items, ['section', 'session', 'heading', 'match', 'empty'], true)

  const problem = live.connection === 'refused' || list.error ? (connectionText(live, machine.name) ?? `Sessions could not be loaded. ${list.error}`) : null
  const offline = live.connection === 'offline'
  return (
    <View layout={{ flex: 1 }}>
      <Header title={only ? 'Activity' : 'Sessions'} {...(offline ? { detail: `Reconnecting to ${machine.name}…` } : {})}>
        {offline ? <Icon name="offline" size={20} color={theme.warn} /> : null}
        {only ? null : (
          <GlassButton
            icon={searching ? 'close' : 'search'}
            label={searching ? 'Close search' : 'Search sessions'}
            onPress={() => {
              setSearching(!searching)
              setQuery('')
              setSiriSearch('')
            }}
          />
        )}
      </Header>
      {searching ? (
        <TextInput
          key={siriSearch}
          defaultValue={siriSearch}
          placeholder="Search titles, folders and messages"
          onTextChanged={(change) => setQuery(change.text)}
          layout={{ height: 46, marginHorizontal: 16, marginBottom: 10, paddingHorizontal: 18 }}
          style={{ background: theme.card, cornerRadius: 23 }}
        />
      ) : null}
      {only ? null : (
        <ScrollView
          showsHorizontalScrollIndicator={false}
          contentInsetAdjustmentBehavior="never"
          layout={{ height: scaled(44, CHROME_SCALE) + 8, flex: 0, flexDirection: 'row' }}
        >
          <ScrollViewContent layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 }}>
            <Chip name="Computer" label={machine.name} icon="computer" onPress={() => navigation.showDetail('Machines')} />
            <Chip name="Project" label={inProject || 'All projects'} onPress={() => setSheet('project')} />
            <Chip name="Agent" label={withAgent || 'All agents'} onPress={() => setSheet('agent')} />
          </ScrollViewContent>
        </ScrollView>
      )}
      {problem ? <Notice text={problem} tone={live.connection === 'refused' ? 'bad' : 'warn'} /> : null}
      {!list.sessions && !list.error ? <Empty text="Loading sessions…" /> : null}
      <List
        dataSource={rows}
        renderers={renderers}
        estimatedItemSize={estimated(48)}
        layout={{ flex: 1 }}
        contentPadding={{ top: 4, bottom }}
        refreshControl={{
          refreshing: list.loading && list.sessions !== null,
          onRefresh: () => {
            void refreshSessions()
          },
          tintColor: theme.muted,
        }}
      />
      {acting ? (
        <SessionMenu machine={machine.id} client={clientFor(machine)} canAct={machine.scope === 'full'} session={acting} onClose={() => setActing(null)} />
      ) : null}
      {sheet === 'project' ? (
        <ChoiceSheet title="Projects" choices={choices.project} chosen={inProject} onChoose={setInProject} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'agent' ? (
        <ChoiceSheet title="Agents" choices={choices.agent} chosen={withAgent} onChoose={setWithAgent} onClose={() => setSheet(null)} />
      ) : null}
    </View>
  )
}
