import { Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import type { ReactNode } from 'react'
import { GlassButton } from './Glass'
import { useTheme } from './theme'

export function Header({ title, detail, onBack, centered = false, children }: { centered?: boolean; title: string; detail?: string; onBack?: () => void; children?: ReactNode }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <View layout={{ paddingTop: insets.top + 4, paddingHorizontal: 16, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {onBack ? <GlassButton icon="back" onPress={onBack} /> : null}
      <View layout={{ flex: 1, minHeight: 48, justifyContent: 'center', gap: 1, ...(centered ? { alignItems: 'center' } : {}) }}>
        <Text fontSize={onBack ? 18 : 24} fontWeight="bold" color={theme.text} numberOfLines={1} iosRenderer="core-text">{title}</Text>
        {detail ? <Text fontSize={13} fontWeight="medium" color={theme.muted} numberOfLines={1} iosRenderer="core-text">{detail}</Text> : null}
      </View>
      {children}
      {centered && !children ? <View layout={{ width: 48 }} /> : null}
    </View>
  )
}
