import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { List, ScrollView, ScrollViewContent, useKeyboardInset, useSafeAreaInsets, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { SheetRoutes } from '../routes'
import { useScaled } from '../state/display'
import { createStore, useStore } from '../state/store'
import { Pressable } from './Button'
import { Icon } from './Icon'
import { Text } from './Text'
import { useTheme, ViewTheme, type Theme } from './theme'
import { estimated, useRows } from './useRows'

type Held = { title: string; text?: string | undefined; onClose: () => void; children: ReactNode; theme: Theme | null; scrolls: boolean }
/** What each open sheet shows. The screen that opened it owns it; `SheetScreen` draws it. */
const sheets = createStore<ReadonlyMap<number, Held>>(new Map())
let opened = 0
/** The sheet whose owner has just gone. One opened by the same change takes its place on screen: see `Sheet`. */
let freed: number | null = null

function drop(id: number) {
  const next = new Map(sheets.get())
  if (next.delete(id)) sheets.set(next)
}

/**
 * The system's sheet: it has a grabber and closes when pulled down. While this is mounted the sheet is
 * open; `onClose` is told when a person closes it. `height` is where it first rests, as a part of the screen.
 * A sheet that replaces another fills the one already open, at its height. Closing one while opening the next
 * leaves Nitro UI's stack out of step with the screen, and it then stops the app.
 */
export function Sheet({
  title,
  text,
  onClose,
  children,
  height = 0.5,
  scrolls = true,
}: {
  title: string
  text?: string
  onClose: () => void
  children?: ReactNode
  height?: number
  scrolls?: boolean
}) {
  const navigation = useNavigation() as unknown as { push: (name: 'Sheet', params: SheetRoutes['Sheet']) => void }
  const theme = useContext(ViewTheme)
  const place = useRef(0)
  useLayoutEffect(() => {
    if (freed !== null) {
      place.current = freed
      freed = null
    } else {
      place.current = ++opened
      navigation.push('Sheet', { id: place.current, detents: height < 0.9 ? [height, 1] : [1] })
    }
    return () => {
      const id = place.current
      // One a person has closed is gone from the screen, so nothing can take it over.
      if (!sheets.get().has(id)) return
      freed = id
      void Promise.resolve().then(() => {
        if (freed === id) {
          freed = null
          drop(id)
        }
      })
    }
    // One sheet for as long as this is mounted; what it shows is updated below.
  }, [])
  useLayoutEffect(() => {
    sheets.set(new Map(sheets.get()).set(place.current, { title, text, onClose, children, theme, scrolls }))
  })
  return null
}

export function SheetScreen() {
  const { params } = useRoute() as { params: SheetRoutes['Sheet'] }
  const navigation = useNavigation()
  const now = useStore(sheets).get(params.id)
  const [last, setLast] = useState(now)
  // What was there stays while the sheet slides away.
  if (now && now !== last) setLast(now)
  useEffect(() => {
    if (!now) navigation.goBack()
  }, [now, navigation])
  useEffect(
    () => () => {
      const closed = sheets.get().get(params.id)
      drop(params.id)
      closed?.onClose()
    },
    [params.id],
  )
  return last ? (
    <ViewTheme.Provider value={last.theme}>
      <Body held={last} />
    </ViewTheme.Provider>
  ) : null
}

function Body({ held: { title, text, children, scrolls } }: { held: Held }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()
  // The keyboard's height is counted from the safe area up.
  const bottom = insets.bottom + (keyboard ? keyboard + 12 : 16)
  const heading = (
    <View layout={{ paddingTop: 28, paddingBottom: 14, paddingHorizontal: 24, gap: 8, flexShrink: 0 }}>
      <Text heading fontSize={22} fontWeight="bold" color={theme.text} textAlign="center">
        {title}
      </Text>
      {text ? (
        <Text fontSize={16} color={theme.muted} textAlign="center">
          {text}
        </Text>
      ) : null}
    </View>
  )
  if (!scrolls)
    return (
      <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
        {heading}
        {children}
      </View>
    )
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ flexShrink: 0, gap: 12, paddingHorizontal: 18, paddingBottom: bottom }}>
          {heading}
          {children}
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}

export type Choice = { id: string; label: string; detail?: string }
type Option = Choice & { chosen: boolean; choose: () => void }
type Rows = { option: Option }

function OptionRow({ option }: { option: Option }) {
  const theme = useTheme()
  return (
    <Pressable
      onPress={option.choose}
      selected={option.chosen}
      layout={{ minHeight: 52, paddingVertical: 8, paddingHorizontal: 26, flexDirection: 'row', alignItems: 'center', gap: 10 }}
    >
      <Text fontSize={17} fontWeight={option.chosen ? 'semibold' : 'regular'} color={theme.text} layout={{ flex: 1 }}>
        {option.label}
      </Text>
      {option.detail ? (
        <Text fontSize={15} color={theme.muted} numberOfLines={1} iosRenderer="core-text">
          {option.detail}
        </Text>
      ) : null}
      {option.chosen ? <Icon name="check" size={18} color={theme.accent} /> : null}
    </Pressable>
  )
}
const renderers: ListRenderers<Rows> = { option: ({ item }) => <OptionRow option={item.data} /> }

function Options({ choices, chosen, onChoose, onClose }: { choices: readonly Choice[]; chosen: string; onChoose: (id: string) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const items = useMemo(
    () =>
      choices.map((choice): ListItem<Rows> => ({
        type: 'option',
        key: choice.id,
        data: {
          ...choice,
          chosen: choice.id === chosen,
          choose: () => {
            onChoose(choice.id)
            onClose()
          },
        },
      })),
    [choices, chosen, onChoose, onClose],
  )
  const rows = useRows<Rows>(items, ['option'])
  return (
    <List
      dataSource={rows}
      renderers={renderers}
      estimatedItemSize={estimated(52)}
      layout={{ flex: 1 }}
      contentPadding={{ top: 0, bottom: insets.bottom + 12 }}
    />
  )
}

/** Tall enough for its choices on a usual phone, up to half; the rest is a pull away. */
export function ChoiceSheet(props: { title: string; choices: readonly Choice[]; chosen: string; onChoose: (id: string) => void; onClose: () => void }) {
  const scaled = useScaled()
  return (
    <Sheet title={props.title} onClose={props.onClose} scrolls={false} height={Math.min(0.55, (110 + props.choices.length * scaled(52)) / 850)}>
      <Options {...props} />
    </Sheet>
  )
}
