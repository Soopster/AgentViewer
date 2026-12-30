'use client'

import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import { createHerdrHttpService } from '../http'
import { herdrStates, targetKey, type HerdrAgent, type HerdrState } from '../../../lib/herdr/types'
import { useHerdr } from '../useHerdr'

const service = createHerdrHttpService()
const button = 'rounded border border-[var(--border)] px-2.5 py-1.5 text-sm hover:bg-[var(--surface)] disabled:opacity-40'
const field = 'min-w-0 rounded border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-sm'

function HerdrView({ services, useState }: WebPluginViewProps) {
  const view = useHerdr(service, services['session-navigation']!, services['workspace-navigation']!, useState)
  const { selected, stale } = view
  return (
    <section aria-label="Herdr agents" className="flex h-full min-h-0 flex-col gap-3 p-4 text-[var(--text)]">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-base font-semibold">Herdr agents</h2>
        <select aria-label="Herdr session" className={field} value={view.endpoint} onChange={(event) => view.chooseEndpoint(event.target.value)}>
          {!view.sessions.some((session) => session.endpoint === view.endpoint) && <option value={view.endpoint}>Select a session</option>}
          {view.sessions.map((session) => (
            <option key={session.endpoint} value={session.endpoint}>
              {session.name}
              {session.running ? '' : ' · stopped'}
            </option>
          ))}
        </select>
        <input
          type="search"
          aria-label="Find agent"
          placeholder="Find agent, project, or provider"
          className={`${field} w-64`}
          value={view.query}
          onChange={(event) => view.setQuery(event.target.value)}
        />
        <select aria-label="Agent state" className={field} value={view.state} onChange={(event) => view.setState(event.target.value as HerdrState | '')}>
          <option value="">All states</option>
          {herdrStates.map((state) => (
            <option key={state} value={state}>
              {state}
            </option>
          ))}
        </select>
        <button type="button" className={button} onClick={view.refresh}>
          Refresh
        </button>
      </header>
      {view.error && (
        <p role="status" className="text-sm text-[var(--text-2)]">
          {stale && view.filtered.length > 0 ? 'Stale · ' : ''}
          {view.error}
        </p>
      )}
      {view.notice && (
        <p role="status" className="text-sm">
          {view.notice}
        </p>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-auto md:grid-cols-[minmax(180px,1fr)_minmax(0,2fr)] md:overflow-hidden">
        <nav aria-label="Agents by workspace" className="max-h-64 overflow-auto rounded border border-[var(--border)] p-2 md:max-h-none">
          {!view.filtered.length && <p className="p-2 text-sm text-[var(--text-2)]">{view.loading ? 'Connecting to Herdr…' : 'No matching agents.'}</p>}
          {[...view.groups].map(([workspace, agents]) => (
            <section key={workspace} className="mb-2">
              <h3 className="truncate px-2 py-1 text-xs font-semibold text-[var(--text-2)]">{workspace}</h3>
              {agents.map((agent) => {
                const active = selected && targetKey(selected) === targetKey(agent)
                return (
                  <button
                    key={targetKey(agent)}
                    aria-pressed={Boolean(active)}
                    type="button"
                    className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-[var(--surface)] aria-pressed:bg-[var(--surface)]"
                    onClick={() => view.select(agent)}
                  >
                    <span className="truncate">{agent.title}</span>
                    <span className="text-xs text-[var(--text-2)]">{agent.state}</span>
                  </button>
                )
              })}
            </section>
          ))}
        </nav>
        {selected && <HerdrDetails view={view} selected={selected} />}
      </div>
    </section>
  )
}

function HerdrDetails({ view, selected }: { view: ReturnType<typeof useHerdr>; selected: HerdrAgent }) {
  const { section, detail, conversation, stale, busy } = view
  const disabled = stale || busy
  return (
    <article className="flex min-h-64 min-w-0 flex-col gap-3 overflow-auto rounded border border-[var(--border)] p-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="break-words font-semibold">{selected.title}</h3>
          <p className="break-all text-xs text-[var(--text-2)]">
            {selected.kind} · {selected.state}
            {selected.cwd ? ` · ${selected.cwd}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={disabled} onClick={() => void view.act('focus')}>
            Focus in Herdr
          </button>
          <button type="button" className={button} disabled={disabled || !selected.cwd} onClick={() => void view.act('git')}>
            Review Git changes
          </button>
        </div>
      </header>
      <div role="group" aria-label="Pane details" className="flex flex-wrap gap-2">
        {(['terminal', 'conversation', 'team'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            aria-pressed={section === tab}
            className={`${button} capitalize aria-pressed:bg-[var(--surface)]`}
            onClick={() => view.setSection(tab)}
          >
            {tab}
          </button>
        ))}
      </div>
      {section === 'terminal' ? (
        <pre
          aria-label="Terminal output"
          tabIndex={0}
          className="min-h-36 flex-1 overflow-auto whitespace-pre-wrap break-words rounded bg-[var(--bg)] p-3 font-mono text-xs"
        >
          {view.previewError ?? view.previewText ?? 'Loading terminal preview…'}
        </pre>
      ) : (
        <div className="space-y-3 text-sm">
          {view.detailError && <p role="status">{view.detailError}</p>}
          {!detail && !view.detailError && <p>Looking up the provider conversation…</p>}
          {detail && !detail.conversations.length && (
            <p>
              {detail.conversationError ??
                'No matching provider conversation. Herdr must report a Codex, Claude Code, or OpenCode session ID that Brumby can read.'}
            </p>
          )}
          {detail && detail.conversations.length > 1 && (
            <select aria-label="Provider instance" className={field} value={view.instance} onChange={(event) => view.setInstance(event.target.value)}>
              <option value="">Choose a provider instance</option>
              {detail.conversations.map((match) => (
                <option key={match.providerInstanceId} value={match.providerInstanceId}>
                  {match.instanceLabel} ({match.providerInstanceId})
                </option>
              ))}
            </select>
          )}
          {conversation && (
            <>
              <p className="break-all text-[var(--text-2)]">
                {conversation.instanceLabel} · {conversation.sessionId}
              </p>
              {section === 'conversation' ? (
                <button type="button" className={button} disabled={disabled} onClick={() => void view.act('transcript')}>
                  Open transcript
                </button>
              ) : (
                <button
                  type="button"
                  className={button}
                  disabled={disabled || (!conversation.runId && (!detail?.cwd || conversation.launchPending))}
                  onClick={() => void view.act('team')}
                >
                  {conversation.runId ? 'Open team' : conversation.launchPending ? 'Team launch pending' : 'Create team'}
                </button>
              )}
              {section === 'team' && !conversation.runId && !detail?.cwd && <p>A Git worktree is required to create a team.</p>}
            </>
          )}
        </div>
      )}
    </article>
  )
}

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'herdr',
  views: { herdr: HerdrView },
}
