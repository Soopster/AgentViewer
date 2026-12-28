import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import { List, ScrollView, ScrollViewContent, Text, TextInput, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { pathBasename } from '../../../lib/projectPaths'
import type { Session } from '../../../lib/types'
import type { Machine } from '../api/pairing'
import { sessionKey } from '../api/session'
import type { Routes } from '../routes'
import { activity, refreshSessions, sessionList } from '../state/activity'
import { useStore } from '../state/store'
import { Pressable } from '../ui/Button'
import { Chip, GlassButton } from '../ui/Glass'
import { Header } from '../ui/Header'
import { Icon, providerIcon } from '../ui/Icon'
import { agentName, ago, sessionTitle } from '../ui/labels'
import { connectionText, Notice } from '../ui/Notice'
import { ChoiceSheet, type Choice } from '../ui/Sheet'
import { useTheme } from '../ui/theme'
import { useRows } from '../ui/useRows'

type Status = 'waiting' | 'running' | 'idle'
type SessionRow = { session: Session; machine: string; status: Status; time: string; earlier: boolean }
type Section = { title: string; project: boolean; count: number; open: boolean; toggle: () => void }
type Rows = { section: Section; session: SessionRow; empty: string }

/** A session stays under its project this long after its last message, then moves to Earlier. */
const RECENT_MS = 3 * 24 * 60 * 60 * 1000
const EVERY = ''

function SectionRow({ section }: { section: Section }) {
  const theme = useTheme()
  return (
    <Pressable onPress={section.toggle} layout={{ height: 54, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {section.project ? (
        <View layout={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }} style={{ background: theme.primary, cornerRadius: 8 }}>
          <Text fontSize={15} fontWeight="bold" color={theme.onPrimary} numberOfLines={1} iosRenderer="core-text">{section.title.slice(0, 1).toUpperCase()}</Text>
        </View>
      ) : null}
      <Text fontSize={section.project ? 18 : 15} fontWeight="semibold" color={section.project ? theme.text : theme.muted} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{section.title}</Text>
      {section.open && section.project ? null : <Text fontSize={15} color={theme.muted} numberOfLines={1} iosRenderer="core-text">{String(section.count)}</Text>}
      <Icon name={section.open ? 'down' : 'right'} size={17} color={theme.muted} />
    </Pressable>
  )
}

export function SessionItem({ row }: { row: SessionRow }) {
  const theme = useTheme()
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const status = row.status === 'waiting' ? { text: 'Needs you', color: theme.warn } : row.status === 'running' ? { text: 'Working', color: theme.good } : null
  return (
    <Pressable
      onPress={() => navigation.push('Conversation', { machine: row.machine, session: row.session })}
      layout={{ height: 48, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      <View layout={{ width: 28, alignItems: 'center' }}><Icon name={providerIcon(row.session.provider)} size={18} color={theme.muted} /></View>
      <Text fontSize={16} fontWeight="medium" color={row.earlier ? theme.muted : theme.text} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{sessionTitle(row.session)}</Text>
      {row.status === 'waiting' ? <Icon name="alert" size={16} color={theme.warn} /> : null}
      <Text fontSize={14} fontWeight={status ? 'semibold' : 'regular'} color={status?.color ?? theme.muted} numberOfLines={1} iosRenderer="core-text">{status?.text ?? row.time}</Text>
    </Pressable>
  )
}

function Empty({ text }: { text: string }) {
  const theme = useTheme()
  return <Text fontSize={16} color={theme.muted} textAlign="center" layout={{ paddingHorizontal: 36, paddingTop: 60 }}>{text}</Text>
}

const renderers: ListRenderers<Rows> = {
  section: ({ item }) => <SectionRow section={item.data} />,
  session: ({ item }) => <SessionItem row={item.data} />,
  empty: ({ item }) => <Empty text={item.data} />,
}

const project = (session: Session) => pathBasename(session.cwd) || 'No folder'

/** `only` is what the Activity tab shows: sessions at work and those waiting for an answer. */
export function Sessions({ machine, only = false, bottom }: { machine: Machine; only?: boolean; bottom: number }) {
  const theme = useTheme()
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const live = useStore(activity)
  const list = useStore(sessionList)
  const [closed, setClosed] = useState<ReadonlySet<string>>(() => new Set())
  const [earlierOpen, setEarlierOpen] = useState(false)
  const [searching, setSearching] = useState(false)
  const [query, setQuery] = useState('')
  const [inProject, setInProject] = useState(EVERY)
  const [withAgent, setWithAgent] = useState(EVERY)
  const [sheet, setSheet] = useState<'project' | 'agent' | null>(null)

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
    const earlier: ListItem<Rows>[] = []
    for (const session of list.sessions ?? []) {
      if (inProject && project(session) !== inProject) continue
      if (withAgent && agentName(session) !== withAgent) continue
      if (words && !`${sessionTitle(session)} ${session.cwd ?? ''}`.toLowerCase().includes(words)) continue
      const key = sessionKey(session)
      const asks = live.running?.get(key)
      const status: Status = asks?.length ? 'waiting' : asks ? 'running' : 'idle'
      if (only && status === 'idle') continue
      const old = status === 'idle' && !words && now - (session.lastModified ?? 0) > RECENT_MS
      const row: ListItem<Rows> = { type: 'session', key, data: { session, machine: machine.id, status, time: ago(session.lastModified, now), earlier: old } }
      if (old) { earlier.push(row); continue }
      const name = only ? (status === 'waiting' ? 'Needs you' : 'Working') : project(session)
      const group = groups.get(name)
      if (!group) groups.set(name, [row])
      else if (status === 'waiting') group.unshift(row)
      else group.push(row)
    }
    const rows: ListItem<Rows>[] = []
    for (const [title, group] of [...groups].sort(([a], [b]) => only ? a.localeCompare(b) : 0)) {
      const open = !closed.has(title)
      const toggle = () => setClosed(held => { const next = new Set(held); if (!next.delete(title)) next.add(title); return next })
      rows.push({ type: 'section', key: `project:${title}`, data: { title, project: !only, count: group.length, open, toggle } })
      if (open) rows.push(...group)
    }
    if (earlier.length) {
      rows.push({ type: 'section', key: 'earlier', data: { title: 'Earlier', project: false, count: earlier.length, open: earlierOpen, toggle: () => setEarlierOpen(open => !open) } })
      if (earlierOpen) rows.push(...earlier)
    }
    if (!rows.length && list.sessions) rows.push({ type: 'empty', key: `empty:${words}`, data: only ? 'Nothing is running. Sessions at work or waiting for you show here.' : list.sessions.length ? 'No session matches.' : 'No sessions on this computer yet.' })
    return rows
  }, [machine.id, list.sessions, live.running, query, inProject, withAgent, closed, earlierOpen, only])
  const rows = useRows<Rows>(items, ['section', 'session', 'empty'])

  const problem = live.connection === 'refused' || list.error ? connectionText(live, machine.name) ?? `Sessions could not be loaded. ${list.error}` : null
  const offline = live.connection === 'offline'
  return (
    <View layout={{ flex: 1 }}>
      <Header title={only ? 'Activity' : 'Sessions'} {...(offline ? { detail: `Reconnecting to ${machine.name}…` } : {})}>
        {offline ? <Icon name="offline" size={20} color={theme.warn} /> : null}
        {only ? null : <GlassButton icon={searching ? 'close' : 'search'} onPress={() => { setSearching(!searching); setQuery('') }} />}
      </Header>
      {searching ? (
        <TextInput placeholder="Search titles and folders" onTextChanged={change => setQuery(change.text)} layout={{ height: 46, marginHorizontal: 16, marginBottom: 10, paddingHorizontal: 18 }} style={{ background: theme.card, cornerRadius: 23 }} />
      ) : null}
      {only ? null : (
        <ScrollView showsHorizontalScrollIndicator={false} contentInsetAdjustmentBehavior="never" layout={{ height: 48, flex: 0, flexDirection: 'row' }}>
          <ScrollViewContent layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 }}>
            <Chip label={machine.name} icon="computer" onPress={() => navigation.push('Machines')} />
            <Chip label={inProject || 'All projects'} onPress={() => setSheet('project')} />
            <Chip label={withAgent || 'All agents'} onPress={() => setSheet('agent')} />
          </ScrollViewContent>
        </ScrollView>
      )}
      {problem ? <Notice text={problem} tone={live.connection === 'refused' ? 'bad' : 'warn'} /> : null}
      {!list.sessions && !list.error ? <Empty text="Loading sessions…" /> : null}
      <List
        dataSource={rows} renderers={renderers} estimatedItemSize={48} layout={{ flex: 1 }} contentPadding={{ top: 4, bottom }}
        refreshControl={{ refreshing: list.loading && list.sessions !== null, onRefresh: () => { void refreshSessions() }, tintColor: theme.muted }}
      />
      {sheet === 'project' ? <ChoiceSheet title="Projects" choices={choices.project} chosen={inProject} onChoose={setInProject} onClose={() => setSheet(null)} /> : null}
      {sheet === 'agent' ? <ChoiceSheet title="Agents" choices={choices.agent} chosen={withAgent} onChoose={setWithAgent} onClose={() => setSheet(null)} /> : null}
    </View>
  )
}
