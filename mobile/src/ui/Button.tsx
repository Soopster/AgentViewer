import { TapGestureRecognizer, Text, View, type ViewProps } from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { useTheme } from './theme'

export function Pressable({ onPress, disabled = false, children, ...props }: Omit<ViewProps, 'gestureRecognizers'> & { onPress: () => void; disabled?: boolean; children?: ReactNode }) {
  // The recognizer is native and lives as long as the view, so it reads the newest handler from here.
  const latest = useRef({ onPress, disabled })
  useLayoutEffect(() => { latest.current = { onPress, disabled } })
  const recognizers = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => { if (!latest.current.disabled) latest.current.onPress() }
    return [tap]
  }, [])
  return <View {...props} gestureRecognizers={recognizers}>{children}</View>
}

export function Button({ label, onPress, tone = 'plain', disabled = false, grow = false }: {
  label: string; onPress: () => void; tone?: 'primary' | 'plain' | 'danger'; disabled?: boolean; grow?: boolean
}) {
  const theme = useTheme()
  const background = tone === 'primary' ? theme.accent : theme.raised
  const color = tone === 'primary' ? theme.onAccent : tone === 'danger' ? theme.bad : theme.text
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      layout={{ minHeight: 44, paddingHorizontal: 18, justifyContent: 'center', alignItems: 'center', ...(grow ? { flexGrow: 1 } : {}) }}
      style={{ background, cornerRadius: 12, opacity: disabled ? 0.45 : 1 }}
    >
      <Text fontSize={16} fontWeight="semibold" color={color} numberOfLines={1} iosRenderer="core-text">{label}</Text>
    </Pressable>
  )
}
