import { View } from 'nitro-ui-renderer'
import { useEffect, useState } from 'react'
import { pathBasename } from '../../../lib/projectPaths'
import { spent } from '../api/look'
import type { Row } from '../api/rows'
import { Pressable } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { Text } from '../ui/Text'
import { useTheme } from '../ui/theme'

export type Live = { text: string; since: number | null; waiting: boolean; open: () => void }

/** What the agent is doing, from the last thing it wrote. */
export function doing(last: Row | undefined): string {
  if (last?.kind === 'tool' && last.state === 'running')
    return !last.summary ? last.name : /^[~/.][^ ]*\/[^ ]*$/.test(last.summary) ? `${last.name} ${pathBasename(last.summary)}` : last.summary
  return last?.kind === 'thinking' ? 'Thinking' : 'Working'
}

const STEP_MS = 320
const DOTS = [0, 1, 3, 2]

/** Fades from dot to dot. Nothing moves, so it also suits Reduce Motion. */
function Dots({ step, color }: { step: number; color: string }) {
  return (
    <View layout={{ width: 18, height: 18, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {DOTS.map((place) => (
        <View
          key={place}
          layout={{ width: 6, height: 6 }}
          style={{ background: color, cornerRadius: 3, opacity: step % 4 === DOTS.indexOf(place) ? 1 : 0.35 }}
        />
      ))}
    </View>
  )
}

/** The end of a conversation whose agent is at work. It keeps its own clock, so nothing else is drawn as time passes. */
export function LiveStatus({ live: { text, since, waiting, open } }: { live: Live }) {
  const theme = useTheme()
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (waiting) return
    const timer = setInterval(() => setStep((held) => held + 1), STEP_MS)
    return () => clearInterval(timer)
  }, [waiting])
  return (
    <Pressable
      onPress={open}
      label={waiting ? 'Waiting for you' : text}
      layout={{ height: 48, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 14 }}
    >
      {waiting ? <Icon name="alert" size={18} color={theme.warn} /> : <Dots step={step} color={theme.accent} />}
      <Text fontSize={15} color={waiting ? theme.warn : theme.muted} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 1 }}>
        {waiting ? 'Waiting for you' : text}
      </Text>
      {since !== null ? (
        <Text fontSize={15} color={theme.muted} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 0 }}>
          {spent(Math.max(0, Date.now() - since))}
        </Text>
      ) : null}
      <Icon name="right" size={14} color={theme.faint} />
    </Pressable>
  )
}
