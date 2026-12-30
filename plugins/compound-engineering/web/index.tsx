'use client'
// Web Compound Engineering panel: the loop, plans, ideas, learnings, strategy and skills, with editing and team runs.
import { useEffect, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import { installWorkflowPack } from '@/lib/plugins/workflowPacks'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { COMPOUND_PACK } from '@/lib/compound/playbooks'
import { ceSessionKey } from '@/lib/compound/types'
import { healthLines, pipelineAction, pipelineLine, skillCommand, TAB_LABELS, TABS } from '../model'
import { tabRows, type CeRow } from '../rows'
import { useCompound, type CompoundView } from '../useCompound'
import './styles.css'

const Document = ({ content }: { content: string }) => (
  <div className="brumby-ce-doc">
    <ReactMarkdown remarkPlugins={[remarkGfm]}>{content.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/<!--[\s\S]*?(?:-->|$)/g, '')}</ReactMarkdown>
  </div>
)

function Editor({ view }: { view: CompoundView }) {
  const draft = view.draft!
  const stale = view.artifact && view.artifact.sha256 !== draft.sha256
  return (
    <div
      className="brumby-ce-editor"
      onKeyDown={(event) => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
          event.preventDefault()
          void view.save()
        }
        if (event.key === 'Escape') {
          event.stopPropagation()
          view.closeEditor()
        }
      }}
    >
      <div className="brumby-ce-toolbar">
        <span>
          {draft.path}
          {stale ? ' · changed on disk since you started' : ''}
        </span>
        <button
          type="button"
          disabled={view.busy}
          onClick={() => {
            void view.save()
          }}
        >
          Save
        </button>
        <button
          type="button"
          disabled={view.busy}
          onClick={() => {
            void view.reload()
          }}
        >
          Reload from disk
        </button>
        <button type="button" onClick={view.closeEditor}>
          Keep draft
        </button>
        <button type="button" onClick={view.discard}>
          Discard
        </button>
      </div>
      <div className="brumby-ce-split">
        <textarea aria-label={`Edit ${draft.path}`} autoFocus spellCheck={false} value={draft.text} onChange={(event) => view.write(event.target.value)} />
        <Document content={draft.text} />
      </div>
    </div>
  )
}

