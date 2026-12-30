import { Platform } from 'nitro-ui-core'
import { isLiquidGlassSupported, LiquidGlassView } from 'nitro-ui-glass'
import { View, type ViewProps } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { CHROME_SCALE, useScaled } from '../state/display'
import { Pressable, useControl, type Control } from './Button'
import { Icon, type IconName } from './Icon'
import { Text } from './Text'
import { useTheme } from './theme'

const glass = Platform.OS === 'ios' && isLiquidGlassSupported
type Surface = { cornerRadius: number; layout?: ViewProps['layout']; children?: ReactNode }

/** A floating surface: Liquid Glass where the phone has it, else a plain one with a rim. Only for what floats over content. */
export function Glass({ cornerRadius, layout, children, control }: Surface & { control?: object }) {
  const theme = useTheme()
  if (glass)
    return (
      <LiquidGlassView {...control} interactive={control !== undefined} style={{ cornerRadius }} layout={layout}>
        {children}
      </LiquidGlassView>
    )
  return (
    <View {...control} layout={{ ...layout, borderWidth: 1 }} style={{ background: theme.card, borderColor: theme.border, cornerRadius }}>
      {children}
    </View>
  )
}

function GlassControl({ cornerRadius, layout, children, ...control }: Surface & Control) {
  return (
    <Glass cornerRadius={cornerRadius} layout={layout} control={useControl(control)}>
      {children}
    </Glass>
  )
}

export function GlassButton({
  icon,
  label,
  onPress,
  size = 48,
  iconSize = 22,
}: {
  icon: IconName
  label: string
  onPress: () => void
  size?: number
  iconSize?: number
}) {
  const theme = useTheme()
  return (
    <GlassControl
      cornerRadius={size / 2}
      label={label}
      onPress={onPress}
      layout={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={icon} size={iconSize} color={theme.text} />
    </GlassControl>
  )
}

/** Opens a list of choices and shows the one in force. `name` says what is being chosen. */
export function Chip({ name, label, icon, onPress }: { name: string; label: string; icon?: IconName; onPress: () => void }) {
  const theme = useTheme()
  const height = useScaled()(44, CHROME_SCALE)
  return (
    <GlassControl
      cornerRadius={height / 2}
      label={name}
      value={label}
      onPress={onPress}
      layout={{ height, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}
    >
      {icon ? <Icon name={icon} size={16} color={theme.text} /> : null}
      <Text chrome fontSize={15} fontWeight="semibold" color={theme.text} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 1 }}>
        {label}
      </Text>
      <Icon name="down" size={14} color={theme.muted} />
    </GlassControl>
  )
}

/** Two or more buttons in one capsule, as the system groups a bar's buttons. */
export function GlassGroup({ buttons }: { buttons: ReadonlyArray<{ icon: IconName; label: string; onPress: () => void }> }) {
  return (
    <Glass cornerRadius={24} layout={{ height: 48, paddingHorizontal: 2, flexDirection: 'row', flexShrink: 0 }}>
      {buttons.map((button) => (
        <BarButton key={button.icon} {...button} />
      ))}
    </Glass>
  )
}

function BarButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable label={label} onPress={onPress} layout={{ width: 46, height: 48, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={22} color={theme.text} />
    </Pressable>
  )
}
