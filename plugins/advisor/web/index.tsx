'use client'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import { advisorAge } from '@/lib/plugins/advisor'
import { statsLine, useAdvisorView } from '../useAdvisorView'

function Advisor({ services }: WebPluginViewProps) {
  const repository = services.repository!
  const current = services.session?.session
  const session = repository.sessionId && current?.sessionId === repository.sessionId ? { provider: current.provider, sessionId: repository.sessionId } : null
  const state = useAdvisorView({ service: services.advisor!, cwd: repository.cwd, session, insert: services.composer?.insertText })
  const [question, setQuestion] = useState('')
  const remaining = state.snapshot?.remaining
  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-auto p-4">
      <header className="flex items-center gap-3">
        <h2 className="text-base font-semibold">Advisor</h2>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{repository.cwd}</span>
        {remaining === undefined ? null : (
          <span className="text-xs text-muted-foreground">
            {remaining === null ? 'No call limit' : `${remaining} call${remaining === 1 ? '' : 's'} left in this session`}
          </span>
        )}
      </header>
      {state.error || state.notice ? (
        <p role="status" className={`text-sm ${state.error ? 'text-red-600' : state.armed ? 'text-amber-600' : 'text-muted-foreground'}`}>
          {state.error ?? state.notice}
        </p>
      ) : null}
      {state.snapshot?.proposals[0] ? (
        <section
          aria-label="Suggested change"
          className="flex items-center gap-3 rounded border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-50"
        >
          <p className="min-w-0 flex-1">
            An agent suggests setting <strong>{state.snapshot.proposals[0].setting}</strong> to <strong>{state.snapshot.proposals[0].value}</strong>: “
            {state.snapshot.proposals[0].reason}”{state.snapshot.proposals.length > 1 ? ` (${state.snapshot.proposals.length - 1} more)` : ''}
          </p>
          <Button size="sm" onClick={() => void state.resolve(true)}>
            Accept
          </Button>
          <Button size="sm" variant="outline" onClick={() => void state.resolve(false)}>
            Dismiss
          </Button>
        </section>
      ) : null}
      <section aria-label="Settings" className="flex flex-col divide-y rounded border">
        {!state.snapshot && !state.error ? <p className="p-3 text-sm text-muted-foreground">Loading…</p> : null}
        {state.rows.map((row, index) => (
          <div key={row.id} className="flex items-center gap-3 px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm">{row.label}</div>
              <div className="text-xs text-muted-foreground">{row.hint}</div>
            </div>
            <Button size="sm" variant="outline" aria-label={`Previous ${row.label}`} onClick={() => void state.change(index, -1)}>
              ‹
            </Button>
            <span className="w-44 text-center text-sm tabular-nums">{row.value}</span>
            <Button size="sm" variant="outline" aria-label={`Next ${row.label}`} onClick={() => void state.change(index, 1)}>
              ›
            </Button>
          </div>
        ))}
      </section>
      <section aria-label="Ask now" className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">Ask now</h3>
        <textarea
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          rows={3}
          maxLength={4000}
          placeholder="What should the advisor focus on? Leave empty for a general review."
          className="w-full rounded border bg-background p-2 text-sm"
        />
        <div className="flex items-center gap-2">
          <Button size="sm" variant={state.armed ? 'destructive' : 'default'} disabled={state.asking} onClick={() => void state.ask(question)}>
            {state.asking ? 'Asking…' : state.armed ? 'Confirm: send context to the advisor' : 'Ask the advisor'}
          </Button>
          {state.answer && !state.answer.skipped ? (
            <Button size="sm" variant="outline" onClick={state.toComposer}>
              Send to composer
            </Button>
          ) : null}
        </div>
        {state.answer ? (
          <pre
            className={`whitespace-pre-wrap rounded p-3 text-sm ${state.answer.skipped ? 'bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-100' : 'bg-muted'}`}
          >
            {state.answer.text}
          </pre>
        ) : null}
      </section>
      {state.snapshot ? (
        <section aria-label="History" className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">History</h3>
          <p className="text-xs text-muted-foreground">{statsLine(state.snapshot)}</p>
          <ul className="flex flex-col gap-0.5 text-sm">
            {state.snapshot.history.map((item) => (
              <li key={item.adviceId} className="flex gap-2">
                <span className="w-10 shrink-0 text-xs text-muted-foreground">{advisorAge(item.at)}</span>
                <span className="min-w-0 flex-1 truncate">
                  {item.trigger}
                  {item.followUp ? ' follow-up' : ''} · {item.advisor}
                  {item.asking ? ` ← ${item.asking}` : ''} · {item.sound ? 'sound' : 'advice'}
                </span>
                {item.outcome ? (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {item.outcome.adopted ? 'adopted' : 'rejected'}
                    {item.outcome.validationPassed === undefined ? '' : item.outcome.validationPassed ? ', passed' : ', failed'}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

export const module: PluginViewModule<WebPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'advisor', views: { advisor: Advisor } }
