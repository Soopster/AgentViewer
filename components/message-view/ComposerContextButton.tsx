'use client'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { ComposerContextUsageRing } from './composerUi'
import { useStripReadings } from './useStripReadings'
import { computeSessionStripStats, stripStatEntries } from '@/lib/sessionStripStats'
import { fmtCost } from '@/lib/analytics'
import type { ContextUsage, Session, SessionMessage } from '@/lib/types'

// The context ring, opening every reading for the session: it does not depend on
// which of them the view puts on the status line.
export function ComposerContextButton({
  usage,
  session,
  messages,
  costUsd,
}: {
  usage: ContextUsage | null
  session: Session | null
  messages: SessionMessage[]
  costUsd: number | null
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="brumby-web-composer-context-button" aria-label="Context and session usage" title="Context and session usage">
          <ComposerContextUsageRing usage={usage} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" side="top" className="brumby-web-composer-usage w-80">
        <UsageReadings usage={usage} session={session} messages={messages} costUsd={costUsd} />
      </PopoverContent>
    </Popover>
  )
}

const READING_NAMES: Record<string, string> = { tokens: 'Last reply tokens', cache: 'Cache reads', lines: 'Lines changed', duration: 'Active time' }

// Mounted only while the popover is open, so nothing here is computed or polled otherwise.
function UsageReadings({
  usage,
  session,
  messages,
  costUsd,
}: {
  usage: ContextUsage | null
  session: Session | null
  messages: SessionMessage[]
  costUsd: number | null
}) {
  const limits = useStripReadings(session, { limits: true, pr: false })
  const stats = stripStatEntries(computeSessionStripStats(messages))
  // Entries read "name:value"; the popover has room to name them in words.
  const value = (text: string) => text.slice(text.indexOf(':') + 1).replace(/ hit$/, '')
  const rows: Array<{ name: string; value: string }> = [
    ...(costUsd !== null && costUsd >= 0.005 ? [{ name: 'Estimated cost', value: `~${fmtCost(costUsd)}` }] : []),
    ...stats.map((entry) => ({ name: READING_NAMES[entry.part] ?? entry.part, value: value(entry.text) })),
  ]
  const categories = usage?.categories.filter((category) => category.tokens > 0) ?? []
  return (
    <>
      <section>
        <h4>Context</h4>
        {usage ? (
          <>
            <p>
              {usage.totalTokens.toLocaleString()} of {usage.maxTokens.toLocaleString()} tokens · {Math.round(usage.percentage)}%
            </p>
            <div className="brumby-web-composer-usage-bar">
              <div
                style={{ width: `${Math.max(0, Math.min(100, usage.percentage))}%` }}
                data-level={usage.percentage > 80 ? 'high' : usage.percentage > 60 ? 'warn' : undefined}
              />
            </div>
            {categories.length > 0 && (
              <dl>
                {categories.map((category) => (
                  <div key={category.name}>
                    <dt>{category.name}</dt>
                    <dd>{category.tokens.toLocaleString()}</dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        ) : (
          <p>Unavailable until the provider reports it.</p>
        )}
      </section>
      {rows.length > 0 && (
        <section>
          <h4>Session</h4>
          <dl>
            {rows.map((row) => (
              <div key={row.name}>
                <dt>{row.name}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
          <small>From the messages loaded here.</small>
        </section>
      )}
      {limits.length > 0 && (
        <section>
          <h4>Plan limits</h4>
          <dl>
            {limits.map((entry) => (
              <div key={entry.text} data-tone={entry.tone}>
                <dd>{value(entry.text)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </>
  )
}
