import { Linking } from 'nitro-links'
import { useNavigation, type SplitNavigationProp } from 'nitro-ui-navigation'
import { List, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { pathBasename } from '../../../lib/projectPaths'
import type { Machine } from '../api/pairing'
import type { Routes } from '../routes'
import { sessionList } from '../state/activity'
import { clientFor } from '../state/machines'
import { useStore } from '../state/store'
import { useRemote } from '../state/useRemote'
import { Pressable } from '../ui/Button'
import { Chip } from '../ui/Glass'
import { Header } from '../ui/Header'
import { Icon } from '../ui/Icon'
import { ago } from '../ui/labels'
import { Notice } from '../ui/Notice'
import { ChoiceSheet } from '../ui/Sheet'
import { Text } from '../ui/Text'
import { useTheme } from '../ui/theme'
import { estimated, useRows } from '../ui/useRows'

/** The part of lib/github/types.ts's GithubInbox read here. Importing its type would type-check the server. */
type Item = {
  kind?: 'pr' | 'issue'
  repo: string
  number?: number
  title: string
  url: string
  isDraft?: boolean
  author?: string
  reason?: string
  updatedAt: string
}
type Inbox = {
  availability: { ok: true } | { ok: false; message: string }
  sections: Array<{ id: string; title: string; items: Item[] }>
  notifications: Item[]
}
type Rows = { title: { text: string; count: number }; item: { item: Item; machine: string; cwd: string } }

/** With no repository to stay in, the computer answers for the whole GitHub account. */
const EVERYWHERE = '/'

function ItemRow({ item, machine, cwd }: Rows['item']) {
  const theme = useTheme()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const open = () => {
    if (item.kind === 'pr' && item.number)
      navigation.showDetail('PullRequest', { machine, cwd, repo: item.repo, number: item.number, title: item.title, url: item.url })
    else if (item.url.startsWith('https://github.com/')) void Linking.openURL(item.url).catch(() => {})
  }
  return (
    <Pressable onPress={open} layout={{ minHeight: 64, paddingVertical: 10, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View layout={{ width: 28, alignItems: 'center' }}>
        <Icon name={item.kind === 'pr' ? 'pull' : item.kind === 'issue' ? 'alert' : 'bell'} size={19} color={item.isDraft ? theme.faint : theme.good} />
      </View>
      <View layout={{ flex: 1, gap: 3 }}>
        <Text fontSize={17} color={theme.text} numberOfLines={2}>
          {item.title}
        </Text>
        <Text fontSize={13} color={theme.muted} numberOfLines={1} iosRenderer="core-text">
          {[`${item.repo}${item.number ? ` #${item.number}` : ''}`, item.isDraft ? 'Draft' : '', item.author ?? item.reason?.replace(/_/g, ' ')]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
      <Text fontSize={14} color={theme.muted} numberOfLines={1} iosRenderer="core-text">
        {ago(Date.parse(item.updatedAt) || undefined)}
      </Text>
    </Pressable>
  )
}
function Title({ text, count }: { text: string; count: number }) {
  const theme = useTheme()
  return (
    <View layout={{ minHeight: 48, paddingVertical: 8, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Text heading fontSize={17} fontWeight="semibold" color={theme.text}>
        {text}
      </Text>
      <Text fontSize={15} color={theme.muted}>
        {String(count)}
      </Text>
    </View>
  )
}
const renderers: ListRenderers<Rows> = { title: ({ item }) => <Title {...item.data} />, item: ({ item }) => <ItemRow {...item.data} /> }

export function PullRequests({ machine, bottom }: { machine: Machine; bottom: number }) {
  const theme = useTheme()
  const { sessions } = useStore(sessionList)
  const [place, setPlace] = useState(EVERYWHERE)
  const [choosing, setChoosing] = useState(false)
  const { data, error, loading, reload } = useRemote<{ inbox: Inbox }>(clientFor(machine), `/api/github/inbox?cwd=${encodeURIComponent(place)}`)
  const projects = useMemo(
    () => [
      { id: EVERYWHERE, label: 'All repositories' },
      ...[...new Set((sessions ?? []).flatMap((session) => (session.cwd ? [session.cwd] : [])))]
        .slice(0, 40)
        .map((cwd) => ({ id: cwd, label: pathBasename(cwd) || cwd })),
    ],
    [sessions],
  )
  const inbox = data?.inbox
  const items = useMemo(() => {
    const rows: ListItem<Rows>[] = []
    for (const section of [...(inbox?.sections ?? []), { id: 'notifications', title: 'Notifications', items: inbox?.notifications ?? [] }]) {
      if (!section.items.length) continue
      rows.push({ type: 'title', key: section.id, data: { text: section.title, count: section.items.length } })
      section.items.forEach((item, index) =>
        rows.push({ type: 'item', key: `${section.id}:${item.url}:${index}`, data: { item, machine: machine.id, cwd: place } }),
      )
    }
    return rows
  }, [inbox, machine.id, place])
  const rows = useRows<Rows>(items, ['title', 'item'])
  const problem = error ? `GitHub could not be read. ${error}` : inbox && !inbox.availability.ok ? inbox.availability.message : null
  return (
    <View layout={{ flex: 1 }}>
      <Header title="Pull requests" />
      <View layout={{ paddingHorizontal: 16, paddingBottom: 6, flexDirection: 'row' }}>
        <Chip name="Repository" label={projects.find((project) => project.id === place)?.label ?? ''} onPress={() => setChoosing(true)} />
      </View>
      {problem ? <Notice text={problem} tone="warn" /> : null}
      {!inbox && loading ? <Notice text="Asking GitHub…" /> : null}
      {inbox?.availability.ok && !items.length ? (
        <Text fontSize={16} color={theme.muted} textAlign="center" layout={{ paddingHorizontal: 36, paddingTop: 60 }}>
          Nothing on GitHub needs you.
        </Text>
      ) : null}
      <List
        dataSource={rows}
        renderers={renderers}
        estimatedItemSize={estimated(64)}
        layout={{ flex: 1 }}
        contentPadding={{ top: 4, bottom }}
        refreshControl={{ refreshing: loading && inbox !== undefined, onRefresh: reload, tintColor: theme.muted }}
      />
      {choosing ? <ChoiceSheet title="Repository" choices={projects} chosen={place} onChoose={setPlace} onClose={() => setChoosing(false)} /> : null}
    </View>
  )
}
