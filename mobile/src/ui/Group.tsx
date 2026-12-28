import { ScrollView, ScrollViewContent, Text, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useNavigation } from 'nitro-ui-navigation'
import type { ReactNode } from 'react'
import { Pressable } from './Button'
import { Header } from './Header'
import { Icon, type IconName } from './Icon'
import { useTheme } from './theme'

/** A settings page: a centred title over groups that scroll. */
export function Page({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation()
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <Header title={title} centered onBack={() => navigation.goBack()}>{action}</Header>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ flexShrink: 0, paddingBottom: insets.bottom + 24 }}>{children}</ScrollViewContent>
      </ScrollView>
    </View>
  )
}

export function Group({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View layout={{ gap: 8, marginTop: 16, flexShrink: 0 }}>
      {title ? <Text fontSize={14} fontWeight="semibold" color={theme.muted} layout={{ paddingLeft: 26 }}>{title}</Text> : null}
      <View layout={{ marginHorizontal: 18, paddingVertical: 4 }} style={{ background: theme.card, cornerRadius: 26 }}>{children}</View>
      {footer ? <Text fontSize={14} color={theme.muted} layout={{ paddingHorizontal: 26 }}>{footer}</Text> : null}
    </View>
  )
}

export function GroupRow({ icon, label, text, value, right, onPress, disabled = false }: {
  icon?: IconName; label: string; text?: string; value?: string; right?: ReactNode; onPress?: () => void; disabled?: boolean
}) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress ?? (() => {})} disabled={!onPress || disabled} layout={{ minHeight: 54, paddingHorizontal: 18, paddingVertical: text ? 12 : 6, flexDirection: 'row', alignItems: 'center', gap: 14 }} style={{ opacity: disabled ? 0.45 : 1 }}>
      {icon ? <Icon name={icon} size={22} color={theme.text} /> : null}
      <View layout={{ flex: 1, gap: 3 }}>
        <Text fontSize={16} fontWeight="medium" color={theme.text}>{label}</Text>
        {text ? <Text fontSize={14} color={theme.muted}>{text}</Text> : null}
      </View>
      {value ? <Text fontSize={15} color={theme.muted} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 1, maxWidth: 170 }}>{value}</Text> : null}
      {right ?? (onPress ? <Icon name="right" size={16} color={theme.faint} /> : null)}
    </Pressable>
  )
}

export function ToggleRow({ on, onChange, ...row }: { icon?: IconName; label: string; text?: string; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  const theme = useTheme()
  return (
    <GroupRow
      {...row} onPress={() => onChange(!on)}
      right={(
        <View layout={{ width: 58, height: 30, padding: 2, flexDirection: 'row', justifyContent: on ? 'flex-end' : 'flex-start' }} style={{ background: on ? theme.primary : theme.faint, cornerRadius: 15 }}>
          <View layout={{ width: 36, height: 26 }} style={{ background: '#ffffff', cornerRadius: 13 }} />
        </View>
      )}
    />
  )
}

export function ChoiceRows<Id extends string | number>({ choices, chosen, onChoose }: {
  choices: ReadonlyArray<{ id: Id; label: string; text?: string; disabled?: boolean }>; chosen: Id; onChoose: (id: Id) => void
}) {
  const theme = useTheme()
  return choices.map(({ id, ...row }, index) => (
    <View key={String(id)}>
      {index ? <View layout={{ height: 1, marginLeft: 18 }} style={{ background: theme.raised }} /> : null}
      <GroupRow {...row} onPress={() => onChoose(id)} right={<View layout={{ width: 22 }}>{id === chosen ? <Icon name="check" size={22} color={theme.accent} /> : null}</View>} />
    </View>
  ))
}
