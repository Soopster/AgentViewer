import { View } from 'nitro-ui-renderer'
import { Pressable } from './Button'
import { Text } from './Text'
import { useTheme } from './theme'

/** A few views of the same thing, one of them shown. */
export function Segments<Id extends string>({
  choices,
  chosen,
  onChoose,
}: {
  choices: ReadonlyArray<{ id: Id; label: string }>
  chosen: Id
  onChoose: (id: Id) => void
}) {
  const theme = useTheme()
  return (
    <View layout={{ flexDirection: 'row', padding: 4, flexShrink: 0 }} style={{ background: theme.card, cornerRadius: 26 }}>
      {choices.map(({ id, label }) => (
        <Pressable
          key={id}
          onPress={() => onChoose(id)}
          selected={id === chosen}
          layout={{ flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
          style={{ background: id === chosen ? theme.raised : theme.card, cornerRadius: 22 }}
        >
          <Text chrome fontSize={14} fontWeight="semibold" color={id === chosen ? theme.text : theme.muted} numberOfLines={1} iosRenderer="core-text">
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  )
}
