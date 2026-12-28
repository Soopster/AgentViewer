import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { useEffect } from 'react'
import type { Routes } from './routes'
import { Conversation } from './screens/Conversation'
import { Home } from './screens/Home'
import { Machines } from './screens/Machines'
import { NewSession } from './screens/NewSession'
import { startActivity } from './state/activity'

const Stack = createStackNavigator<Routes>()

/** Every screen draws its own header, so the native bar is off. */
export function App() {
  useEffect(() => startActivity(), [])
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Home" screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="Conversation" component={Conversation} />
        <Stack.Screen name="NewSession" component={NewSession} />
        <Stack.Screen name="Machines" component={Machines} />
      </Stack.Navigator>
    </NavigationContainer>
  )
}
