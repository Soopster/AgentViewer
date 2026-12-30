/** @jsxImportSource @opentui/react */
import { useEffect, useMemo, useState } from 'react'
import { PLUGIN_API_VERSION, type PluginWidgetModule } from '../../../lib/plugins/types'
import { latestPlan, planApproved, type PlanTarget } from '../../../lib/plugins/planReview'
import { usePlanReviews } from '../../../lib/plugins/usePlanReview'
import { useAppValue } from '../../../lib/plugins/useAppValue'
import { tuiActivityFeed } from '../../../lib/plugins/activityFeed'
import { useActivitySource } from '../../../lib/plugins/useActivityFeed'
import { fitText, type TuiPluginWidgetProps } from '../../../tui/opentui/shell/sdk'
function Pending({ services, theme, width, runCommand }: TuiPluginWidgetProps) {
  const selected = useAppValue((app) => app.sessions.find((item) => item.key === app.selectedKey))
  const target = selected && selected.cwd === services?.repository?.cwd ? (selected.target as PlanTarget) : undefined
  // The background badge can start a provider and read a transcript.
  // Leave explicit review opens immediate, but skip fly-by selections.
  const cwd = services?.repository?.cwd ?? null
  const identity = JSON.stringify([cwd, target?.provider, target?.providerInstanceId, target?.sessionId])
  const [settled, setSettled] = useState<string | null>(null)
  useEffect(() => {
    setSettled(null)
    const timer = setTimeout(() => setSettled(identity), 200)
    return () => clearTimeout(timer)
  }, [identity])
  const { snapshot } = usePlanReviews(services?.['plan-review'], settled === identity ? cwd : null, target)
  const count =
    snapshot?.reviews.filter(
      (review) =>
        !planApproved(review) &&
        !review.deliveries.some((item) => item.revision === latestPlan(review).hash && item.action === 'feedback' && item.status === 'sent'),
    ).length ?? 0
  // With the island up, the count is one of its rows (with a Review action) rather than a second floating label.
  const rows = useMemo(
    () =>
      count
        ? [
            {
              id: 'plan-review:pending',
              source: 'plan-review',
              kind: 'plan' as const,
              status: 'waiting' as const,
              title: `Plan Review: ${count} awaiting review`,
              detail: 'A teammate or agent submitted a plan that needs your decision',
              target,
              dismissKey: `plans:${count}`,
              actions: [{ id: 'review', label: 'Review', tone: 'primary' as const, run: () => runCommand?.('plan-review') }],
            },
          ]
        : [],
    [count, target, runCommand],
  )
  const island = useActivitySource(tuiActivityFeed, 'plan-review', rows)
  if (island || !count) return null
  return (
    <box height={1} width={width} backgroundColor={theme.surface}>
      <text fg={theme.amber} wrapMode="none" onMouseDown={() => runCommand?.('plan-review')}>
        {fitText(`Plan Review · ${count} awaiting review`, width)}
      </text>
    </box>
  )
}
export const widgets: PluginWidgetModule<(props: TuiPluginWidgetProps) => React.ReactNode> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'plan-review',
  widgets: { pending: Pending },
}
