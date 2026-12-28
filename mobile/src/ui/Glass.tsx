import { Platform } from 'nitro-ui-core'
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass'
import { Text, View, type ViewProps } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { useTap } from './Button'
import { Icon, type IconName } from './Icon'
import { useTheme } from './theme'

const glass = Platform.OS === 'ios' && isLiquidGlassSupported

/** A floating surface: Liquid Glass where the phone has it, else a plain one with a rim. */
export function Glass({ cornerRadius, layout, onPress, children }: {
  cornerRadius: number; layout?: ViewProps['layout']; onPress?: () => void; children?: ReactNode
}) {
  const theme = useTheme()
  const tap = useTap(onPress ?? (() => {}))
  const gestures = onPress ? { gestureRecognizers: tap } : {}
  if (glass) return <LiquidGlassView {...gestures} interactive={onPress !== undefined} style={{ cornerRadius }} layout={layout}>{children}</LiquidGlassView>
  return <View {...gestures} layout={{ ...layout, borderWidth: 1 }} style={{ background: theme.card, borderColor: theme.border, cornerRadius }}>{children}</View>
}

export function GlassButton({ icon, onPress, size = 48, iconSize = 22 }: { icon: IconName; onPress: () => void; size?: number; iconSize?: number }) {
  const theme = useTheme()
  return (
    <Glass cornerRadius={size / 2} onPress={onPress} layout={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={iconSize} color={theme.text} />
    </Glass>
  )
}

export function Chip({ label, icon, onPress }: { label: string; icon?: IconName; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Glass cornerRadius={18} onPress={onPress} layout={{ height: 36, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
      {icon ? <Icon name={icon} size={15} color={theme.muted} /> : null}
      <Text fontSize={14} fontWeight="semibold" color={theme.muted} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 1 }}>{label}</Text>
      <Icon name="down" size={14} color={theme.muted} />
    </Glass>
  )
}