function Rows({ rows, view, insert }: { rows: CeRow[]; view: CompoundView; insert?: (text: string) => void }) {
  return (
    <ul className="brumby-ce-rows">
      {rows.map((row) => (
        <li key={row.id} data-tone={row.tone}>
          {row.open ? (
            <button type="button" className="brumby-ce-link" onClick={() => view.openDocument(row.open!)}>
              {row.text}
            </button>
          ) : (
            <span>{row.text}</span>
          )}
          <span className="brumby-ce-toolbar">
            {row.plan?.ready && view.canTeam ? (
              <button
                type="button"
                disabled={view.busy}
                onClick={() => {
                  void view.planTeam(row.plan!)
                }}
              >
                Team
              </button>
            ) : null}
            {row.command && insert ? (
              <button type="button" onClick={() => insert(row.command!)}>
                {row.plan ? (row.plan.ready ? 'Work' : 'Plan') : 'Compose'}
              </button>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  )
}

function CompoundPanel({ services, useState: useViewState, close, placement }: WebPluginViewProps) {
  const repository = services.repository!
  const session = repository.sessionId ? ceSessionKey({ sessionId: repository.sessionId, provider: repository.provider ?? undefined }) : undefined
  const view = useCompound({
    service: services.compound!,
    cwd: repository.cwd,
    session,
    useViewState,
    playbooks: services.playbooks,
    launch: services['run-launch'],
  })
  const { state, tab } = view
  const [idea, setIdea] = useViewState('idea', '')
  const [armed, setArmed] = useState(false)
  useEffect(() => setArmed(false), [view.team])
  const insertText = services.composer?.insertText
  const insert = insertText
    ? (text: string) => {
        insertText(text)
        if (placement === 'overlay') close()
      }
    : undefined
  const pipeline = state?.pipeline && state.pipeline.status !== 'done' ? state.pipeline : null
  const action = pipelineAction(pipeline)

  return (
    <div role="dialog" aria-label="Compound Engineering" className="brumby-ce">
      <header>
        <strong>∞ Compound Engineering</strong>
        <span className="brumby-ce-grow" />
        {state && !state.configured ? (
          <button
            type="button"
            disabled={view.busy}
            onClick={() => {
              void view.initialize()
            }}
          >
            Initialize repository
          </button>
        ) : null}
        <button type="button" onClick={close}>
          Close
        </button>
      </header>
      <nav role="tablist">
        {TABS.map((item) => (
          <button key={item} type="button" role="tab" aria-selected={item === tab} onClick={() => view.setTab(item)}>
            {TAB_LABELS[item]}
          </button>
        ))}
      </nav>
      {pipeline ? (
        <div className="brumby-ce-pipeline" data-status={pipeline.status}>
          <span>{pipelineLine(pipeline)}</span>
          {action && insert ? (
            <button type="button" onClick={() => insert(action.command)}>
              {action.label}
            </button>
          ) : null}
          {pipeline.status === 'gate' && insert ? (
            <button type="button" onClick={() => insert('/ce /revise ')}>
              Revise
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              void view.stopPipeline()
            }}
          >
            Stop
          </button>
        </div>
      ) : state?.pipeline?.status === 'done' ? (
        <div className="brumby-ce-pipeline">
          <span>{pipelineLine(state.pipeline)}</span>
          {insert ? (
            <button type="button" onClick={() => insert(skillCommand('ce-commit-push-pr'))}>
              Ship
            </button>
          ) : null}
        </div>
      ) : null}
      {view.notice ? (
        <p role="status" className="brumby-ce-notice">
          {view.notice}
        </p>
      ) : null}
      <main>
        {!state ? (
          <p>Reading the repository…</p>
        ) : view.team ? (
          <section>
            <h3>
              Team run · {view.team.playbook.name} · up to {view.team.playbook.maxAgents} agents, one worktree each
            </h3>
            {view.team.playbook.phases.map((phase) => (
              <div key={phase.title}>
                <h4>{phase.title}</h4>
                <ul>
                  {phase.tasks.map((task) => (
                    <li key={task.key}>
                      <details>
                        <summary>
                          {task.role} · {task.title}
                        </summary>
                        <pre>{task.detail}</pre>
                      </details>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p>Commit {view.team.plan.path} first so teammates&apos; worktrees can read it.</p>
            <div className="brumby-ce-toolbar">
              <button
                type="button"
                disabled={view.busy}
                onClick={() => {
                  void view.saveTeam()
                }}
              >
                Save playbook
              </button>
              <button
                type="button"
                disabled={view.busy}
                onClick={() => {
                  if (!armed) return setArmed(true)
                  setArmed(false)
                  void view.launchTeam()
                }}
              >
                {armed ? 'Click again to start agents' : 'Launch team'}
              </button>
              <button type="button" onClick={view.cancelTeam}>
                Back
              </button>
            </div>
          </section>
        ) : view.editing ? (
          <Editor view={view} />
        ) : view.path ? (
          <>
            <div className="brumby-ce-toolbar">
              <button type="button" onClick={() => view.openDocument(null)}>
                ← Back
              </button>
              <span>{view.path}</span>
              {view.artifact ? (
                <button type="button" onClick={view.edit}>
                  {view.draft?.path === view.path ? 'Resume draft' : 'Edit'}
                </button>
              ) : null}
            </div>
            {view.artifact ? <Document content={view.artifact.content} /> : <p>Reading…</p>}
          </>
        ) : tab === 'overview' ? (
          <div className="brumby-ce-overview">
            <section>
              <Rows rows={tabRows(state, tab)} view={view} insert={insert} />
            </section>
            <section>
              <h3>Start something</h3>
              {insert ? (
                <form className="brumby-ce-new" onSubmit={(event) => event.preventDefault()}>
                  <textarea
                    aria-label="Describe the change"
                    rows={3}
                    value={idea}
                    placeholder="What do you want to build or fix?"
                    onChange={(event) => setIdea(event.target.value)}
                  />
                  <button type="button" disabled={!idea.trim()} onClick={() => insert(`/ce ${idea.trim()}`)}>
                    Brainstorm
                  </button>
                  <button type="button" disabled={!idea.trim()} onClick={() => insert(`/ce /run ${idea.trim()}`)}>
                    Run gated pipeline
                  </button>
                </form>
              ) : (
                <p>Type /ce &lt;idea&gt; in a chat.</p>
              )}
              <h3>Repository</h3>
              <ul>
                {healthLines(state).map((line) => (
                  <li key={line.text} data-tone={line.warn ? 'warn' : undefined}>
                    {line.warn ? '▲' : '✓'} {line.text}
                  </li>
                ))}
              </ul>
              {services.playbooks ? (
                <button
                  type="button"
                  disabled={view.busy}
                  onClick={() => {
                    void view.installReview(async () =>
                      (await installWorkflowPack(services.playbooks!, repository.cwd, COMPOUND_PACK)).installed.length
                        ? 'Installed the ce-review playbook'
                        : 'The ce-review playbook is already there',
                    )
                  }}
                >
                  Install review playbook
                </button>
              ) : null}
              <p className="brumby-ce-note">
                Compound Engineering {state.version} skills (MIT, Every). Scripts are not shipped; peer-model and session-history steps are skipped.
              </p>
            </section>
          </div>
        ) : (
          <>
            {tab === 'learnings' ? (
              <input
                aria-label="Filter learnings"
                value={view.query}
                placeholder="Filter by word, type, component or tag"
                onChange={(event) => view.setQuery(event.target.value)}
              />
            ) : null}
            <Rows rows={tabRows(state, tab, view.query)} view={view} insert={insert} />
          </>
        )}
      </main>
    </div>
  )
}

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'compound-engineering',
  views: { 'compound-engineering': CompoundPanel },
}
