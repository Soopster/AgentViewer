import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import { Image, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useEffect, useState } from 'react'
import logo from '../assets/logo.png'
import type { Routes } from '../routes'
import { activity, sessionList } from '../state/activity'
import { findSession, openedAlert } from '../state/alerts'
import { activeMachine, machines, offeredLink } from '../state/machines'
import { useSettings } from '../state/settings'
import { useStore } from '../state/store'
import { Button, Pressable } from '../ui/Button'
import { Glass, GlassButton } from '../ui/Glass'
import { Icon, type IconName } from '../ui/Icon'
import { useTheme } from '../ui/theme'
import { PullRequests } from './PullRequests'
import { Sessions } from './Sessions'
import { Settings } from './Settings'
import { Usage } from './Usage'

type Tab = 'sessions' | 'activity' | 'pulls' | 'usage' | 'settings'
const BAR = 64

/** Opens the session of a tapped alert once this computer's list is here. */
function AlertOpener() {
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const alert = useStore(openedAlert)
  const { machine, sessions } = useStore(sessionList)
  useEffect(() => {
    if (!alert || machine !== alert.machine || !sessions) return
    openedAlert.set(null)
    const session = findSession(alert.key)
    if (session) navigation.push('Conversation', { machine: alert.machine, session })
  }, [alert, machine, sessions, navigation])
  return null
}

export function Home() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const machine = activeMachine(useStore(machines))
  const offered = useStore(offeredLink)
  const { running } = useStore(activity)
  const settings = useSettings()
  const tabs: Array<{ id: Tab; icon: IconName }> = [
    { id: 'sessions', icon: 'chat' },
    ...(settings.showActivity ? [{ id: 'activity', icon: 'bell' } as const] : []),
    ...(settings.showPulls ? [{ id: 'pulls', icon: 'pull' } as const] : []),
    ...(settings.showUsage ? [{ id: 'usage', icon: 'usage' } as const] : []),
    { id: 'settings', icon: 'settings' },
  ]
  const [wanted, setTab] = useState<Tab>(settings.startTab)
  const tab = tabs.some(({ id }) => id === wanted) ? wanted : 'sessions'
  const tabWidth = tabs.length > 4 ? 55 : 66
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
      <AlertOpener />
      {tab === 'settings' ? <Settings machine={machine} bottom={bottom} />
        : tab === 'pulls' ? <PullRequests key={machine.id} machine={machine} bottom={bottom} />
        : tab === 'usage' ? <Usage key={machine.id} machine={machine} bottom={bottom} />
        : <Sessions key={`${machine.id}:${tab}`} machine={machine} only={tab === 'activity'} bottom={bottom} />}
      <View layout={{ position: 'absolute', left: 0, right: 0, bottom: barBottom, flexDirection: 'row', justifyContent: 'center', gap: 12 }}>
        <Glass cornerRadius={BAR / 2} layout={{ height: BAR, padding: 5, flexDirection: 'row' }}>
          {tabs.map(({ id, icon }) => (
            <Pressable key={id} onPress={() => setTab(id)} layout={{ width: tabWidth, height: BAR - 10, alignItems: 'center', justifyContent: 'center' }} style={{ background: tab === id ? theme.raised : '#00000000', cornerRadius: (BAR - 10) / 2 }}>
              <Icon name={icon} size={24} color={tab === id ? theme.accent : theme.text} />
              {id === 'activity' && waiting ? <View layout={{ position: 'absolute', top: 13, right: tabWidth / 2 - 14, width: 10, height: 10 }} style={{ background: theme.warn, cornerRadius: 5 }} /> : null}
            </Pressable>
          ))}
        </Glass>
        {machine.scope === 'full' ? <GlassButton icon="compose" size={BAR} iconSize={25} onPress={() => navigation.push('NewSession')} /> : null}
      </View>
    </View>
  )
}
