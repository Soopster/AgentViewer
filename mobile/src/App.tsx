import { createSplitNavigator, createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { useEffect } from 'react'
import { sessionKey } from './api/session'
import type { Routes, SheetRoutes } from './routes'
import { Changes } from './screens/Changes'
import { Conversation } from './screens/Conversation'
import { Home, NothingOpen } from './screens/Home'
import { Machines } from './screens/Machines'
import { NewSession } from './screens/NewSession'
import { PullRequest } from './screens/PullRequest'
import { NewSchedule } from './screens/Schedules'
import { SettingsPage } from './screens/SettingsPages'
import { startActivity } from './state/activity'
import { startAlerts } from './state/alerts'
import { startDiscovery } from './state/discovery'
import { startQueue } from './state/queue'
import { machines } from './state/machines'
import { panelWidth } from './state/openSession'
import { applyScheme } from './state/settings'
import { useStore } from './state/store'
import { SheetScreen } from './ui/Sheet'

const Split = createSplitNavigator<Routes>()
const Stack = createStackNavigator<{ Main: undefined } & Pick<SheetRoutes, 'Sheet'>>()

/**
 * The tabs, and beside them what was opened from them. Where both do not fit, as on most phones and the
 * outside of an iPhone Duo, it is one stack. Every screen draws its own header, so the native bar is off.
 */
function Main() {
  const paired = useStore(machines).list.length > 0
  return (
    <Split.Navigator collapsed={!paired} displayMode="sidebarBesideDetail" inspectorWidth={useStore(panelWidth)} showsSidebarToggle={false} placeholder={<NothingOpen />} screenOptions={{ headerShown: false }}>
      <Split.Screen name="Home" component={Home} />
      <Split.Screen name="Conversation" component={Conversation} getId={({ params }) => `${params.machine} ${sessionKey(params.session)}`} />
      <Split.Screen name="NewSession" component={NewSession} />
      <Split.Screen name="Machines" component={Machines} />
      <Split.Screen name="SettingsPage" component={SettingsPage} />
      <Split.Screen name="Changes" component={Changes} />
      <Split.Screen name="PullRequest" component={PullRequest} />
      <Split.Screen name="NewSchedule" component={NewSchedule} />
    </Split.Navigator>
  )
}

export function Screens() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Main" component={Main} />
      <Stack.Screen name="Sheet" component={SheetScreen} options={({ route }) => ({ presentation: 'modal', sheetGrabberVisible: true, sheetAllowedDetents: route.params.detents })} />
    </Stack.Navigator>
  )
}

export function App() {
  useEffect(() => {
    applyScheme()
    const stops = [startAlerts(), startQueue(), startActivity(), startDiscovery()]
    return () => { for (const stop of stops) stop() }
  }, [])
  return (
    <NavigationContainer>
      <Screens />
    </NavigationContainer>
  )
}
