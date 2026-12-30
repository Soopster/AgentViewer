import { View } from 'nitro-ui-renderer'
import { useState } from 'react'
import { phone } from '../state/phone'
import { Pressable } from './Button'
import { Text } from './Text'
import { useTheme } from './theme'

export type Bar = { /** When it was, as said above the chart. */ name: string; value: number; /** Said beside the value. */ detail?: string }

const TALL = 116

/** Bars from zero. Touching one says what it is; touching it again goes back to the whole. */
export function BarChart({
  bars,
  whole,
  unit,
  format,
}: {
  bars: readonly Bar[]
  /** Said while no bar is chosen. */ whole: Bar
  unit: string
  format: (value: number) => string
}) {
  const theme = useTheme()
  const [chosen, setChosen] = useState<number | null>(null)
  const most = Math.max(...bars.map((bar) => bar.value), 1)
  const said = (chosen !== null && bars[chosen]) || whole
  return (
    <View layout={{ paddingHorizontal: 18, paddingTop: 12, paddingBottom: 14, gap: 12 }}>
      <View layout={{ gap: 2 }}>
        <Text fontSize={13} color={theme.muted} numberOfLines={1} iosRenderer="core-text">
          {said.name}
        </Text>
        <View layout={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
          <Text fontSize={22} fontWeight="bold" color={theme.text} numberOfLines={1} iosRenderer="core-text">
            {format(said.value)}
          </Text>
          <Text fontSize={14} color={theme.muted} numberOfLines={1} iosRenderer="core-text">
            {[unit, said.detail].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>
      <View layout={{ height: TALL, flexDirection: 'row' }}>
        {bars.map((bar, at) => (
          <Pressable
            key={bar.name}
            label={`${bar.name}, ${format(bar.value)} ${unit}`}
            selected={at === chosen}
            onPress={() => {
              phone?.haptic('light')
              setChosen(at === chosen ? null : at)
            }}
            // The whole height answers a touch, and there is no dead space between two bars.
            layout={{ flex: 1, height: TALL, justifyContent: 'flex-end', paddingHorizontal: bars.length > 15 ? 1.5 : 4 }}
          >
            <View
              layout={{ height: bar.value ? Math.max(3, Math.round((bar.value / most) * TALL)) : 2 }}
              style={{
                background: bar.value ? theme.primary : theme.raised,
                cornerRadius: bar.value ? 3 : 1,
                opacity: chosen === null || at === chosen ? 1 : 0.35,
              }}
            />
          </Pressable>
        ))}
      </View>
      <View layout={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {[bars[0], bars[Math.floor((bars.length - 1) / 2)], bars.at(-1)].map((bar, at) => (
          <Text key={at} chrome fontSize={11} color={theme.muted} numberOfLines={1} iosRenderer="core-text">
            {bar?.name.replace(/^Week of /, '') ?? ''}
          </Text>
        ))}
      </View>
    </View>
  )
}
