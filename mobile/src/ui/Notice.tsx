import { View } from 'nitro-ui-renderer'
import type { Activity } from '../state/activity'
import { Text } from './Text'
import { useTheme } from './theme'

export function Notice({ text, tone = 'muted' }: { text: string; tone?: 'muted' | 'warn' | 'bad' }) {
  const theme = useTheme()
  return (
    <View
      layout={{ marginHorizontal: 14, marginVertical: 6, paddingHorizontal: 16, paddingVertical: 12, borderWidth: 1 }}
      style={{ background: theme.screen, borderColor: tone === 'muted' ? theme.border : theme[tone], cornerRadius: 18 }}
    >
      <Text fontSize={14} color={theme[tone]}>
        {text}
      </Text>
    </View>
  )
}

export function connectionText(state: Pick<Activity, 'connection' | 'error'>, name: string): string | null {
  if (state.connection === 'refused') return `${name} refused this phone${state.error ? `: ${state.error}` : ''}. Pair it again.`
  if (state.connection === 'offline') return `Cannot reach ${name}. Trying again… ${state.error ?? ''}`.trim()
  return null
}
