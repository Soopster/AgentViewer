import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import { List, Text, useSafeAreaInsets, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useEffect, useMemo } from 'react'
import type { Session } from '../../../lib/types'
import { sessionKey } from '../api/session'
import type { Routes } from '../routes'
import { activity, refreshSessions, sessionList } from '../state/activity'
import { activeMachine, machines, offeredLink } from '../state/machines'
import { useStore } from '../state/store'
import { Button, Pressable } from '../ui/Button'
import { ago, sessionPlace, sessionTitle } from '../ui/labels'
import { connectionText, Notice } from '../ui/Notice'
import { useTheme } from '../ui/theme'
import { useRows } from '../ui/useRows'

type Status = 'waiting' | 'running' | 'idle'
type SessionRow = { session: Session; machine: string; status: Status; time: string }
type Rows = { heading: string; session: SessionRow }

function Heading({ text }: { text: string }) {
  const theme = useTheme()
  return <Text fontSize={13} fontWeight="semibold" color={theme.muted} layout={{ paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 }}>{text}</Text>
}

function Item({ row }: { row: SessionRow }) {
  const theme = useTheme()
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const status = row.status === 'waiting' ? { text: 'Needs you', color: theme.warn } : row.status === 'running' ? { text: 'Working', color: theme.good } : null
  return (
    <Pressable
      onPress={() => navigation.push('Conversation', { machine: row.machine, session: row.session })}
      layout={{ marginHorizontal: 12, marginBottom: 8, padding: 14, gap: 4, borderWidth: 1 }}
      style={{ background: theme.card, cornerRadius: 14, borderColor: row.status === 'waiting' ? theme.warn : theme.border }}
    >
      <Text fontSize={16} fontWeight="medium" color={theme.text} numberOfLines={2}>{sessionTitle(row.session)}</Text>
      <View layout={{ flexDirection: 'row', gap: 8 }}>
        <Text fontSize={13} color={theme.muted} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{sessionPlace(row.session)}</Text>
        <Text fontSize={13} fontWeight={status ? 'semibold' : 'regular'} color={status?.color ?? theme.muted} numberOfLines={1} iosRenderer="core-text">{status?.text ?? row.time}</Text>
      </View>
    </Pressable>
  )
}

const renderers: ListRenderers<Rows> = {
  heading: ({ item }) => <Heading text={item.data} />,
  session: ({ item }) => <Item row={item.data} />,
}

export function Sessions() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const machine = activeMachine(useStore(machines))
  const live = useStore(activity)
  const list = useStore(sessionList)
  const offered = useStore(offeredLink)
  // The Computers screen asks before it spends the link.
  useEffect(() => { if (offered) navigation.navigate('Machines') }, [offered, navigation])

  const items = useMemo(() => {
    if (!machine) return []
    const groups: Record<Status, ListItem<Rows>[]> = { waiting: [], running: [], idle: [] }
    for (const session of list.sessions ?? []) {
      const key = sessionKey(session)
      const asks = live.running?.get(key)
      const status: Status = asks?.length ? 'waiting' : asks ? 'running' : 'idle'
      groups[status].push({ type: 'session', key, data: { session, machine: machine.id, status, time: ago(session.lastModified) } })
    }
    const rows: ListItem<Rows>[] = []
    for (const [status, title] of [['waiting', 'Needs you'], ['running', 'Working'], ['idle', 'Recent']] as const) {
      if (groups[status].length) rows.push({ type: 'heading', key: status, data: title }, ...groups[status])
    }
    return rows
  }, [machine, list.sessions, live.running])
  const rows = useRows<Rows>(items, ['heading', 'session'])

  if (!machine) {
    return (
      <View layout={{ flex: 1, justifyContent: 'center', padding: 28, gap: 14 }} style={{ background: theme.screen }}>
        <Text fontSize={26} fontWeight="bold" color={theme.text}>Follow your agents from here</Text>
        <Text fontSize={16} color={theme.muted}>Pair this phone with a computer running Agent Viewer to read sessions, answer approvals and send messages.</Text>
        <Button label="Pair a computer" tone="primary" onPress={() => navigation.push('Machines')} />
      </View>
    )
  }
  const problem = connectionText(live, machine.name) ?? (list.error ? `Sessions could not be loaded. ${list.error}` : null)
  return (
    <View layout={{ flex: 1, paddingTop: insets.top }} style={{ background: theme.screen }}>
      <View layout={{ flexDirection: 'row', gap: 10, padding: 12 }}>
        <Button label={machine.name} grow onPress={() => navigation.push('Machines')} />
        {machine.scope === 'full' ? <Button label="New" tone="primary" onPress={() => navigation.push('NewSession')} /> : null}
      </View>
      {problem ? <Notice text={problem} tone={live.connection === 'refused' ? 'bad' : 'warn'} /> : null}
      {!list.sessions && !list.error ? <Notice text="Loading sessions…" /> : null}
      {list.sessions?.length === 0 ? <Notice text="No sessions on this computer yet." /> : null}
      <List
        dataSource={rows} renderers={renderers} estimatedItemSize={84} layout={{ flex: 1 }}
        contentPadding={{ bottom: insets.bottom + 16 }}
        refreshControl={{ refreshing: list.loading && list.sessions !== null, onRefresh: () => { void refreshSessions() }, tintColor: theme.muted }}
      />
    </View>
  )
}
