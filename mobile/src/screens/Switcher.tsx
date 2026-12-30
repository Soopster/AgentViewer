import { useNavigation, useSplitView, type SplitNavigationProp } from 'nitro-ui-navigation'
import { ScrollView, ScrollViewContent, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import type { Session } from '../../../lib/types'
import type { Machine } from '../api/pairing'
import { sessionKey } from '../api/session'
import type { Routes } from '../routes'
import { activity, sessionList } from '../state/activity'
import { CHROME_SCALE, useScaled } from '../state/display'
import { clientFor } from '../state/machines'
import { useStore } from '../state/store'
import { Pressable } from '../ui/Button'
import { providerIcon, Icon } from '../ui/Icon'
import { sessionTitle } from '../ui/labels'
import { useSideBars } from '../ui/Screen'
import { Text } from '../ui/Text'
import { useTheme } from '../ui/theme'
import { SessionMenu } from './SessionMenu'

const MOST = 8

type Other = { session: Session; /** 0 waits for an answer, 1 is at work. */ rank: number }

/**
 * Other sessions to go straight to, while the list of them is not beside this one. An ordinary phone
 * has little height, so there it only has the ones at work or waiting for an answer.
 */
export function useOthers(machine: Machine, current: string): readonly Other[] {
  const { isCollapsed, isInspectorVisible } = useSplitView()
  const roomy = useSideBars() !== null || !isCollapsed
  const list = useStore(sessionList)
  const { running, machine: watched } = useStore(activity)
  return useMemo(() => {
    if (list.machine !== machine.id || (!isCollapsed && !isInspectorVisible)) return []
    const rank = (session: Session) => {
      const asks = watched === machine.id ? running?.get(sessionKey(session)) : undefined
      return asks?.length ? 0 : asks ? 1 : 2
    }
    return (list.sessions ?? [])
      .filter((session) => sessionKey(session) !== current && !session.inbox?.settledAt)
      .map((session) => ({ session, rank: rank(session) }))
      .filter((held) => roomy || held.rank < 2)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, MOST)
  }, [list, running, watched, machine.id, current, roomy, isCollapsed, isInspectorVisible])
}

export const useSwitcherHeight = () => useScaled()(44, CHROME_SCALE) + 8

export function Switcher({ machine, others }: { machine: Machine; others: readonly Other[] }) {
  const theme = useTheme()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const { isCollapsed } = useSplitView()
  const [acting, setActing] = useState<Session | null>(null)
  const height = useSwitcherHeight() - 8
  const go = (session: Session) => {
    const params = { machine: machine.id, session }
    if (isCollapsed) navigation.replace('Conversation', params)
    else navigation.showDetail('Conversation', params)
  }
  return (
    <>
      <ScrollView showsHorizontalScrollIndicator={false} contentInsetAdjustmentBehavior="never" layout={{ height: height + 8, flex: 0, flexDirection: 'row' }}>
        <ScrollViewContent layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 }}>
          {others.map(({ session, rank }) => (
            <Pressable
              key={sessionKey(session)}
              label={sessionTitle(session)}
              value={rank === 0 ? 'Needs you' : rank === 1 ? 'Working' : ''}
              onPress={() => go(session)}
              onHold={() => setActing(session)}
              layout={{ height, maxWidth: 190, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 }}
              style={{ background: theme.card, cornerRadius: height / 2 }}
            >
              {rank === 0 ? (
                <Icon name="alert" size={15} color={theme.warn} />
              ) : rank === 1 ? (
                <View layout={{ width: 8, height: 8 }} style={{ background: theme.good, cornerRadius: 4 }} />
              ) : (
                <Icon name={providerIcon(session.provider)} size={15} color={theme.muted} />
              )}
              <Text chrome fontSize={14} fontWeight="medium" color={theme.text} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 1 }}>
                {sessionTitle(session)}
              </Text>
            </Pressable>
          ))}
        </ScrollViewContent>
      </ScrollView>
      {acting ? (
        <SessionMenu machine={machine.id} client={clientFor(machine)} canAct={machine.scope === 'full'} session={acting} onClose={() => setActing(null)} />
      ) : null}
    </>
  )
}
