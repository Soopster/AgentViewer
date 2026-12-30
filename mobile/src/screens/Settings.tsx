import { useNavigation, type SplitNavigationProp } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, View } from 'nitro-ui-renderer'
import { useState } from 'react'
import type { Machine } from '../api/pairing'
import type { Routes } from '../routes'
import { activity } from '../state/activity'
import { machines } from '../state/machines'
import { phone } from '../state/phone'
import { useStore } from '../state/store'
import { GlassButton } from '../ui/Glass'
import { Group, GroupRow } from '../ui/Group'
import { Header } from '../ui/Header'
import type { IconName } from '../ui/Icon'
import { Text, TextInput } from '../ui/Text'
import { useTheme } from '../ui/theme'

const CONNECTION = { connecting: 'Connecting…', live: 'Connected', offline: 'Reconnecting…', refused: 'Pair again' } as const
/** `words` are what else a person might search for. */
type Row = { icon: IconName; label: string; words: string; value?: string; onPress?: () => void }

export function Settings({ machine, bottom }: { machine: Machine; bottom: number }) {
  const theme = useTheme()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const { list } = useStore(machines)
  const { connection } = useStore(activity)
  const [query, setQuery] = useState<string | null>(null)
  const open = (page: Routes['SettingsPage']['page']) => () => navigation.showDetail('SettingsPage', { page })
  const groups: Array<{ title?: string; rows: Row[] }> = [
    {
      title: 'Connections',
      rows: [
        {
          icon: 'computer',
          label: 'Computers',
          words: 'environments machines remove',
          value: String(list.length),
          onPress: () => navigation.showDetail('Machines'),
        },
        { icon: 'link', label: 'Pair a computer', words: 'scan qr code add', onPress: () => navigation.showDetail('Machines', { pairing: true }) },
        ...(phone ? [{ icon: 'bell' as const, label: 'Notifications', words: 'alerts approvals finished', onPress: open('notifications') }] : []),
      ],
    },
    {
      title: 'Look',
      rows: [
        { icon: 'palette', label: 'Appearance', words: 'theme dark light color scheme text size font', onPress: open('appearance') },
        { icon: 'views', label: 'Views', words: 'view claude codex stream transcript my default style layout', onPress: open('views') },
        { icon: 'rows', label: 'Session rows', words: 'thread list icon time folder second line', onPress: open('rows') },
        { icon: 'tabs', label: 'Navigation tabs', words: 'activity pull requests usage start', onPress: open('tabs') },
      ],
    },
    {
      title: 'Use',
      rows: [
        { icon: 'general', label: 'General', words: 'awake screen new last folder reset', onPress: open('general') },
        { icon: 'messages', label: 'Chat', words: 'queue steer last message tool calls photos resize vibrate haptics', onPress: open('chat') },
        { icon: 'keyboard', label: 'Keyboard', words: 'return enter send hide', onPress: open('keyboard') },
        ...(phone
          ? [
              { icon: 'mic' as const, label: 'Voice', words: 'dictation microphone transcribe language speech', onPress: open('voice') },
              { icon: 'speaker' as const, label: 'Siri', words: 'shortcuts ask say phrases action button', onPress: open('siri') },
            ]
          : []),
      ],
    },
    {
      title: 'Agents',
      rows: [
        { icon: 'agents', label: 'Providers', words: 'claude codex opencode copilot pi hide', onPress: open('providers') },
        { icon: 'threads', label: 'Sessions', words: 'threads group project earlier working first order', onPress: open('sessions') },
        { icon: 'clock', label: 'Scheduled tasks', words: 'schedules cron repeat daily', onPress: open('schedules') },
      ],
    },
    {
      title: machine.name,
      rows: [
        { icon: 'terminal', label: 'Status', words: 'connection', value: CONNECTION[connection] },
        { icon: 'lock', label: 'Access', words: 'permission read-only', value: machine.scope === 'full' ? 'Full control' : 'Read-only' },
      ],
    },
  ]
  const words = (query ?? '').trim().toLowerCase()
  const shown = groups
    .map((group) => ({ ...group, rows: group.rows.filter((row) => `${row.label} ${row.words}`.toLowerCase().includes(words)) }))
    .filter((group) => group.rows.length)
  return (
    <View layout={{ flex: 1 }}>
      <Header title="Settings">
        <GlassButton
          icon={query === null ? 'search' : 'close'}
          label={query === null ? 'Search settings' : 'Close search'}
          onPress={() => setQuery(query === null ? '' : null)}
        />
      </Header>
      {query === null ? null : (
        <TextInput
          placeholder="Search settings"
          onTextChanged={(change) => setQuery(change.text)}
          layout={{ height: 46, marginHorizontal: 16, marginBottom: 4, paddingHorizontal: 18 }}
          style={{ background: theme.card, cornerRadius: 23 }}
        />
      )}
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ flexShrink: 0, paddingBottom: bottom }}>
          {shown.map((group, index) => (
            <Group key={group.title ?? index} {...(group.title ? { title: group.title } : {})}>
              {group.rows.map(({ words: _, ...row }) => (
                <GroupRow key={row.label} {...row} />
              ))}
            </Group>
          ))}
          {shown.length ? null : (
            <Text fontSize={16} color={theme.muted} textAlign="center" layout={{ paddingTop: 60 }}>
              No setting matches.
            </Text>
          )}
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
