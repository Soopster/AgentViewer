import { Platform } from 'nitro-ui-core'
import {
  createBottomTabNavigator,
  useNavigation,
  useSplitView,
  type SplitNavigationProp,
  type TabBarIcon,
  type TabBarImage,
  type TabBarSymbol,
} from 'nitro-ui-navigation'
import { Image, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useEffect, type ReactNode } from 'react'
import type { Machine } from '../api/pairing'
import bell from '../assets/icons/bell.svg'
import chat from '../assets/icons/chat.svg'
import pull from '../assets/icons/pull.svg'
import gear from '../assets/icons/settings.svg'
import usage from '../assets/icons/usage.svg'
import logo from '../assets/logo.png'
import type { Routes } from '../routes'
import { activity, sessionList } from '../state/activity'
import { askedSearch, findSession, openedAlert, openedPlace } from '../state/alerts'
import { activeMachine, machines, offeredLink } from '../state/machines'
import { useSettings } from '../state/settings'
import { useStore } from '../state/store'
import { Button, Pressable } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Screen } from '../ui/Screen'
import { Text } from '../ui/Text'
import { useTheme } from '../ui/theme'
import { PullRequests } from './PullRequests'
import { Sessions } from './Sessions'
import { Settings } from './Settings'
import { Usage } from './Usage'

type Tabs = { sessions: undefined; activity: undefined; pulls: undefined; usage: undefined; settings: undefined }
const Tab = createBottomTabNavigator<Tabs>()
/** The system's symbols, which its tab bar scales and aligns. Android draws ours. */
const symbol = (sfSymbol: TabBarSymbol['sfSymbol'], image: TabBarImage): TabBarIcon => (Platform.OS === 'ios' ? { sfSymbol } : image)

/** Opens the session of a tapped alert once this computer's list is here. */
function AlertOpener() {
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const alert = useStore(openedAlert)
  const { machine, sessions } = useStore(sessionList)
  useEffect(() => {
    if (!alert || machine !== alert.machine || !sessions) return
    openedAlert.set(null)
    const session = findSession(alert.key)
    if (session) navigation.showDetail('Conversation', { machine: alert.machine, session })
  }, [alert, machine, sessions, navigation])
  const opened = useStore(openedPlace)
  const { isCollapsed } = useSplitView()
  useEffect(() => {
    if (!opened) return
    if (opened.place === 'new') {
      openedPlace.set(null)
      navigation.showDetail('NewSession')
      return
    }
    // A conversation covers the tabs here. The tabs then go to the right one: see TabPage.
    if (isCollapsed && navigation.canGoBack()) navigation.popToTop()
  }, [opened, isCollapsed, navigation])
  return null
}

/** A tab's content for the computer in use, clear of the tab bar. */
function TabPage({ compose = false, children }: { compose?: boolean; children: (machine: Machine, bottom: number) => ReactNode }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const machine = activeMachine(useStore(machines))
  const opened = useStore(openedPlace)
  useEffect(() => {
    if (!opened || opened.place === 'new') return
    openedPlace.set(null)
    if (opened.search !== undefined) askedSearch.set(opened.search)
    ;(navigation as unknown as { navigate: (tab: string) => void }).navigate(opened.place)
  }, [opened, navigation])
  if (!machine) return null
  const canCompose = compose && machine.scope === 'full'
  return (
    <Screen>
      {children(machine, insets.bottom + (canCompose ? 84 : 16))}
      {canCompose ? (
        <Pressable
          label="New session"
          onPress={() => navigation.showDetail('NewSession')}
          layout={{
            position: 'absolute',
            right: insets.right + 20,
            bottom: insets.bottom + 14,
            width: 56,
            height: 56,
            alignItems: 'center',
            justifyContent: 'center',
          }}
          style={{ background: theme.primary, cornerRadius: 28 }}
        >
          <Icon name="compose" size={24} color={theme.onPrimary} />
        </Pressable>
      ) : null}
    </Screen>
  )
}
const SessionsTab = () => <TabPage compose>{(machine, bottom) => <Sessions key={machine.id} machine={machine} bottom={bottom} />}</TabPage>
const ActivityTab = () => <TabPage compose>{(machine, bottom) => <Sessions key={machine.id} machine={machine} only bottom={bottom} />}</TabPage>
const PullsTab = () => <TabPage>{(machine, bottom) => <PullRequests key={machine.id} machine={machine} bottom={bottom} />}</TabPage>
const UsageTab = () => <TabPage>{(machine, bottom) => <Usage key={machine.id} machine={machine} bottom={bottom} />}</TabPage>
const SettingsTab = () => <TabPage>{(machine, bottom) => <Settings machine={machine} bottom={bottom} />}</TabPage>

/** Beside the list until something is opened from it. */
export function NothingOpen() {
  const theme = useTheme()
  return (
    <Screen>
      <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32 }}>
        <Icon name="messages" size={36} color={theme.faint} />
        <Text fontSize={17} color={theme.muted} textAlign="center">
          Choose a session to read it here.
        </Text>
      </View>
    </Screen>
  )
}

export function Home() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const machine = activeMachine(useStore(machines))
  const offered = useStore(offeredLink)
  const { running } = useStore(activity)
  const { showActivity, showPulls, showUsage, startTab } = useSettings()
  // The Computers screen asks before it spends the link.
  useEffect(() => {
    if (offered) navigation.showDetail('Machines')
  }, [offered, navigation])

  if (!machine) {
    return (
      <View layout={{ flex: 1, paddingHorizontal: 24, paddingTop: insets.top, paddingBottom: insets.bottom + 20 }} style={{ background: theme.screen }}>
        <View layout={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <Image image={logo} resizeMode="contain" layout={{ width: 132, height: 132, marginBottom: 14 }} />
          <Text heading fontSize={34} fontWeight="bold" color={theme.text} textAlign="center">
            Your agents, anywhere.
          </Text>
          <Text fontSize={17} color={theme.muted} textAlign="center" layout={{ paddingHorizontal: 12 }}>
            Read sessions, answer approvals and send messages to the agents on your computer.
          </Text>
        </View>
        <Button label="Pair a computer" tone="primary" onPress={() => navigation.showDetail('Machines', { pairing: true })} />
      </View>
    )
  }

  const waiting = [...(running?.values() ?? [])].filter((asks) => asks.length > 0).length
  const shown = { sessions: true, activity: showActivity, pulls: showPulls, usage: showUsage }
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <AlertOpener />
      <Tab.Navigator initialRouteName={shown[startTab] ? startTab : 'sessions'}>
        <Tab.Screen name="sessions" component={SessionsTab} options={{ title: 'Sessions', tabBarIcon: symbol('bubble.left.and.bubble.right.fill', chat) }} />
        {showActivity ? (
          <Tab.Screen
            name="activity"
            component={ActivityTab}
            options={{ title: 'Activity', tabBarIcon: symbol('bell.fill', bell), ...(waiting ? { tabBarBadge: waiting } : {}) }}
          />
        ) : null}
        {showPulls ? <Tab.Screen name="pulls" component={PullsTab} options={{ title: 'PRs', tabBarIcon: symbol('arrow.triangle.pull', pull) }} /> : null}
        {showUsage ? <Tab.Screen name="usage" component={UsageTab} options={{ title: 'Usage', tabBarIcon: symbol('chart.bar.fill', usage) }} /> : null}
        <Tab.Screen name="settings" component={SettingsTab} options={{ title: 'Settings', tabBarIcon: symbol('gearshape.fill', gear) }} />
      </Tab.Navigator>
    </View>
  )
}
