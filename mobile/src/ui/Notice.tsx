import { Text, View } from 'nitro-ui-renderer'
import type { Activity } from '../state/activity'
import { useTheme } from './theme'

export function Notice({ text, tone = 'muted' }: { text: string; tone?: 'muted' | 'warn' | 'bad' }) {
  const theme = useTheme()
  return (
    <View layout={{ paddingHorizontal: 16, paddingVertical: 10 }} style={{ background: theme.raised }}>
      <Text fontSize={14} color={theme[tone]}>{text}</Text>
    </View>
  )
}

export function connectionText(state: Pick<Activity, 'connection' | 'error'>, name: string): string | null {
  if (state.connection === 'refused') return `${name} refused this phone${state.error ? `: ${state.error}` : ''}. Pair it again.`
  if (state.connection === 'offline') return `Cannot reach ${name}. Trying again… ${state.error ?? ''}`.trim()
  return null
}
