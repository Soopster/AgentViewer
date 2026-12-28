import { List, Text, useKeyboardInset, useSafeAreaInsets, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useMemo, type ReactNode } from 'react'
import { Pressable } from './Button'
import { Icon } from './Icon'
import { useTheme } from './theme'
import { useRows } from './useRows'

/** A card over the bottom of the screen. A tap outside closes it. */
export function Sheet({ title, text, onClose, children }: { title: string; text?: string; onClose: () => void; children?: ReactNode }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()
  return (
    <View layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end', paddingHorizontal: 10, paddingBottom: keyboard ? keyboard + 10 : Math.max(10, insets.bottom - 10) }}>
      <Pressable onPress={onClose} layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} style={{ background: theme.dim }} />
      <View layout={{ padding: 20, paddingTop: 26, gap: 14 }} style={{ background: theme.screen, cornerRadius: 36 }}>
        <Text fontSize={22} fontWeight="bold" color={theme.text} textAlign="center">{title}</Text>
        {text ? <Text fontSize={16} color={theme.muted} textAlign="center" layout={{ paddingHorizontal: 16, paddingBottom: 6 }}>{text}</Text> : null}
        {children}
      </View>
    </View>
  )
}

export type Choice = { id: string; label: string; detail?: string }
type Option = Choice & { chosen: boolean; choose: () => void }
type Rows = { option: Option }

function OptionRow({ option }: { option: Option }) {
  const theme = useTheme()
  return (
    <Pressable onPress={option.choose} layout={{ height: 52, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text fontSize={17} fontWeight={option.chosen ? 'semibold' : 'regular'} color={theme.text} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{option.label}</Text>
      {option.detail ? <Text fontSize={14} color={theme.muted} numberOfLines={1} iosRenderer="core-text">{option.detail}</Text> : null}
      {option.chosen ? <Icon name="check" size={18} color={theme.accent} /> : null}
    </Pressable>
  )
}
const renderers: ListRenderers<Rows> = { option: ({ item }) => <OptionRow option={item.data} /> }

export function ChoiceSheet({ title, choices, chosen, onChoose, onClose }: {
  title: string; choices: readonly Choice[]; chosen: string; onChoose: (id: string) => void; onClose: () => void
}) {
  const items = useMemo(() => choices.map((choice): ListItem<Rows> => ({
    type: 'option', key: choice.id, data: { ...choice, chosen: choice.id === chosen, choose: () => { onChoose(choice.id); onClose() } },
  })), [choices, chosen, onChoose, onClose])
  const rows = useRows<Rows>(items, ['option'])
  return (
    <Sheet title={title} onClose={onClose}>
      <List dataSource={rows} renderers={renderers} estimatedItemSize={52} layout={{ height: Math.min(380, choices.length * 52), flex: 0 }} />
    </Sheet>
  )
}
