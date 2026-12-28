import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { useEffect } from 'react'
import type { Routes } from './routes'
import { Changes } from './screens/Changes'
import { Conversation } from './screens/Conversation'
import { Home } from './screens/Home'
import { Machines } from './screens/Machines'
import { NewSession } from './screens/NewSession'
import { PullRequest } from './screens/PullRequest'
import { NewSchedule } from './screens/Schedules'
import { SettingsPage } from './screens/SettingsPages'
import { startActivity } from './state/activity'
import { startAlerts } from './state/alerts'
import { startQueue } from './state/queue'
import { applyScheme } from './state/settings'

const Stack = createStackNavigator<Routes>()

/** Every screen draws its own header, so the native bar is off. */
export function App() {
  useEffect(() => {
    applyScheme()
    const stops = [startAlerts(), startQueue(), startActivity()]
    return () => { for (const stop of stops) stop() }
  }, [])
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Home" screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="Conversation" component={Conversation} />
        <Stack.Screen name="NewSession" component={NewSession} />
        <Stack.Screen name="Machines" component={Machines} />
        <Stack.Screen name="SettingsPage" component={SettingsPage} />
        <Stack.Screen name="Changes" component={Changes} />
        <Stack.Screen name="PullRequest" component={PullRequest} />
        <Stack.Screen name="NewSchedule" component={NewSchedule} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}
