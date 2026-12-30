'use client'
// Web Spec Kit panel: features and stages, artifacts as boards or documents, editing with preview, team runs.
import { useEffect, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { specKitSessionKey, STAGE_INFO } from '@/lib/specKit/types'
import { command, healthLines, pipelineAction, pipelineLine, rail, STAGE_MARK, TAB_LABELS, tabStage, TABS } from '../model'
import { tabRows, type SpecRow } from '../rows'
import { useSpecKit, type SpecKitView } from '../useSpecKit'
import './styles.css'

const Document = ({ content }: { content: string }) => (
  <div className="brumby-speckit-doc">
    <ReactMarkdown remarkPlugins={[remarkGfm]}>{content.replace(/<!--[\s\S]*?(?:-->|$)/g, '')}</ReactMarkdown>
  </div>
)

function Editor({ view }: { view: SpecKitView }) {
  const draft = view.draft!
  const stale = view.artifact && view.artifact.sha256 !== draft.sha256
  return (
    <div
      className="brumby-speckit-editor"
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
      <div className="brumby-speckit-toolbar">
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
      <div className="brumby-speckit-split">
        <textarea aria-label={`Edit ${draft.path}`} autoFocus spellCheck={false} value={draft.text} onChange={(event) => view.write(event.target.value)} />
        <Document content={draft.text} />
      </div>
    </div>
  )
}

function Clarification({ row, view }: { row: SpecRow; view: SpecKitView }) {
  const [answer, setAnswer] = useState('')
  return (
    <form
      className="brumby-speckit-clarify"
      onSubmit={(event) => {
        event.preventDefault()
        if (answer.trim()) void view.clarify(row.clarification!, answer)
      }}
    >
      <span>{row.text}</span>
      <input aria-label={row.text} value={answer} placeholder="Your answer" onChange={(event) => setAnswer(event.target.value)} />
      <button type="submit" disabled={view.busy || !view.ready || !answer.trim()}>
        Answer
      </button>
    </form>
  )
}

function Rows({ rows, view, insert }: { rows: SpecRow[]; view: SpecKitView; insert?: (text: string) => void }) {
  return (
    <ul className="brumby-speckit-rows">
      {rows.map((row) => (
        <li key={row.id} data-tone={row.tone} style={{ paddingLeft: (row.indent ?? 0) * 12 }}>
          {row.clarification !== undefined ? (
            <Clarification key={row.text} row={row} view={view} />
          ) : row.box ? (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={row.box.done}
                  disabled={view.busy || !view.ready}
                  onChange={() => {
                    void view.toggle(row.box!.line, !row.box!.done)
                  }}
                />{' '}
                <span>{row.text}</span>
              </label>
              {row.command && insert && !row.box.done ? (
                <button type="button" onClick={() => insert(row.command!)}>
                  Implement
                </button>
              ) : null}
            </>
          ) : (
            <>
              <span>{row.text}</span>
              {row.command && insert ? (
                <button type="button" onClick={() => insert(row.command!)}>
                  {row.tone === 'heading' ? 'Implement phase' : 'Compose'}
                </button>
              ) : null}
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

function SpecKitPanel({ services, useState: useViewState, close, placement }: WebPluginViewProps) {
  const repository = services.repository!
  const session = repository.sessionId ? specKitSessionKey({ sessionId: repository.sessionId, provider: repository.provider ?? undefined }) : undefined
  const view = useSpecKit({
    service: services['spec-kit']!,
    cwd: repository.cwd,
    session,
    useViewState,
    playbooks: services.playbooks,
    launch: services['run-launch'],
  })
  const { state, tab, artifact } = view
  const [document, setDocument] = useViewState('document', false)
  const [story, setStory] = useViewState('story', '')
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
  const active = state?.active
  const pipeline = state?.pipeline && state.pipeline.status !== 'done' ? state.pipeline : null
  const action = pipelineAction(pipeline)
  const listed = ['spec', 'tasks', 'checklists'].includes(tab) && !document

  return (
    <div role="dialog" aria-label="Spec Kit" className="brumby-speckit">
      <header>
        <strong>▤ Spec Kit</strong>
        {state && state.features.length ? (
          <select
            aria-label="Feature"
            value={active?.id ?? ''}
            onChange={(event) => {
              void view.select(event.target.value)
            }}
          >
            {!active ? <option value="">Choose a feature</option> : null}
            {state.features.map((feature) => (
              <option key={feature.id} value={feature.id}>
                {feature.id} · {STAGE_INFO[feature.stage].label}
                {feature.total ? ` ${feature.done}/${feature.total}` : ''}
              </option>
            ))}
          </select>
        ) : (
          <span>{state ? 'No features yet' : 'Loading…'}</span>
        )}
        {active?.total ? <progress aria-label="Tasks done" max={active.total} value={active.done} /> : null}
        <span className="brumby-speckit-grow" />
        {state && !state.initialized ? (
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
        <div className="brumby-speckit-pipeline" data-status={pipeline.status}>
          <span>{pipelineLine(pipeline)}</span>
          {action && insert ? (
            <button type="button" onClick={() => insert(action.command)}>
              {action.label}
            </button>
          ) : null}
          {pipeline.status === 'gate' && insert ? (
            <button type="button" onClick={() => insert('/speckit /revise ')}>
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
      ) : null}
      {view.notice ? (
        <p role="status" className="brumby-speckit-notice">
          {view.notice}
        </p>
      ) : null}
      <main>
        {!state ? (
          <p>Reading the repository…</p>
        ) : view.team ? (
          <section>
            <h3>
              Team run · {view.team.name} · up to {view.team.maxAgents} agents, one worktree each
            </h3>
            {view.team.phases.map((phase) => (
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
            <p>Commit specs/ first so teammates&apos; worktrees can see the design documents.</p>
            <div className="brumby-speckit-toolbar">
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
        ) : tab === 'overview' ? (
          <div className="brumby-speckit-overview">
            <section>
              <h3>Stages</h3>
              <ol className="brumby-speckit-rail">
                {rail(state).map((step) => (
                  <li key={step.stage} data-state={step.state}>
                    <span>
                      {STAGE_MARK[step.state]} <b>{step.label}</b> {STAGE_INFO[step.stage].summary}
                    </span>
                    {insert ? (
                      <button type="button" onClick={() => insert(command(step.stage))}>
                        Compose
                      </button>
                    ) : null}
                  </li>
                ))}
              </ol>
            </section>
            <section>
              {active ? (
                <>
                  <h3>Next</h3>
                  <p>{active.next.reason}</p>
                  {insert ? (
                    <button type="button" className="brumby-speckit-primary" onClick={() => insert(active.next.command)}>
                      {active.next.command.trim()}
                    </button>
                  ) : (
                    <p>Type {active.next.command.trim()} in a chat.</p>
                  )}
                </>
              ) : null}
              <h3>New feature</h3>
              {insert ? (
                <form className="brumby-speckit-new" onSubmit={(event) => event.preventDefault()}>
                  <textarea
                    aria-label="Describe the feature"
                    rows={3}
                    value={idea}
                    placeholder="What do you want to build, and why?"
                    onChange={(event) => setIdea(event.target.value)}
                  />
                  <button type="button" disabled={!idea.trim()} onClick={() => insert(`/speckit ${idea.trim()}`)}>
                    Specify
                  </button>
                  <button type="button" disabled={!idea.trim()} onClick={() => insert(`/speckit /run ${idea.trim()}`)}>
                    Run gated pipeline
                  </button>
                </form>
              ) : (
                <p>Type /speckit &lt;what to build&gt; in a chat.</p>
              )}
              <h3>Health</h3>
              <ul>
                {healthLines(state).map((line) => (
                  <li key={line.text} data-tone={line.warn ? 'warn' : undefined}>
                    {line.warn ? '▲' : '✓'} {line.text}
                  </li>
                ))}
              </ul>
              <p className="brumby-speckit-note">Spec Kit {state.version} templates and commands (MIT, GitHub). Presets and workflow files are not applied.</p>
            </section>
          </div>
        ) : (
          <>
            <div className="brumby-speckit-toolbar">
              {view.artifacts.length > 1 ? (
                <select aria-label="File" value={view.path ?? ''} onChange={(event) => view.pick(event.target.value)}>
                  {view.artifacts.map((item) => (
                    <option key={item.path} value={item.path}>
                      {item.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span>{view.path}</span>
              )}
              {['spec', 'tasks', 'checklists'].includes(tab) ? (
                <button type="button" aria-pressed={document} onClick={() => setDocument(!document)}>
                  Document
                </button>
              ) : null}
              {tab === 'tasks' && active?.spec?.stories.length ? (
                <select aria-label="Story" value={story} onChange={(event) => setStory(event.target.value)}>
                  <option value="">All stories</option>
                  {active.spec.stories.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.id} {item.title}
                    </option>
                  ))}
                </select>
              ) : null}
              {tab === 'tasks' && view.canTeam ? (
                <button
                  type="button"
                  disabled={view.busy}
                  onClick={() => {
                    void view.planTeam()
                  }}
                >
                  Implement with a team
                </button>
              ) : null}
              {artifact ? (
                <button type="button" onClick={view.edit}>
                  {view.draft?.path === artifact.path ? 'Resume draft' : 'Edit'}
                </button>
              ) : null}
            </div>
            {listed && view.path ? (
              <Rows rows={tabRows(state, tab, view.path, story || null)} view={view} insert={insert} />
            ) : artifact ? (
              <Document content={artifact.content} />
            ) : (
              <p>
                Nothing here yet.{' '}
                {tabStage[tab] && insert ? (
                  <button type="button" onClick={() => insert(command(tabStage[tab]!))}>
                    Compose /speckit /{tabStage[tab]}
                  </button>
                ) : null}
              </p>
            )}
          </>
        )}
      </main>
    </div>
  )
}

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'spec-kit',
  views: { 'spec-kit': SpecKitPanel },
}
