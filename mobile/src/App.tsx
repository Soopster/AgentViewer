import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { useEffect } from 'react'
import { Machines } from './screens/Machines'
import { NewSession } from './screens/NewSession'
import { Conversation } from './screens/Conversation'
import { Sessions } from './screens/Sessions'
import type { Routes } from './routes'
import { sessionTitle } from './ui/labels'
import { startActivity } from './state/activity'

const Stack = createStackNavigator<Routes>()

export function App() {
  useEffect(() => startActivity(), [])
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Sessions">
        <Stack.Screen name="Sessions" component={Sessions} options={{ title: 'Sessions' }} />
        <Stack.Screen name="Conversation" component={Conversation} options={({ route }) => ({ title: sessionTitle(route.params.session) })} />
        <Stack.Screen name="NewSession" component={NewSession} options={{ title: 'New session' }} />
        <Stack.Screen name="Machines" component={Machines} options={{ title: 'Computers' }} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}
