'use client'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { AgentProvider } from '@/lib/types'
import { evidenceSessions, HEALTH_LABEL } from '@/lib/corrections/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { HEALTH_HINT, useCorrectionsView } from '../useCorrectionsView'

function Corrections({ services, placement, close, useState: scoped }: WebPluginViewProps) {
  const state = useCorrectionsView(services.corrections!, services.repository!.cwd, scoped)
  const [draft, setDraft] = useState<string | null>(null)
  const rule = state.rule,
    snapshot = state.snapshot
  useEffect(() => {
    setDraft(null)
  }, [rule?.id])
  useEffect(() => {
    if (placement !== 'overlay') return
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) close()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [placement, close])
  const armed = (action: string) => state.armed?.action === action && (action === 'mine' || state.armed.id === rule?.id)
  const body = (
    <section
      data-plugin-view="corrections"
      aria-label="Correction Memory"
      className="flex h-full min-h-0 flex-col gap-3 overflow-auto bg-background p-4 text-foreground"
    >
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">Correction Memory</h2>
        <Button size="sm" variant={armed('mine') ? 'destructive' : 'outline'} disabled={state.busy || !snapshot?.pending} onClick={() => void state.mine()}>
          {armed('mine') ? `Examine ${snapshot?.pending} with a model?` : `Learn from ${snapshot?.pending ?? 0} waiting`}
        </Button>
        <Button size="sm" variant="outline" disabled={state.busy} onClick={() => void state.refresh()}>
          Refresh
        </Button>
        {placement === 'overlay' ? (
          <Button size="sm" variant="ghost" onClick={close}>
            Close
          </Button>
        ) : null}
      </header>
      <p className="text-xs text-muted-foreground">
        Rules learned from the times you pushed back on an agent, shown to every provider before it repeats the mistake. Detection is free; learning reads only
        the flagged prompts with a model. Rules are guidance, not enforcement.
      </p>
      {state.notice || snapshot?.lastMineError ? (
        <p role="status" className="text-sm">
          {state.notice || `Last learning run failed: ${snapshot?.lastMineError}`}
        </p>
      ) : null}
      <div className="grid min-h-64 flex-1 grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4">
        <section aria-label="Rules" className="min-h-0 overflow-auto">
          {state.rules.map((item) => {
            const health = state.health(item)
            return (
              <button
                key={item.id}
                type="button"
                className="mb-2 block w-full rounded border p-2 text-left"
                aria-pressed={rule?.id === item.id}
                onClick={() => state.select(item.id)}
              >
                <span className="block text-sm">{item.text}</span>
                <span className={`text-xs ${health === 'not-working' ? 'text-amber-500' : 'text-muted-foreground'}`}>
                  {HEALTH_LABEL[health]} · {item.evidence.length}× · {item.scope === 'global' ? 'everywhere' : 'this repo'}
                </span>
              </button>
            )
          })}
          {snapshot && !state.rules.length ? <p className="text-sm text-muted-foreground">Nothing learned yet.</p> : null}
        </section>
        {rule ? (
          <section aria-label="Rule" className="flex min-h-0 flex-col gap-2 overflow-auto">
            {draft !== null ? (
              <>
                <Textarea aria-label="Rule text" value={draft} onChange={(event) => setDraft(event.target.value)} />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    disabled={state.busy}
                    onClick={() =>
                      void state.edit(draft).then((ok) => {
                        if (ok) setDraft(null)
                      })
                    }
                  >
                    Save rule
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                    Cancel
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-sm font-medium">{rule.text}</p>
            )}
            <p className="text-xs">
              {HEALTH_LABEL[state.health(rule)]} · {rule.author === 'person' ? 'edited by you' : 'learned'}
            </p>
            <p className="text-xs text-muted-foreground">{HEALTH_HINT[state.health(rule)]}</p>
            <p className="text-xs">
              Corrected {rule.evidence.length}× across {evidenceSessions(rule)} sessions · shown {rule.injections}× · corrected again after being shown{' '}
              {rule.recurrences.injected}× · without being shown {rule.recurrences.notInjected}×
            </p>
            <div className="flex flex-wrap gap-2">
              {rule.status === 'proposed' ? (
                <Button size="sm" disabled={state.busy} onClick={() => void state.accept()}>
                  Accept
                </Button>
              ) : null}
              {rule.status !== 'promoted' ? (
                <Button size="sm" variant="outline" disabled={state.busy} onClick={() => void state.mute()}>
                  {rule.status === 'muted' ? 'Unmute' : 'Mute'}
                </Button>
              ) : null}
              <Button size="sm" variant="outline" disabled={state.busy} onClick={() => setDraft(rule.text)}>
                Edit
              </Button>
              <Button size="sm" variant="outline" disabled={state.busy} onClick={() => void state.toggleScope()}>
                {rule.scope === 'global' ? 'Only this repo' : 'Every repo'}
              </Button>
              {rule.status !== 'promoted' ? (
                <Button size="sm" variant={armed('promote') ? 'destructive' : 'outline'} disabled={state.busy} onClick={() => void state.promote()}>
                  {armed('promote') ? 'Write into CLAUDE.md?' : 'Promote'}
                </Button>
              ) : null}
              <Button size="sm" variant={armed('delete') ? 'destructive' : 'ghost'} disabled={state.busy} onClick={() => void state.remove()}>
                {armed('delete') ? 'Delete for good?' : 'Delete'}
              </Button>
            </div>
            <h3 className="mt-2 text-xs font-semibold">Evidence</h3>
            {[...rule.evidence].reverse().map((ev) => (
              <button
                key={ev.candidateId}
                type="button"
                className="block rounded border p-2 text-left text-xs disabled:opacity-60"
                disabled={!services['session-navigation']}
                onClick={() =>
                  services['session-navigation']?.open(
                    {
                      provider: ev.provider as AgentProvider,
                      sessionId: ev.sessionId,
                      ...(ev.providerInstanceId ? { providerInstanceId: ev.providerInstanceId } : {}),
                    },
                    ev.uuid,
                  )
                }
              >
                <span className="block text-muted-foreground">
                  {new Date(ev.ts).toLocaleDateString()} · {ev.provider}
                  {ev.recurrence ? ` · again, ${ev.recurrence === 'injected' ? 'after being shown' : 'not shown'}` : ''}
                </span>
                <span>“{ev.excerpt}”</span>
              </button>
            ))}
          </section>
        ) : null}
      </div>
    </section>
  )
  return placement === 'overlay' ? (
    <div role="dialog" aria-modal="true" aria-label="Correction Memory" className="fixed inset-0 z-50 grid place-items-center bg-black/40">
      <div className="h-[min(800px,92vh)] w-[min(1100px,96vw)] overflow-hidden rounded-lg border shadow-xl">{body}</div>
    </div>
  ) : (
    body
  )
}
export const module: PluginViewModule<WebPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'corrections', views: { corrections: Corrections } }
