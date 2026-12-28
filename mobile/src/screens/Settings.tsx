import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, View } from 'nitro-ui-renderer'
import type { Machine } from '../api/pairing'
import type { Routes } from '../routes'
import { activity } from '../state/activity'
import { machines } from '../state/machines'
import { useStore } from '../state/store'
import { Group, GroupRow } from '../ui/Group'
import { Header } from '../ui/Header'

const CONNECTION = { connecting: 'Connecting…', live: 'Connected', offline: 'Reconnecting…', refused: 'Pair again' } as const

export function Settings({ machine, bottom }: { machine: Machine; bottom: number }) {
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const { list } = useStore(machines)
  const { connection } = useStore(activity)
  return (
    <View layout={{ flex: 1 }}>
      <Header title="Settings" />
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ paddingBottom: bottom }}>
          <Group title="Connections">
            <GroupRow icon="computer" label="Computers" value={String(list.length)} onPress={() => navigation.push('Machines')} />
            <GroupRow icon="link" label="Pair a computer" onPress={() => navigation.push('Machines', { pairing: true })} />
          </Group>
          <Group title={machine.name}>
            <GroupRow icon="terminal" label="Status" value={CONNECTION[connection]} />
            <GroupRow icon="lock" label="Access" value={machine.scope === 'full' ? 'Full control' : 'Read-only'} />
          </Group>
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
