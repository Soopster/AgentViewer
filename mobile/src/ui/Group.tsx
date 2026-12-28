import { Text, View } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { Pressable } from './Button'
import { Icon, type IconName } from './Icon'
import { useTheme } from './theme'

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View layout={{ gap: 8, marginTop: 14 }}>
      {title ? <Text fontSize={14} fontWeight="semibold" color={theme.muted} layout={{ paddingLeft: 26 }}>{title}</Text> : null}
      <View layout={{ marginHorizontal: 18, paddingVertical: 4 }} style={{ background: theme.card, cornerRadius: 26 }}>{children}</View>
    </View>
  )
}

export function GroupRow({ icon, label, value, onPress }: { icon: IconName; label: string; value?: string; onPress?: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress ?? (() => {})} disabled={!onPress} layout={{ minHeight: 54, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <Icon name={icon} size={22} color={theme.text} />
      <Text fontSize={16} fontWeight="medium" color={theme.text} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{label}</Text>
      {value ? <Text fontSize={15} color={theme.muted} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 1 }}>{value}</Text> : null}
      {onPress ? <Icon name="right" size={16} color={theme.faint} /> : null}
    </Pressable>
  )
}
