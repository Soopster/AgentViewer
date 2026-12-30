import { ScrollView, ScrollViewContent, useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { useNavigation } from 'nitro-ui-navigation'
import type { ReactNode } from 'react'
import { Pressable, type Control } from './Button'
import { Header } from './Header'
import { Icon, type IconName } from './Icon'
import { Screen } from './Screen'
import { Text } from './Text'
import { useTheme } from './theme'

/** A settings page: a centred title over groups that scroll. */
export function Page({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const navigation = useNavigation()
  return (
    <Screen>
      <Header title={title} onBack={() => navigation.goBack()}>
        {action}
      </Header>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ flexShrink: 0, paddingBottom: insets.bottom + 24 }}>{children}</ScrollViewContent>
      </ScrollView>
    </Screen>
  )
}

export function Group({ title, footer, children }: { title?: string; footer?: string; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View layout={{ gap: 8, marginTop: 16, flexShrink: 0 }}>
      {title ? (
        <Text heading fontSize={14} fontWeight="semibold" color={theme.muted} layout={{ paddingHorizontal: 26 }}>
          {title}
        </Text>
      ) : null}
      <View layout={{ marginHorizontal: 18, paddingVertical: 4 }} style={{ background: theme.card, cornerRadius: 26 }}>
        {children}
      </View>
      {footer ? (
        <Text fontSize={14} color={theme.muted} layout={{ paddingHorizontal: 26 }}>
          {footer}
        </Text>
      ) : null}
    </View>
  )
}

export function GroupRow({
  icon,
  label,
  text,
  value,
  right,
  onPress,
  disabled = false,
  control,
  acts = false,
}: {
  /** Pressing it does something here. The arrow is only for a row that opens something else. */
  acts?: boolean
  /** How VoiceOver names it, when it is more than a button. */
  control?: Pick<Control, 'role' | 'selected' | 'value'>
  icon?: IconName
  label: string
  text?: string
  value?: string
  right?: ReactNode
  onPress?: () => void
  disabled?: boolean
}) {
  const theme = useTheme()
  return (
    <Pressable
      onPress={onPress ?? (() => {})}
      disabled={disabled}
      role={onPress ? 'button' : 'text'}
      {...control}
      layout={{ minHeight: 54, paddingHorizontal: 18, paddingVertical: text ? 12 : 6, flexDirection: 'row', alignItems: 'center', gap: 14 }}
      style={{ opacity: disabled ? 0.45 : 1 }}
    >
      {icon ? <Icon name={icon} size={22} color={theme.text} /> : null}
      <View layout={{ flex: 1, gap: 3 }}>
        <Text fontSize={17} color={theme.text}>
          {label}
        </Text>
        {text ? (
          <Text fontSize={14} color={theme.muted}>
            {text}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text fontSize={16} color={theme.muted} layout={{ flexShrink: 1, maxWidth: 190 }}>
          {value}
        </Text>
      ) : null}
      {right ?? (onPress && !acts ? <Icon name="right" size={16} color={theme.faint} /> : null)}
    </Pressable>
  )
}

export function ToggleRow({
  on,
  onChange,
  ...row
}: {
  icon?: IconName
  label: string
  text?: string
  on: boolean
  onChange: (on: boolean) => void
  disabled?: boolean
}) {
  const theme = useTheme()
  return (
    <GroupRow
      {...row}
      onPress={() => onChange(!on)}
      control={{ role: 'toggle', value: on ? 'On' : 'Off' }}
      right={
        <View
          layout={{ width: 58, height: 30, padding: 2, flexDirection: 'row', justifyContent: on ? 'flex-end' : 'flex-start' }}
          style={{ background: on ? theme.primary : theme.faint, cornerRadius: 15 }}
        >
          <View layout={{ width: 36, height: 26 }} style={{ background: '#ffffff', cornerRadius: 13 }} />
        </View>
      }
    />
  )
}

export function ChoiceRows<Id extends string | number>({
  choices,
  chosen,
  onChoose,
}: {
  choices: ReadonlyArray<{ id: Id; label: string; text?: string; disabled?: boolean }>
  chosen: Id
  onChoose: (id: Id) => void
}) {
  const theme = useTheme()
  return choices.map(({ id, ...row }, index) => (
    <View key={String(id)}>
      {index ? <View layout={{ height: 1, marginLeft: 18 }} style={{ background: theme.raised }} /> : null}
      <GroupRow
        {...row}
        onPress={() => onChoose(id)}
        control={{ selected: id === chosen }}
        right={<View layout={{ width: 22 }}>{id === chosen ? <Icon name="check" size={22} color={theme.accent} /> : null}</View>}
      />
    </View>
  ))
}
