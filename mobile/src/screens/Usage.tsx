import { ScrollView, ScrollViewContent, View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { getAssistantDisplayName } from '../../../lib/provider'
import type { AgentProvider } from '../../../lib/types'
import type { Machine } from '../api/pairing'
import { clientFor } from '../state/machines'
import { useRemote } from '../state/useRemote'
import { Group } from '../ui/Group'
import { Header } from '../ui/Header'
import { Icon, providerIcon, type IconName } from '../ui/Icon'
import { useDisplay } from '../state/display'
import { compact } from '../ui/labels'
import { Notice } from '../ui/Notice'
import { Segments } from '../ui/Segments'
import { Text } from '../ui/Text'
import { useTheme } from '../ui/theme'

/** The part of lib/session-index/analytics.ts's CrossSessionAnalytics read here. */
type Analytics = {
  totals: { sessions: number; messages: number; activeDays: number; totalTokens: number; estCost: number; cacheHitRate: number }
  daily: Array<{ day: string; tokens: number; cost: number }>
  providers: Array<{ provider: AgentProvider; sessions: number; tokens: number; cost: number }>
  projects: Array<{ cwd: string; name: string; sessions: number; tokens: number; cost: number }>
  models: Array<{ model: string; messages: number; cost: number }>
}

const DAY = 24 * 60 * 60 * 1000
const RANGES = [7, 30, 90] as const
const money = (cost: number) => cost >= 1000 ? `$${compact(cost)}` : `$${cost.toFixed(cost >= 100 ? 0 : 2)}`
const dayName = (time: number) => { const date = new Date(time); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }

/** Above this the figures no longer fit two to a row. */
const WIDE_TEXT = 1.4

function Share({ icon, label, detail, value, part }: { icon?: IconName; label: string; detail: string; value: string; part: number }) {
  const theme = useTheme()
  const stacked = useDisplay().scale > WIDE_TEXT
  const about = <Text fontSize={13} color={theme.muted} numberOfLines={1} iosRenderer="core-text">{detail}</Text>
  return (
    <View layout={{ paddingHorizontal: 18, paddingVertical: 10, gap: 8 }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {icon ? <Icon name={icon} size={18} color={theme.text} /> : null}
        <Text fontSize={15} fontWeight="medium" color={theme.text} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{label}</Text>
        {stacked ? null : about}
        <Text fontSize={15} fontWeight="semibold" color={theme.text} numberOfLines={1} iosRenderer="core-text">{value}</Text>
      </View>
      {stacked ? about : null}
      <View layout={{ height: 5 }} style={{ background: theme.raised, cornerRadius: 3 }}><View layout={{ height: 5, width: `${Math.max(1, Math.round(part * 100))}%` }} style={{ background: theme.primary, cornerRadius: 3 }} /></View>
    </View>
  )
}

export function Usage({ machine, bottom }: { machine: Machine; bottom: number }) {
  const stacked = useDisplay().scale > WIDE_TEXT
  const theme = useTheme()
  const [days, setDays] = useState<(typeof RANGES)[number]>(30)
  const { path, from } = useMemo(() => {
    const midnight = new Date()
    midnight.setHours(0, 0, 0, 0)
    const start = midnight.getTime() - (days - 1) * DAY
    return { from: start, path: `/api/session-index/analytics?from=${start}` }
  }, [days])
  const { data, error, loading } = useRemote<Analytics>(clientFor(machine), path)
  const bars = useMemo(() => {
    const byDay = new Map(data?.daily.map(entry => [entry.day, entry.tokens]))
    const values = Array.from({ length: days }, (_, index) => byDay.get(dayName(from + index * DAY + DAY / 2)) ?? 0)
    const most = Math.max(...values, 1)
    return values.map(value => value / most)
  }, [data, days, from])
  const card = (label: string, value: string) => (
    <View key={label} layout={{ ...(stacked ? {} : { flex: 1 }), padding: 16, gap: 4 }} style={{ background: theme.card, cornerRadius: 24 }}>
      <Text fontSize={13} fontWeight="medium" color={theme.muted} numberOfLines={1} iosRenderer="core-text">{label}</Text>
      <Text fontSize={24} fontWeight="bold" color={theme.text} numberOfLines={1} iosRenderer="core-text">{value}</Text>
    </View>
  )
  const share = <T,>(rows: readonly T[], value: (row: T) => number) => { const most = Math.max(...rows.map(value), 0.000001); return (row: T) => value(row) / most }
  const providers = [...data?.providers ?? []].sort((a, b) => b.cost - a.cost)
  const projects = [...data?.projects ?? []].sort((a, b) => b.cost - a.cost).slice(0, 8)
  const models = [...data?.models ?? []].sort((a, b) => b.cost - a.cost).slice(0, 8)
  const ofProviders = share(providers, row => row.cost), ofProjects = share(projects, row => row.cost), ofModels = share(models, row => row.cost)
  return (
    <View layout={{ flex: 1 }}>
      <Header title="Usage" />
      <ScrollView layout={{ flex: 1 }} contentInsetAdjustmentBehavior="never">
        <ScrollViewContent layout={{ flexShrink: 0, paddingBottom: bottom }}>
          <View layout={{ marginHorizontal: 18, flexShrink: 0 }}><Segments choices={RANGES.map(range => ({ id: String(range), label: `${range} days` }))} chosen={String(days)} onChoose={id => setDays(RANGES.find(range => String(range) === id)!)} /></View>
          {error ? <Notice text={`Usage could not be read. ${error}`} tone="warn" /> : null}
          {!data && loading ? <Notice text="Adding it up…" /> : null}
          {data ? (
            <>
              <View layout={{ flexDirection: stacked ? 'column' : 'row', gap: 10, marginHorizontal: 18, marginTop: 14, flexShrink: 0 }}>{card('Tokens', compact(data.totals.totalTokens))}{card('Estimated cost', money(data.totals.estCost))}</View>
              <View layout={{ flexDirection: stacked ? 'column' : 'row', gap: 10, marginHorizontal: 18, marginTop: 10, flexShrink: 0 }}>{card('Sessions', compact(data.totals.sessions))}{card('Active days', String(data.totals.activeDays))}</View>
              <Group title="Tokens each day">
                <View layout={{ height: 150, paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', alignItems: 'flex-end', gap: days === 90 ? 1 : 3 }}>
                  {bars.map((part, index) => <View key={index} layout={{ flex: 1, height: Math.max(2, Math.round(part * 120)) }} style={{ background: part ? theme.primary : theme.raised, cornerRadius: days === 90 ? 1 : 3 }} />)}
                </View>
              </Group>
              {providers.length ? <Group title="By agent">{providers.map(row => <Share key={row.provider} icon={providerIcon(row.provider)} label={getAssistantDisplayName(row.provider)} detail={`${compact(row.tokens)} tokens`} value={money(row.cost)} part={ofProviders(row)} />)}</Group> : null}
              {projects.length ? <Group title="By project">{projects.map(row => <Share key={row.cwd} label={row.name} detail={`${row.sessions} ${row.sessions === 1 ? 'session' : 'sessions'}`} value={money(row.cost)} part={ofProjects(row)} />)}</Group> : null}
              {models.length ? <Group title="By model" footer="Costs are estimates from list prices. A subscription is not billed this way.">{models.map(row => <Share key={row.model} label={row.model} detail={`${compact(row.messages)} messages`} value={money(row.cost)} part={ofModels(row)} />)}</Group> : null}
            </>
          ) : null}
        </ScrollViewContent>
      </ScrollView>
    </View>
  )
}
