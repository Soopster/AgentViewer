import { useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useNavigation, useRoute, useSplitView } from 'nitro-ui-navigation'
import type { ReactNode } from 'react'
import { GlassButton } from './Glass'
import { useRail, useSideBars } from './Screen'
import { Text } from './Text'
import { useTheme } from './theme'

/** Beside the list, the first screen opened from it has nothing to go back to. */
function useIsBesideList(): boolean {
  const { isCollapsed } = useSplitView()
  const { key } = useRoute()
  const navigation = useNavigation()
  return !isCollapsed && navigation.getState()?.routes[1]?.key === key
}

export function Header({
  title,
  detail,
  onBack,
  leading = false,
  children,
}: {
  /** Keeps a long title beside Back, where it has the most room. */ leading?: boolean
  title: string
  detail?: string
  onBack?: () => void
  children?: ReactNode
}) {
  const theme = useTheme()
  const centered = onBack !== undefined && !leading
  const insets = useSafeAreaInsets()
  const goBack = useIsBesideList() ? undefined : onBack
  const back = goBack ? <GlassButton icon="back" label="Back" onPress={goBack} /> : null
  const aside = useSideBars() !== null
  useRail(
    back || children ? (
      <>
        {back}
        {children}
      </>
    ) : null,
    aside,
  )
  // Buttons on one side only would push a centred title off its middle.
  const spacer = <View layout={{ width: 48 }} />
  return (
    <View layout={{ paddingTop: insets.top + 4, paddingHorizontal: 16, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      {aside ? null : (back ?? (centered && children ? spacer : null))}
      <View layout={{ flex: 1, minHeight: 48, justifyContent: 'center', gap: 1, ...(centered ? { alignItems: 'center' } : {}) }}>
        <Text heading chrome fontSize={onBack ? 18 : 32} fontWeight="bold" color={theme.text} numberOfLines={1} iosRenderer="core-text">
          {title}
        </Text>
        {detail ? (
          <Text chrome fontSize={13} fontWeight="medium" color={theme.muted} numberOfLines={1} iosRenderer="core-text">
            {detail}
          </Text>
        ) : null}
      </View>
      {aside ? null : (children ?? (centered && back ? spacer : null))}
    </View>
  )
}
