'use client'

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

function FactsPanel({ target, navigation }: { target: FactsTarget; navigation: PluginSessionNavigation }) {
  const { snapshot, pending, error, refresh } = useFacts(target, loadFacts)
  const status = factsStatus(snapshot ?? null, pending)

  return <section aria-label="Project facts" className="flex min-h-0 w-full flex-1 flex-col bg-background">
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <p className="text-xs text-muted-foreground" role="status">{status ?? 'From this session'}</p>
      <Button size="sm" variant="outline" onClick={refresh} disabled={pending}>Refresh now</Button>
    </header>
    <div className="flex min-h-0 flex-col gap-3 overflow-auto p-4">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {snapshot?.facts.length === 0 && <p className="text-sm text-muted-foreground">{FACTS_EMPTY}</p>}
      {snapshot?.facts.map(item => <Card key={item.title}>
        <CardHeader><CardTitle className="break-words">{item.title}</CardTitle></CardHeader>
        <CardContent className="pt-2"><p className="break-words text-sm">{item.fact}</p></CardContent>
        <CardFooter className="flex-col items-start gap-2">
          {item.sources.map((source, index) => <div key={`${source.messageId}:${source.quote}`} className="min-w-0">
            <blockquote className="break-words text-xs text-muted-foreground">{source.quote}</blockquote>
            <Button size="sm" variant="link" onClick={() => navigation.open(target, source.messageId)}>
              {item.sources.length === 1 ? 'View source' : `View source ${index + 1}`}
            </Button>
          </div>)}
        </CardFooter>
      </Card>)}
    </div>
  </section>
}

function DidYouKnow({ services }: WebPluginViewProps) {
  const session = services.session?.session
  if (!session || session.isPending) return <p className="p-4 text-sm text-muted-foreground">{FACTS_EMPTY}</p>
  const target = factsTarget(session)
  return <FactsPanel key={factsKey(target)} target={target} navigation={services['session-navigation']!} />
}

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'did-you-know',
  views: { 'did-you-know': DidYouKnow },
}
