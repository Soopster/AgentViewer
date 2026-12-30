'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import type { PluginSessionNavigation } from '@/lib/plugins/bookmarks'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import { FACTS_EMPTY, factsErrorFromCode, factsKey, factsStatus, factsTarget, type FactsTarget, type LoadFacts } from '../../../lib/didYouKnow/model'
import { useFacts } from '../useFacts'

const loadFacts: LoadFacts = async (target, force, signal) => {
  const response = await fetch(`/api/sessions/${encodeURIComponent(target.sessionId)}/did-you-know`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: target.provider, providerInstanceId: target.providerInstanceId, force }),
    signal,
  })
  if (!response.ok) {
    const failure = await response.json().catch(() => null)
    throw factsErrorFromCode(failure?.code)
  }
  return response.json()
}

function FactsPanel({ target, navigation, closePopover }: { target: FactsTarget; navigation: PluginSessionNavigation; closePopover?: () => void }) {
  const { snapshot, pending, error, refresh } = useFacts(target, loadFacts)
  const status = factsStatus(snapshot ?? null, pending)

  return (
    <section aria-label="Project facts" className="flex min-h-0 w-full flex-1 flex-col bg-background">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <p className="text-xs text-muted-foreground" role="status">
          {status ?? 'From this session'}
        </p>
        <Button size="sm" variant="outline" onClick={refresh} disabled={pending}>
          Refresh now
        </Button>
      </header>
      <div className="flex min-h-0 flex-col gap-3 overflow-auto p-4">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {snapshot?.facts.length === 0 && <p className="text-sm text-muted-foreground">{FACTS_EMPTY}</p>}
        {snapshot?.facts.map((item) => (
          <Card key={item.title}>
            <CardHeader>
              <CardTitle className="break-words">{item.title}</CardTitle>
            </CardHeader>
            <CardContent className="pt-2">
              <p className="break-words text-sm">{item.fact}</p>
            </CardContent>
            <CardFooter className="flex-col items-start gap-2">
              {item.sources.map((source, index) => (
                <div key={`${source.messageId}:${source.quote}`} className="min-w-0">
                  <blockquote className="break-words text-xs text-muted-foreground">{source.quote}</blockquote>
                  <Button
                    size="sm"
                    variant="link"
                    onClick={() => {
                      closePopover?.()
                      navigation.open(target, source.messageId)
                    }}
                  >
                    {item.sources.length === 1 ? 'View source' : `View source ${index + 1}`}
                  </Button>
                </div>
              ))}
            </CardFooter>
          </Card>
        ))}
      </div>
    </section>
  )
}

function FactsPopover({ close, children }: { close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-label="Did you know?"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      className="fixed inset-0 m-auto h-[min(36rem,calc(100dvh-2rem))] w-[min(36rem,calc(100vw-2rem))] max-w-none overflow-hidden rounded-lg border bg-background text-foreground shadow-xl backdrop:bg-black/40"
    >
      <div className="flex h-full flex-col">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2">
          <h2 className="font-semibold">Did you know?</h2>
          <Button size="sm" variant="ghost" onClick={close}>
            Close
          </Button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

function DidYouKnow({ services, placement, close }: WebPluginViewProps) {
  const session = services.session?.session
  if (!session || session.isPending) return <p className="p-4 text-sm text-muted-foreground">{FACTS_EMPTY}</p>
  const target = factsTarget(session)
  const overlay = placement === 'overlay'
  const facts = <FactsPanel key={factsKey(target)} target={target} navigation={services['session-navigation']!} closePopover={overlay ? close : undefined} />
  return overlay ? <FactsPopover close={close}>{facts}</FactsPopover> : facts
}

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'did-you-know',
  views: { 'did-you-know': DidYouKnow },
}
