import { useNavigation, type SplitNavigationProp } from 'nitro-ui-navigation'
import { List, useSafeAreaInsets, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '../../../lib/types'
import { createSession } from '../api/session'
import type { Routes } from '../routes'
import { sessionList } from '../state/activity'
import { activeMachine, clientFor, machines } from '../state/machines'
import { useSettings } from '../state/settings'
import { useStore } from '../state/store'
import { Pressable } from '../ui/Button'
import { Header } from '../ui/Header'
import { Icon, providerIcon } from '../ui/Icon'
import { agentId, sessionPlace } from '../ui/labels'
import { Notice } from '../ui/Notice'
import { Screen } from '../ui/Screen'
import { Text } from '../ui/Text'
import { useTheme } from '../ui/theme'
import { estimated, useRows } from '../ui/useRows'

type Choice = { from: Session; start: (from: Session) => void }
type Rows = { choice: Choice }

function Item({ choice }: { choice: Choice }) {
  const theme = useTheme()
  return (
    <Pressable
      onPress={() => choice.start(choice.from)}
      layout={{
        minHeight: 68,
        paddingVertical: 10,
        marginHorizontal: 16,
        marginBottom: 8,
        paddingHorizontal: 18,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
      }}
      style={{ background: theme.card, cornerRadius: 22 }}
    >
      <Icon name={providerIcon(choice.from.provider)} size={22} color={theme.text} />
      <View layout={{ flex: 1, gap: 2 }}>
        <Text fontSize={16} fontWeight="semibold" color={theme.text} numberOfLines={1} iosRenderer="core-text">
          {sessionPlace(choice.from)}
        </Text>
        <Text fontSize={13} color={theme.muted} numberOfLines={1} iosRenderer="core-text">
          {choice.from.cwd ?? ''}
        </Text>
      </View>
      <Icon name="right" size={16} color={theme.faint} />
    </Pressable>
  )
}
const renderers: ListRenderers<Rows> = { choice: ({ item }) => <Item choice={item.data} /> }

/** Offers each agent and folder already used together, which are known to work on that computer. */
export function NewSession() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const machine = activeMachine(useStore(machines))
  const { sessions } = useStore(sessionList)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { hiddenAgents, reuseLastFolder } = useSettings()
  const reused = useRef(false)

  const items = useMemo(() => {
    const start = (from: Session) => {
      if (!machine) return
      setError(null)
      setBusy(true)
      createSession(clientFor(machine), from)
        .then((session) => navigation.replace('Conversation', { machine: machine.id, session }))
        .catch((reason: unknown) => {
          setBusy(false)
          setError(reason instanceof Error ? reason.message : String(reason))
        })
    }
    const seen = new Map<string, ListItem<Rows>>()
    for (const from of sessions ?? []) {
      if (!from.cwd || from.parentSessionId || hiddenAgents.includes(agentId(from))) continue
      const key = `${from.provider}:${from.providerInstanceId ?? ''}:${from.cwd}`
      if (!seen.has(key)) seen.set(key, { type: 'choice', key, data: { from, start } })
    }
    return busy ? [] : [...seen.values()].slice(0, 40)
  }, [sessions, machine, navigation, busy, hiddenAgents])
  // Tried once: when it fails, the list is there to choose from.
  useEffect(() => {
    const first = items[0]
    if (!reuseLastFolder || reused.current || !first) return
    reused.current = true
    first.data.start(first.data.from)
  }, [items, reuseLastFolder])
  const rows = useRows<Rows>(items, ['choice'])
  return (
    <Screen>
      <Header title="New session" detail="Choose an agent and a folder" onBack={() => navigation.goBack()} />
      {error ? <Notice text={error} tone="bad" /> : null}
      {busy ? <Notice text="Starting…" /> : null}
      <List
        dataSource={rows}
        renderers={renderers}
        estimatedItemSize={estimated(76)}
        layout={{ flex: 1 }}
        contentPadding={{ top: 8, bottom: insets.bottom + 16 }}
      />
    </Screen>
  )
}
