import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import { Image, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useEffect, useState } from 'react'
import logo from '../assets/logo.png'
import type { Routes } from '../routes'
import { activity } from '../state/activity'
import { activeMachine, machines, offeredLink } from '../state/machines'
import { useStore } from '../state/store'
import { Button, Pressable } from '../ui/Button'
import { Glass, GlassButton } from '../ui/Glass'
import { Icon, type IconName } from '../ui/Icon'
import { useTheme } from '../ui/theme'
import { Sessions } from './Sessions'
import { Settings } from './Settings'

type Tab = 'sessions' | 'activity' | 'settings'
const TABS: ReadonlyArray<{ id: Tab; icon: IconName }> = [{ id: 'sessions', icon: 'chat' }, { id: 'activity', icon: 'bell' }, { id: 'settings', icon: 'settings' }]
const BAR = 64

export function Home() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const machine = activeMachine(useStore(machines))
  const offered = useStore(offeredLink)
  const { running } = useStore(activity)
  const [tab, setTab] = useState<Tab>('sessions')
  // The Computers screen asks before it spends the link.
  useEffect(() => { if (offered) navigation.navigate('Machines') }, [offered, navigation])

  if (!machine) {
    return (
      <View layout={{ flex: 1, paddingHorizontal: 24, paddingTop: insets.top, paddingBottom: insets.bottom + 20 }} style={{ background: theme.screen }}>
        <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <Image image={logo} resizeMode="contain" layout={{ width: 132, height: 132, marginBottom: 14 }} />
          <Text fontSize={34} fontWeight="bold" color={theme.text} textAlign="center">Your agents, anywhere.</Text>
          <Text fontSize={17} color={theme.muted} textAlign="center" layout={{ paddingHorizontal: 12 }}>Read sessions, answer approvals and send messages to the agents on your computer.</Text>
        </View>
        <Button label="Pair a computer" tone="primary" onPress={() => navigation.push('Machines', { pairing: true })} />
      </View>
    )
  }

  const waiting = [...running?.values() ?? []].some(asks => asks.length > 0)
  const barBottom = Math.max(12, insets.bottom - 6)
  const bottom = barBottom + BAR + 16
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      {tab === 'settings' ? <Settings machine={machine} bottom={bottom} /> : <Sessions key={`${machine.id}:${tab}`} machine={machine} only={tab === 'activity'} bottom={bottom} />}
      <View layout={{ position: 'absolute', left: 0, right: 0, bottom: barBottom, flexDirection: 'row', justifyContent: 'center', gap: 12 }}>
        <Glass cornerRadius={BAR / 2} layout={{ height: BAR, padding: 5, flexDirection: 'row' }}>
          {TABS.map(({ id, icon }) => (
            <Pressable key={id} onPress={() => setTab(id)} layout={{ width: 68, height: BAR - 10, alignItems: 'center', justifyContent: 'center' }} style={{ background: tab === id ? theme.raised : '#00000000', cornerRadius: (BAR - 10) / 2 }}>
              <Icon name={icon} size={24} color={tab === id ? theme.accent : theme.text} />
              {id === 'activity' && waiting ? <View layout={{ position: 'absolute', top: 13, right: 20, width: 10, height: 10 }} style={{ background: theme.warn, cornerRadius: 5 }} /> : null}
            </Pressable>
          ))}
        </Glass>
        {machine.scope === 'full' ? <GlassButton icon="compose" size={BAR} iconSize={25} onPress={() => navigation.push('NewSession')} /> : null}
      </View>
    </View>
  )
}
