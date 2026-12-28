import { TapGestureRecognizer, Text, View, type ViewProps } from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { Icon, type IconName } from './Icon'
import { useTheme } from './theme'

/** The recognizer is native and lives as long as the view, so it reads the newest handler from here. */
export function useTap(onPress: () => void, disabled = false): TapGestureRecognizer[] {
  const latest = useRef({ onPress, disabled })
  useLayoutEffect(() => { latest.current = { onPress, disabled } })
  return useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => { if (!latest.current.disabled) latest.current.onPress() }
    return [tap]
  }, [])
}

export function Pressable({ onPress, disabled = false, children, ...props }: Omit<ViewProps, 'gestureRecognizers'> & { onPress: () => void; disabled?: boolean; children?: ReactNode }) {
  return <View {...props} gestureRecognizers={useTap(onPress, disabled)}>{children}</View>
}

export function Button({ label, onPress, tone = 'plain', disabled = false, grow = false, icon }: {
  icon?: IconName; label: string; onPress: () => void; tone?: 'primary' | 'plain' | 'danger'; disabled?: boolean; grow?: boolean
}) {
  const theme = useTheme()
  const background = tone === 'primary' ? theme.primary : theme.raised
  const color = tone === 'primary' ? theme.onPrimary : tone === 'danger' ? theme.bad : theme.text
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      layout={{ minHeight: 48, paddingHorizontal: 20, flexDirection: 'row', gap: 10, justifyContent: 'center', alignItems: 'center', ...(grow ? { flexGrow: 1 } : {}) }}
      style={{ background, cornerRadius: 24, opacity: disabled ? 0.45 : 1 }}
    >
      {icon ? <Icon name={icon} size={20} color={color} /> : null}
      <Text fontSize={16} fontWeight="semibold" color={color} numberOfLines={1} iosRenderer="core-text">{label}</Text>
    </Pressable>
  )
}
