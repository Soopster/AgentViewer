import { GestureRecognizerState, LongPressGestureRecognizer, TapGestureRecognizer, View, type ViewProps } from 'nitro-ui-renderer'
import type { ControlRole } from 'app-appplatform'
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { phone } from '../state/phone'
import { Icon, type IconName } from './Icon'
import { Text } from './Text'
import { useTheme } from './theme'

export type Control = {
  onPress: () => void
  /** After half a second, in place of the press. */
  onHold?: (() => void) | undefined
  disabled?: boolean
  /** What VoiceOver says. Left out, it reads the text inside; an icon alone always needs one. */
  label?: string | undefined
  value?: string | undefined
  role?: ControlRole
  selected?: boolean
}
type NativeView = Parameters<NonNullable<typeof phone>['describeView']>[0]

/** The recognizers are native and live as long as the view, so they read the newest handlers from here. */
export function useControl({ onPress, onHold, disabled = false, label = '', value = '', role = 'button', selected = false }: Control) {
  const latest = useRef({ onPress, onHold, disabled })
  useLayoutEffect(() => {
    latest.current = { onPress, onHold, disabled }
  })
  const view = useRef<NativeView | null>(null)
  useLayoutEffect(() => {
    if (view.current) phone?.describeView(view.current, label, value, role, selected, disabled)
  }, [label, value, role, selected, disabled])
  const holds = onHold !== undefined
  const gestureRecognizers = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => {
      if (!latest.current.disabled) latest.current.onPress()
    }
    if (!holds) return [tap]
    const hold = new LongPressGestureRecognizer()
    hold.onLongPress = (recognizer) => {
      if (recognizer.state !== GestureRecognizerState.Began || latest.current.disabled) return
      phone?.haptic('light')
      latest.current.onHold?.()
    }
    return [tap, hold]
  }, [holds])
  const ref = useMemo(
    () => (next: NativeView | null) => {
      view.current = next
    },
    [],
  )
  return { gestureRecognizers, ref }
}

export function Pressable({
  onPress,
  onHold,
  disabled,
  label,
  value,
  role,
  selected,
  children,
  ...props
}: Omit<ViewProps, 'gestureRecognizers' | 'ref'> & Control & { children?: ReactNode }) {
  const control = useControl({ onPress, onHold, label, value, ...(disabled ? { disabled } : {}), ...(role ? { role } : {}), ...(selected ? { selected } : {}) })
  return (
    <View {...props} {...(control as object)}>
      {children}
    </View>
  )
}

export function Button({
  label,
  onPress,
  tone = 'plain',
  disabled = false,
  grow = false,
  icon,
  selected = false,
}: {
  icon?: IconName
  label: string
  onPress: () => void
  tone?: 'primary' | 'plain' | 'danger'
  disabled?: boolean
  grow?: boolean
  selected?: boolean
}) {
  const theme = useTheme()
  const background = tone === 'primary' ? theme.primary : theme.raised
  const color = tone === 'primary' ? theme.onPrimary : tone === 'danger' ? theme.bad : theme.text
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      selected={selected}
      label={label}
      layout={{
        minHeight: 48,
        paddingHorizontal: 20,
        paddingVertical: 10,
        flexDirection: 'row',
        gap: 10,
        justifyContent: 'center',
        alignItems: 'center',
        ...(grow ? { flexGrow: 1 } : {}),
      }}
      style={{ background, cornerRadius: 24, opacity: disabled ? 0.45 : 1 }}
    >
      {selected ? <Icon name="check" size={18} color={color} /> : icon ? <Icon name={icon} size={20} color={color} /> : null}
      <Text fontSize={17} fontWeight="semibold" color={color} textAlign="center" layout={{ flexShrink: 1 }}>
        {label}
      </Text>
    </Pressable>
  )
}
