'use client'
// Web Projects panel: the conversation with the coordinator, beside its threads, context, schedules, usage and settings.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUp,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleDashed,
  Copy,
  Ellipsis,
  FolderGit2,
  GitPullRequest,
  History,
  ListChecks,
  MessageCircleQuestion,
  PanelRight,
  Plus,
  Reply,
  Rocket,
  Search,
  Square,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'
import { projectFileUrl, uploadProjectFile } from '@/components/shell/projectsService'
import { initialQuestionState } from '@/lib/permissions'
import {
  INSTRUCTIONS_MAX_CHARS,
  RUNNING_MAX,
  type ProjectAgentChoice,
  type ProjectAlerts,
  type ProjectAnswer,
  type ProjectAsk,
  type ProjectNote,
  type ProjectTurn,
  type ProjectSessionRef,
  type ProjectThread,
  type ProjectView,
  type RecentSession,
  type ThreadGroup,
} from '@/lib/projects/model'
import type { PluginProjectsService } from '@/lib/plugins/projects'
import {
  age,
  ALERTS,
  coordinatorLine,
  costText,
  groupedThreads,
  mainCheckout,
  PERMISSION_MODES,
  permissionLabel,
  PROVIDERS,
  PULL_REQUESTS,
  setupText,
  shortPath,
  TAB_LABELS,
  TABS,
  talkItems,
  threadNote,
  tokensText,
  usageTotal,
  WELCOME,
  WELCOME_TITLE,
  whenText,
  type ProjectTab,
} from '../model'
import { useActivity, useConversation, useProjects, type ProjectsView } from '../useProjects'
import './styles.css'

/** Asks again before it acts; the second click is on the same button. */
function Confirm({ label, sure, onConfirm }: { label: string; sure: string; onConfirm: () => void }) {
  const [armed, setArmed] = useState(false)
  return (
    <button
      type="button"
      data-armed={armed || undefined}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (armed) onConfirm()
        setArmed(!armed)
      }}
    >
      {armed ? sure : label}
    </button>
  )
}

/** One field with its own Save, which keeps what was typed until the save succeeds. */
function Field({
  label,
  value,
  rows,
  max,
  placeholder,
  onSave,
}: {
  label: string
  value: string
  rows?: number
  max?: number
  placeholder?: string
  onSave: (value: string) => Promise<unknown>
}) {
  const [text, setText] = useState<string | null>(null)
  const shown = text ?? value,
    changed = text !== null && text !== value
  const props = {
    'aria-label': label,
    value: shown,
    maxLength: max,
    placeholder,
    onChange: (event: { target: { value: string } }) => setText(event.target.value),
  }
  return (
    <form
      className="brumby-projects-field"
      onSubmit={(event) => {
        event.preventDefault()
        void onSave(shown).then((saved) => {
          if (saved) setText(null)
        })
      }}
    >
      <label>{label}</label>
      {rows ? <textarea rows={rows} {...props} /> : <input {...props} />}
      {changed ? (
        <span>
          <button type="submit">Save</button>
          <button type="button" onClick={() => setText(null)}>
            Cancel
          </button>
        </span>
      ) : null}
    </form>
  )
}

function AgentField({
  label,
  value,
  fixedProvider,
  onSave,
}: {
  label: string
  value: ProjectAgentChoice
  fixedProvider?: boolean
  onSave: (value: ProjectAgentChoice) => Promise<unknown>
}) {
  const [draft, setDraft] = useState<ProjectAgentChoice | null>(null)
  const shown = draft ?? value
  const set = (patch: Partial<ProjectAgentChoice>) =>
    setDraft({ provider: shown.provider, providerInstanceId: shown.providerInstanceId, model: shown.model, effort: shown.effort, ...patch })
  return (
    <form
      className="brumby-projects-field"
      onSubmit={(event) => {
        event.preventDefault()
        void onSave(shown).then((saved) => {
          if (saved) setDraft(null)
        })
      }}
    >
      <label>{label}</label>
      <span>
        <select
          aria-label={`${label} provider`}
          value={shown.provider}
          disabled={fixedProvider}
          onChange={(event) =>
            set({ provider: event.target.value as ProjectAgentChoice['provider'], model: undefined, effort: undefined, providerInstanceId: undefined })
          }
        >
          {PROVIDERS.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <input aria-label={`${label} model`} placeholder="Default model" value={shown.model ?? ''} onChange={(event) => set({ model: event.target.value })} />
        <input
          aria-label={`${label} effort`}
          placeholder="Default effort"
          value={shown.effort ?? ''}
          onChange={(event) => set({ effort: event.target.value })}
        />
        <input
          aria-label={`${label} account`}
          placeholder="Default account"
          value={shown.providerInstanceId ?? ''}
          onChange={(event) => set({ providerInstanceId: event.target.value })}
        />
      </span>
      {draft ? (
        <span>
          <button type="submit">Save</button>
          <button type="button" onClick={() => setDraft(null)}>
            Cancel
          </button>
        </span>
      ) : null}
    </form>
  )
}

function AddLine({ label, button, onAdd }: { label: string; button: string; onAdd: (text: string) => Promise<unknown> }) {
  const [text, setText] = useState('')
  return (
    <form
      className="brumby-projects-add"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim())
          void onAdd(text.trim()).then((added) => {
            if (added) setText('')
          })
      }}
    >
      <input aria-label={label} placeholder={label} value={text} onChange={(event) => setText(event.target.value)} />
      <button type="submit" disabled={!text.trim()}>
        {button}
      </button>
    </form>
  )
}

type PanelProps = {
  project: ProjectView
  view: ProjectsView
  service: PluginProjectsService
  visible: boolean
  doing: Record<string, string>
  open?: (session: ProjectSessionRef) => void
  /** Shows one of the side panel's tabs, or a thread in it. */ show: (tab: ProjectTab, thread?: string) => void
}

/** Something a turn stopped for. Answering here is the same as answering in the session. */
function Ask({ ask, onAnswer, open }: { ask: ProjectAsk; onAnswer: (answer: ProjectAnswer) => void; open?: () => void }) {
  const [state, setState] = useState(() => initialQuestionState(ask.questions ?? []))
  const answer = (value: Omit<ProjectAnswer, 'ask' | 'token'>) => onAnswer({ ask: ask.id, token: ask.token, ...value })
  const values = (index: number) => {
    const typed = state.freeformAnswers[index]?.trim(),
      chosen = state.selections[index] ?? []
    return typed ? (ask.questions![index]!.multiSelect ? [...chosen, typed] : [typed]) : chosen
  }
  const ready = ask.questions?.every((question, index) => question.required === false || values(index).length > 0)
  const reject = (
    <button type="button" onClick={() => answer({ response: 'reject' })}>
      {ask.questions ? 'Skip' : 'Reject'}
    </button>
  )
  return (
    <div className="brumby-projects-ask" role="group" aria-label={ask.title}>
      <strong>{ask.title}</strong>
      {ask.detail ? <p>{ask.detail}</p> : null}
      {ask.command ? <pre>{ask.command}</pre> : null}
      {ask.diff ? <pre>{ask.diff}</pre> : null}
      {ask.plan ? (
        <div className="brumby-projects-text">
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{ask.plan}</ReactMarkdown>
        </div>
      ) : null}
      {ask.inChat ? (
        <p>
          This one has to be answered in its session.{' '}
          {open ? (
            <button type="button" onClick={open}>
              Open the session
            </button>
          ) : null}
        </p>
      ) : ask.questions ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            answer({ answers: Object.fromEntries(ask.questions!.map((question, index) => [question.id ?? question.question, values(index)])) })
          }}
        >
          {ask.questions.map((question, index) => (
            <fieldset key={index}>
              <legend>{question.question}</legend>
              {question.options.map((option) => {
                const value = option.value ?? option.label,
                  chosen = state.selections[index] ?? []
                return (
                  <label key={value}>
                    <input
                      type={question.multiSelect ? 'checkbox' : 'radio'}
                      name={`${ask.id}-${index}`}
                      checked={chosen.includes(value)}
                      onChange={() =>
                        setState({
                          selections: {
                            ...state.selections,
                            [index]: question.multiSelect ? (chosen.includes(value) ? chosen.filter((item) => item !== value) : [...chosen, value]) : [value],
                          },
                          freeformAnswers: question.multiSelect ? state.freeformAnswers : { ...state.freeformAnswers, [index]: '' },
                        })
                      }
                    />{' '}
                    {option.label}
                    {option.description ? <small> {option.description}</small> : null}
                  </label>
                )
              })}
              {question.allowFreeform ? (
                <input
                  aria-label={`Your answer: ${question.question}`}
                  placeholder="Your own answer"
                  value={state.freeformAnswers[index] ?? ''}
                  onChange={(event) => setState({ ...state, freeformAnswers: { ...state.freeformAnswers, [index]: event.target.value } })}
                />
              ) : null}
            </fieldset>
          ))}
          <span className="brumby-projects-toolbar">
            <button type="submit" disabled={!ready}>
              Answer
            </button>
            {reject}
          </span>
        </form>
      ) : (
        <span className="brumby-projects-toolbar">
          {ask.careful ? (
            <>
              {reject}
              <Confirm label="Allow" sure="Click again to allow" onConfirm={() => answer({ response: 'once' })} />
            </>
          ) : (
            <>
              <button type="button" data-primary onClick={() => answer({ response: 'once' })}>
                Allow
              </button>
              {ask.always ? (
                <button type="button" onClick={() => answer({ response: 'always' })}>
                  Always allow
                </button>
              ) : null}
              {reject}
            </>
          )}
        </span>
      )}
    </div>
  )
}

const GROUP_ICON: Record<ThreadGroup, LucideIcon> = {
  waiting: MessageCircleQuestion,
  review: GitPullRequest,
  working: CircleDashed,
  landing: Rocket,
  idle: Square,
  resolved: Check,
}
const GroupIcon = ({ group }: { group: ThreadGroup }) => {
  const Icon = GROUP_ICON[group]
  return <Icon className="brumby-projects-status" data-group={group} aria-hidden />
}
const Dots = () => (
  <i className="brumby-projects-dots" aria-label="Working">
    <b />
    <b />
    <b />
  </i>
)

/** A small menu that closes when it is left, chosen from, or dismissed. */
function Menu({ label, trigger, children, align, onOpen }: { label: string; trigger: ReactNode; children: ReactNode; align?: 'end'; onOpen?: () => void }) {
  const box = useRef<HTMLDetailsElement>(null)
  const close = () => {
    if (box.current) box.current.open = false
  }
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (box.current?.open && !box.current.contains(event.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [])
  return (
    <details
      ref={box}
      className="brumby-projects-menu"
      onToggle={(event) => {
        if (event.currentTarget.open) onOpen?.()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && box.current?.open) {
          event.stopPropagation()
          close()
          box.current.querySelector('summary')?.focus()
        }
      }}
    >
      <summary aria-label={label}>{trigger}</summary>
      <div
        data-align={align}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('[data-close]')) close()
        }}
      >
        {children}
      </div>
    </details>
  )
}

function Composer({
  label,
  placeholder,
  value,
  onChange,
  onSend,
  disabled,
  working,
  onStop,
  focusKey,
}: {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  onSend: () => void
  disabled: boolean
  working: boolean
  onStop: () => void
  focusKey?: unknown
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const area = box.current
    if (area) {
      area.style.height = 'auto'
      area.style.height = `${Math.min(area.scrollHeight, 220)}px`
    }
  }, [value])
  useEffect(() => {
    if (focusKey) box.current?.focus()
  }, [focusKey])
  return (
    <form
      className="brumby-projects-composer"
      onSubmit={(event) => {
        event.preventDefault()
        onSend()
      }}
    >
      <textarea
        ref={box}
        aria-label={label}
        rows={1}
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            onSend()
          }
        }}
      />
      {working ? (
        <button type="button" aria-label="Stop" title="Stop" onClick={onStop}>
          <Square aria-hidden />
        </button>
      ) : null}
      <button type="submit" aria-label="Send" title="Send" data-primary disabled={!value.trim() || disabled}>
        <ArrowUp aria-hidden />
      </button>
    </form>
  )
}

/** Beside a message: when it was said, and what can be done with it. */
function MessageTools({ text, at, onReply }: { text: string; at?: number; onReply: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <span className="brumby-projects-tools">
      {at ? <small>{whenText(at, Date.now())}</small> : null}
      <button type="button" aria-label="Reply to this" title="Reply" onClick={onReply}>
        <Reply aria-hidden />
      </button>
      <button
        type="button"
        aria-label="Copy"
        title="Copy"
        onBlur={() => setCopied(false)}
        onClick={() => {
          void navigator.clipboard.writeText(text).then(
            () => setCopied(true),
            () => {},
          )
        }}
      >
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      </button>
    </span>
  )
}

function ThreadLinks({
  label,
  threads,
  project,
  doing,
  show,
}: Pick<PanelProps, 'project' | 'doing' | 'show'> & { label: string; threads: { id?: string; title: string }[] }) {
  return (
    <div className="brumby-projects-links">
      <p>{label}</p>
      <ul>
        {threads.map((item, at) => {
          const thread = project.threads.find((known) => known.id === item.id)
          if (!thread)
            return (
              <li key={at}>
                <small>{item.title} (deleted)</small>
              </li>
            )
          const group = project.groups[thread.id]!
          return (
            <li key={at}>
              <GroupIcon group={group} />
              <button
                type="button"
                className="brumby-projects-link"
                title={threadNote(project, thread, doing[thread.id])}
                onClick={() => show('overview', thread.id)}
              >
                {thread.title}
              </button>
              {group === 'working' ? <Dots /> : null}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** What a new project offers before anything has been said. */
function Welcome({ project, view, service, show, onPlan }: PanelProps & { onPlan: () => void }) {
  const [recent, setRecent] = useState<RecentSession[] | null>(null),
    [error, setError] = useState('')
  const load = () => {
    setError('')
    void service.recent(project.id).then(setRecent, (reason) => setError(reason instanceof Error ? reason.message : String(reason)))
  }
  return (
    <div className="brumby-projects-welcome">
      <h2>{WELCOME_TITLE}</h2>
      <p>{WELCOME}</p>
      <div className="brumby-projects-chips">
        <Menu
          label="Pick up recent work"
          onOpen={load}
          trigger={
            <span>
              <History aria-hidden />
              Pick up recent work
            </span>
          }
        >
          {error ? (
            <p role="alert">{error}</p>
          ) : !recent ? (
            <p>Loading…</p>
          ) : !recent.length ? (
            <p>No recent session to pick up here.</p>
          ) : (
            recent.map(({ title, at, ...session }) => (
              <button
                key={session.sessionId}
                type="button"
                data-close
                onClick={() => {
                  void view.run({ type: 'pick-up', project: project.id, session: { ...session, title } })
                }}
              >
                <span>{title}</span>
                <small>
                  {session.provider} · {age(at, Date.now())}
                </small>
              </button>
            ))
          )}
        </Menu>
        <Menu
          label="Add a repository"
          trigger={
            <span>
              <FolderGit2 aria-hidden />
              Add a repo
            </span>
          }
        >
          <AddLine
            label="Absolute path of a repository"
            button="Add"
            onAdd={(path) => view.run({ type: 'update', project: project.id, patch: { repositories: [...project.repositories, path] } })}
          />
          {project.repositories.map((item) => (
            <p key={item}>
              <code>{shortPath(item)}</code>
            </p>
          ))}
        </Menu>
        <button type="button" onClick={onPlan}>
          <ListChecks aria-hidden />
          Make a plan
        </button>
        <button type="button" onClick={() => show('schedules')}>
          <CalendarClock aria-hidden />
          Schedule something
        </button>
      </div>
    </div>
  )
}

/** A conversation with its box: the coordinator's, or one thread's. */
function Conversation(props: PanelProps & { thread: ProjectThread | null }) {
  const { project, view, service, visible, doing, open, show, thread } = props
  const owner = thread ?? project.coordinator
  const turn: ProjectTurn = owner.turn,
    working = turn.state === 'running' && !(thread && project.interrupted.includes(thread.id))
  const { conversation, error } = useConversation(service, project.id, thread?.id ?? null, {
    active: visible,
    working,
    stamp: `${turn.state}${turn.at}${owner.session?.sessionId ?? ''}`,
  })
  const [reply, setReply] = useState(''),
    [focus, setFocus] = useState(0),
    [hinted, setHinted] = useState(false)
  const text = thread ? reply : view.draft,
    setText = thread ? setReply : view.setDraft
  const log = useRef<HTMLDivElement>(null),
    stuck = useRef(true)
  const session = owner.session,
    openSession = session && open ? () => open(session) : undefined
  const items = useMemo(() => talkItems(conversation?.entries ?? [], Date.now()), [conversation])
  useLayoutEffect(() => {
    const box = log.current
    if (box && stuck.current) box.scrollTop = box.scrollHeight
  }, [conversation, turn.asks, turn.state, owner.queue.length])
  const write = (next: string) => {
    setText(next)
    setFocus(focus + 1)
  }
  const send = () => {
    if (text.trim() && !view.busy)
      void view
        .run(thread ? { type: 'message-thread', project: project.id, thread: thread.id, text } : { type: 'message', project: project.id, text })
        .then((sent) => {
          if (sent) {
            stuck.current = true
            setText('')
          }
        })
  }
  const quote = (value: string) =>
    write(
      `${value
        .split('\n')
        .slice(0, 6)
        .map((line) => `> ${line}`)
        .join('\n')}\n\n${text}`,
    )
  // One component for the conversation's life: a new one per render would replace the links under the pointer.
  const showRef = useRef(show)
  showRef.current = show
  const [link] = useState(
    () =>
      ({ href, children }: { href?: string; children?: ReactNode }) =>
        href?.startsWith('#project-') ? (
          <button type="button" className="brumby-projects-link" onClick={() => showRef.current(TABS.find((tab) => href === `#project-${tab}`) ?? 'context')}>
            {children}
          </button>
        ) : (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        ),
  )
  // Said once, for the first thread, while there is something to follow.
  const first = !thread && !hinted && project.threads.length === 1 && project.groups[project.threads[0]!.id] === 'working' ? project.threads[0]! : null
  const tasks = conversation?.tasks ?? []
  return (
    <section className="brumby-projects-chat" aria-label={thread ? thread.title : 'Coordinator'}>
      <div
        ref={log}
        className="brumby-projects-log"
        role="log"
        aria-label={thread ? `${thread.title} conversation` : 'Coordinator conversation'}
        onScroll={(event) => {
          const box = event.currentTarget
          stuck.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40
        }}
      >
        <div>
          {conversation?.cut ? (
            <p className="brumby-projects-muted">
              Earlier messages are in the session.{' '}
              {openSession ? (
                <button type="button" className="brumby-projects-link" onClick={openSession}>
                  Open it
                </button>
              ) : null}
            </p>
          ) : thread ? (
            <p className="brumby-projects-rule">
              <span>Working in {shortPath(thread.worktree?.path || thread.cwd) || 'the project folder'}</span>
            </p>
          ) : (
            <Welcome {...props} onPlan={() => write('Make a plan for ')} />
          )}
          {items.map((item) =>
            item.kind === 'time' ? (
              <p key={item.id} className="brumby-projects-rule">
                <span>{item.text}</span>
              </p>
            ) : item.kind === 'threads' ? (
              <ThreadLinks key={item.id} label={item.label} threads={item.threads} project={project} doing={doing} show={show} />
            ) : item.kind === 'note' ? (
              item.detail ? (
                <details key={item.id} className="brumby-projects-note">
                  <summary>
                    {item.text}
                    <ChevronRight aria-hidden />
                  </summary>
                  <p>{item.detail}</p>
                </details>
              ) : (
                <p key={item.id} className="brumby-projects-muted">
                  {item.text}
                </p>
              )
            ) : (
              <article key={item.id} data-who={item.kind} className="brumby-projects-text">
                <MessageTools text={item.text} at={item.at} onReply={() => quote(item.text)} />
                {item.kind === 'agent' ? (
                  <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: link }}>
                    {item.text}
                  </ReactMarkdown>
                ) : (
                  item.text
                )}
              </article>
            ),
          )}
          {thread && !session ? (
            <article data-who="user" className="brumby-projects-text">
              {thread.task}
            </article>
          ) : null}
          {first ? (
            <div className="brumby-projects-card">
              <strong>The work happens in its thread</strong>
              <button type="button" aria-label="Dismiss" onClick={() => setHinted(true)}>
                <X aria-hidden />
              </button>
              <p>The result comes back here when it is done. Open the thread to follow along or steer it.</p>
              <p>
                <Dots /> {threadNote(project, first, doing[first.id])}
              </p>
            </div>
          ) : null}
          {tasks.length ? (
            <ul className="brumby-projects-tasks" aria-label="Checklist">
              {tasks.map((task, at) => (
                <li key={at} data-state={task.state}>
                  {task.state === 'done' ? <Check aria-hidden /> : task.state === 'doing' ? <CircleDashed aria-hidden /> : <Square aria-hidden />}
                  {task.text}
                </li>
              ))}
            </ul>
          ) : null}
          {owner.queue.map((item, at) => (
            <article key={`q${at}`} data-who="user" data-queued className="brumby-projects-text">
              {item}
              <small>{working ? 'Sent when this turn ends' : 'Sending'}</small>
            </article>
          ))}
          {error ? (
            <p role="alert">Could not read the conversation: {error}</p>
          ) : !conversation && session ? (
            <p className="brumby-projects-muted">Loading…</p>
          ) : null}
          {turn.error ? (
            <p role="alert">
              <CircleAlert aria-hidden />
              {turn.error}
              {session && !owner.continueAt && project.status === 'active' ? (
                <button
                  type="button"
                  title="A new session that is told how this one ended"
                  onClick={() => {
                    void view.run(
                      thread ? { type: 'restart-thread', project: project.id, thread: thread.id } : { type: 'restart-coordinator', project: project.id },
                    )
                  }}
                >
                  Restart
                </button>
              ) : null}
            </p>
          ) : null}
          {turn.answerError ? (
            <p role="alert">
              <CircleAlert aria-hidden />
              Your answer did not go through: {turn.answerError}
            </p>
          ) : null}
          {turn.asks?.map((ask) => (
            <Ask
              key={ask.token || ask.id}
              ask={ask}
              open={openSession}
              onAnswer={(answer) => {
                void view.run({ type: 'answer', project: project.id, ...(thread ? { thread: thread.id } : {}), answer })
              }}
            />
          ))}
          {working && !turn.needsInput ? (
            <p className="brumby-projects-doing" role="status">
              <Dots />
              <span>{conversation?.doing ?? 'Working'}</span>
            </p>
          ) : null}
          {thread ? null : <Proposals {...props} />}
        </div>
      </div>
      {project.status !== 'active' ? (
        <div className="brumby-projects-held" role="status">
          <span>This project is {project.status}: no turns start and its schedules are off.</span>
          <button
            type="button"
            data-primary
            disabled={view.busy}
            onClick={() => {
              void view.run({ type: 'resume', project: project.id })
            }}
          >
            {project.status === 'paused' ? 'Resume' : 'Unarchive'}
          </button>
        </div>
      ) : (
        <Composer
          label={thread ? `Message ${thread.title}` : 'Message the coordinator'}
          placeholder={thread ? 'Reply in thread' : 'Ask a question or start a task…'}
          value={text}
          onChange={setText}
          onSend={send}
          disabled={false}
          working={working}
          focusKey={focus}
          onStop={() => {
            void view.run(thread ? { type: 'stop-thread', project: project.id, thread: thread.id } : { type: 'stop-coordinator', project: project.id })
          }}
        />
      )}
    </section>
  )
}

/** What the coordinator has proposed and only a person can accept. */
function Proposals(props: PanelProps) {
  const { project, view } = props
  return (
    <>
      {project.setup.length ? <Setup {...props} /> : null}
      {project.suggestions.length ? (
        <section className="brumby-projects-card">
          <strong>Suggested threads</strong>
          <ul>
            {project.suggestions.map((item) => (
              <li key={item.id}>
                <details>
                  <summary>{item.title}</summary>
                  <p className="brumby-projects-pre">{item.task}</p>
                </details>
                <button
                  type="button"
                  disabled={view.busy}
                  onClick={() => {
                    void view.run({ type: 'start-suggestion', project: project.id, suggestion: item.id })
                  }}
                >
                  Start
                </button>
                <button
                  type="button"
                  data-quiet
                  aria-label={`Dismiss ${item.title}`}
                  onClick={() => {
                    void view.run({ type: 'dismiss-suggestion', project: project.id, suggestion: item.id })
                  }}
                >
                  <X aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          {project.suggestions.length > 1 ? (
            <button
              type="button"
              disabled={view.busy}
              onClick={() => {
                void view.run({ type: 'start-all-suggestions', project: project.id })
              }}
            >
              Start all {project.suggestions.length}
            </button>
          ) : null}
        </section>
      ) : null}
    </>
  )
}

function ThreadRow({ thread, project, view, doing, open, show }: PanelProps & { thread: ProjectThread }) {
  const group = project.groups[thread.id]!
  return (
    <li className="brumby-projects-row">
      <button type="button" onClick={() => show('overview', thread.id)}>
        <GroupIcon group={group} />
        <span>
          <strong>{thread.title}</strong>
          <small>{threadNote(project, thread, doing[thread.id])}</small>
        </span>
        <small>
          {thread.pr ? `#${thread.pr.number} · ` : ''}
          {age(thread.activeAt, Date.now())}
        </small>
      </button>
      <ThreadMenu thread={thread} project={project} view={view} open={open} />
    </li>
  )
}

function ThreadMenu({
  thread,
  project,
  view,
  open,
  children,
}: Pick<PanelProps, 'project' | 'view' | 'open'> & { thread: ProjectThread; children?: ReactNode }) {
  const group = project.groups[thread.id]!
  const act = (type: 'resolve-thread' | 'reopen-thread' | 'stop-thread') => () => {
    void view.run({ type, project: project.id, thread: thread.id })
  }
  return (
    <Menu label={`Actions for ${thread.title}`} align="end" trigger={<Ellipsis aria-hidden />}>
      {thread.session && open ? (
        <button type="button" data-close onClick={() => open(thread.session!)}>
          Open its session
        </button>
      ) : null}
      {thread.pr ? (
        <a data-close href={thread.pr.url} target="_blank" rel="noreferrer">
          Pull request #{thread.pr.number}
        </a>
      ) : null}
      {group === 'working' ? (
        <button type="button" data-close onClick={act('stop-thread')}>
          Stop
        </button>
      ) : thread.turn.needsInput ? null : (
        <button type="button" data-close onClick={act(group === 'resolved' ? 'reopen-thread' : 'resolve-thread')}>
          {group === 'resolved' ? 'Reopen' : 'Mark resolved'}
        </button>
      )}
      {children}
      {thread.session && project.status === 'active' ? (
        <Confirm
          label="Restart in a new session"
          sure="Click again; it is told how this one ended"
          onConfirm={() => {
            void view.run({ type: 'restart-thread', project: project.id, thread: thread.id })
          }}
        />
      ) : null}
      <Confirm
        label="Delete thread"
        sure="Click again to delete; its session stays"
        onConfirm={() => {
          void view.run({ type: 'delete-thread', project: project.id, thread: thread.id }).then((deleted) => {
            if (deleted && view.reading === thread.id) view.read(null)
          })
        }}
      />
    </Menu>
  )
}

function ThreadPane(props: PanelProps & { thread: ProjectThread }) {
  const { thread, project, view, open } = props
  const [details, setDetails] = useState(false)
  const update = (patch: Extract<Parameters<typeof view.run>[0], { type: 'update-thread' }>['patch']) =>
    view.run({ type: 'update-thread', project: project.id, thread: thread.id, patch })
  return (
    <>
      <header className="brumby-projects-thread">
        <button type="button" data-quiet aria-label="Back to threads" onClick={() => view.read(null)}>
          <ChevronLeft aria-hidden />
        </button>
        <GroupIcon group={project.groups[thread.id]!} />
        <strong>{thread.title}</strong>
        <small>{thread.agent.provider}</small>
        {thread.pr ? (
          <a href={thread.pr.url} target="_blank" rel="noreferrer">
            #{thread.pr.number}
          </a>
        ) : null}
        <ThreadMenu thread={thread} project={project} view={view} open={open}>
          <button type="button" data-close onClick={() => setDetails(!details)}>
            {details ? 'Hide task and settings' : 'Task and settings'}
          </button>
        </ThreadMenu>
      </header>
      {details ? (
        <div className="brumby-projects-body">
          <p className="brumby-projects-pre">{thread.task}</p>
          <small>
            {thread.worktree?.path || thread.cwd}
            {thread.worktree?.branch ? ` on ${thread.worktree.branch}` : ''}
          </small>
          <Field label="Title" value={thread.title} max={120} onSave={(title) => update({ title })} />
          <Field label="Model" value={thread.agent.model ?? ''} placeholder="Provider default" onSave={(model) => update({ model })} />
          <Field label="Effort" value={thread.agent.effort ?? ''} placeholder="Provider default" onSave={(effort) => update({ effort })} />
          {thread.agent.provider === 'claude' ? (
            <PermissionMode
              value={thread.agent.permissionMode}
              onChange={(permissionMode) => {
                void update({ permissionMode })
              }}
            />
          ) : null}
          <label>
            <input
              type="checkbox"
              checked={!thread.unwatched}
              onChange={(event) => {
                void update({ watch: event.target.checked })
              }}
            />{' '}
            Wake it when its pull request fails checks or gets a review
          </label>
          <span>
            <button type="button" onClick={() => setDetails(false)}>
              Back to the conversation
            </button>
          </span>
        </div>
      ) : (
        <Conversation key={thread.id} {...props} thread={thread} />
      )}
    </>
  )
}

const PermissionMode = ({ value, onChange }: { value: string | undefined; onChange: (mode: string) => void }) => (
  <div className="brumby-projects-field">
    <label htmlFor="brumby-projects-mode">Permissions (Claude)</label>
    <select id="brumby-projects-mode" value={value || 'default'} onChange={(event) => onChange(event.target.value)}>
      {PERMISSION_MODES.map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
      {PERMISSION_MODES.some(([id]) => id === (value || 'default')) ? null : <option value={value}>{permissionLabel(value)}</option>}
    </select>
  </div>
)

function NewThread({ project, view, onDone }: PanelProps & { onDone: () => void }) {
  const [title, setTitle] = useState(''),
    [task, setTask] = useState(''),
    [provider, setProvider] = useState(''),
    [repository, setRepository] = useState(''),
    [base, setBase] = useState(''),
    [worktree, setWorktree] = useState(true)
  return (
    <form
      className="brumby-projects-stack brumby-projects-card"
      aria-label="New thread"
      onSubmit={(event) => {
        event.preventDefault()
        void view
          .run({
            type: 'start-thread',
            project: project.id,
            title,
            task,
            ...(repository ? { repository } : {}),
            ...(base.trim() ? { base } : {}),
            ...(worktree ? {} : { worktree: false }),
            ...(provider ? { agent: { provider: provider as ProjectAgentChoice['provider'] } } : {}),
          })
          .then((started) => {
            if (started) onDone()
          })
      }}
    >
      <input aria-label="Thread title" placeholder="Title" autoFocus value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} />
      <textarea
        aria-label="Thread task"
        rows={3}
        placeholder="What should it do, and how will you know it worked?"
        value={task}
        onChange={(event) => setTask(event.target.value)}
      />
      <span className="brumby-projects-toolbar">
        <select aria-label="Thread provider" value={provider} onChange={(event) => setProvider(event.target.value)}>
          <option value="">Project default ({project.threadDefaults.provider})</option>
          {PROVIDERS.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        {project.repositories.length > 1 ? (
          <select aria-label="Thread repository" value={repository} onChange={(event) => setRepository(event.target.value)}>
            <option value="">{project.repositories[0]!.split('/').at(-1)}</option>
            {project.repositories.slice(1).map((item) => (
              <option key={item} value={item}>
                {item.split('/').at(-1)}
              </option>
            ))}
          </select>
        ) : null}
        {project.repositories.length ? (
          <>
            <label>
              <input type="checkbox" checked={worktree} onChange={(event) => setWorktree(event.target.checked)} /> Own worktree
            </label>
            {worktree ? (
              <input aria-label="Start from branch" placeholder="From the default branch" value={base} onChange={(event) => setBase(event.target.value)} />
            ) : null}
          </>
        ) : null}
      </span>
      <span className="brumby-projects-toolbar">
        <button type="submit" data-primary disabled={!title.trim() || !task.trim() || view.busy}>
          Start thread
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </span>
    </form>
  )
}

function Setup({ project, view }: PanelProps) {
  const [skipped, setSkipped] = useState<string[]>([])
  const chosen = project.setup.filter((item) => !skipped.includes(item.id))
  return (
    <section className="brumby-projects-card">
      <strong>Recommended setup</strong>
      {project.setup.map((item) => {
        const { text, detail } = setupText(item)
        return (
          <label key={item.id}>
            <input
              type="checkbox"
              checked={!skipped.includes(item.id)}
              onChange={() => setSkipped(skipped.includes(item.id) ? skipped.filter((id) => id !== item.id) : [...skipped, item.id])}
            />{' '}
            <span>
              {text}
              <small>{detail}</small>
            </span>
          </label>
        )
      })}
      <span className="brumby-projects-toolbar">
        <button
          type="button"
          data-primary
          disabled={!chosen.length || view.busy}
          onClick={() => {
            void view.run({ type: 'apply-setup', project: project.id, items: chosen.map((item) => item.id) })
          }}
        >
          Update setup
        </button>
        <button
          type="button"
          onClick={() => {
            void view.run({ type: 'apply-setup', project: project.id, items: [] })
          }}
        >
          Dismiss
        </button>
      </span>
    </section>
  )
}

function Threads(props: PanelProps) {
  const { project, view } = props
  const [search, setSearch] = useState(''),
    [adding, setAdding] = useState(false)
  const groups = groupedThreads(project, search)
  return (
    <>
      <div className="brumby-projects-search">
        <Search aria-hidden />
        <input type="search" aria-label="Search threads" placeholder="Search threads" value={search} onChange={(event) => setSearch(event.target.value)} />
        <button
          type="button"
          data-quiet
          aria-label="New thread"
          title="New thread"
          aria-expanded={adding}
          disabled={project.status !== 'active'}
          onClick={() => setAdding(!adding)}
        >
          <Plus aria-hidden />
        </button>
      </div>
      {adding ? <NewThread {...props} onDone={() => setAdding(false)} /> : null}
      {groups.map(({ group, label, threads }) => {
        const closed = view.folded.includes(group) && !search
        return (
          <section key={group} className="brumby-projects-group">
            <button type="button" data-quiet aria-expanded={!closed} onClick={() => view.fold(group)}>
              {label} · {threads.length}
              <ChevronRight aria-hidden />
            </button>
            {closed ? null : (
              <ul>
                {threads.map((item) => (
                  <ThreadRow key={item.id} thread={item} {...props} />
                ))}
              </ul>
            )}
          </section>
        )
      })}
      {groups.length ? null : (
        <p className="brumby-projects-empty">
          {search ? `No thread matches "${search}".` : 'No threads yet. Each piece of work the coordinator hands out appears here.'}
        </p>
      )}
    </>
  )
}

function Files({ project, view }: PanelProps) {
  const [status, setStatus] = useState(''),
    [clashes, setClashes] = useState<File[]>([])
  const files = view.detail?.files ?? []
  const clash = clashes[0]
  const upload = async (chosen: File[], replace: boolean) => {
    const taken = replace ? [] : chosen.filter((file) => files.some((item) => item.name === file.name)),
      said: string[] = []
    setClashes(replace ? clashes.filter((file) => !chosen.includes(file)) : taken)
    for (const file of chosen.filter((item) => !taken.includes(item))) {
      setStatus(`Uploading ${file.name}`)
      said.push(
        await uploadProjectFile(project.id, file, replace).then(
          (result) => result.message,
          (error) => `${file.name}: ${error instanceof Error ? error.message : String(error)}`,
        ),
      )
    }
    setStatus(said.join(' · '))
    view.refresh()
  }
  const remove = (path: string) => (
    <Confirm
      label="Remove"
      sure="Click again to remove"
      onConfirm={() => {
        void view.run({ type: 'detach', project: project.id, path })
      }}
    />
  )
  return (
    <section>
      <h3>Files</h3>
      <ul>
        {files.map((file) => (
          <li key={file.name} className="brumby-projects-item">
            <a href={projectFileUrl(project.id, file.name)} download={file.name}>
              {file.name}
            </a>
            <small>
              {Math.max(1, Math.round(file.bytes / 1024))} KB{file.from ? ` · from ${file.from}` : ''}
            </small>
            <span className="brumby-projects-grow" />
            {remove(file.name)}
          </li>
        ))}
        {project.folders.map((item) => (
          <li key={item} className="brumby-projects-item">
            <code title={item}>{shortPath(item)}</code>
            {remove(item)}
          </li>
        ))}
      </ul>
      <label className="brumby-projects-upload">
        <Upload aria-hidden />
        Upload files
        <input
          type="file"
          multiple
          onChange={(event) => {
            const chosen = [...(event.target.files ?? [])]
            event.target.value = ''
            if (chosen.length) void upload(chosen, false)
          }}
        />
      </label>
      {clash ? (
        <p role="alert">
          The project already has {clash.name}.{' '}
          <button
            type="button"
            onClick={() => {
              void upload([clash], true)
            }}
          >
            Replace it
          </button>{' '}
          <button type="button" onClick={() => setClashes(clashes.slice(1))}>
            Keep it
          </button>
        </p>
      ) : status ? (
        <p role="status">{status}</p>
      ) : null}
      <AddLine
        label="Path on this machine: a file is copied, a folder is read in place"
        button="Attach"
        onAdd={(path) => view.run({ type: 'attach', project: project.id, path })}
      />
    </section>
  )
}

function Note({ note, project, view }: PanelProps & { note: ProjectNote }) {
  const [editing, setEditing] = useState<{ text: string; sha256: string } | null>(null)
  return (
    <li>
      <details>
        <summary>{note.name === 'MEMORY.md' ? 'MEMORY.md (index)' : note.title}</summary>
        {editing ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void view.run({ type: 'save-note', project: project.id, name: note.name, content: editing.text, sha256: editing.sha256 }).then((saved) => {
                if (saved) setEditing(null)
              })
            }}
          >
            <textarea
              aria-label={`Edit ${note.name}`}
              rows={10}
              value={editing.text}
              onChange={(event) => setEditing({ ...editing, text: event.target.value })}
            />
            <span>
              {note.sha256 !== editing.sha256 ? 'It changed since you started. ' : ''}
              <button type="submit">Save</button>
              <button type="button" onClick={() => setEditing(null)}>
                Cancel
              </button>
            </span>
          </form>
        ) : (
          <>
            <pre>{note.content}</pre>
            <button type="button" onClick={() => setEditing({ text: note.content, sha256: note.sha256 })}>
              Edit
            </button>
            {note.name === 'MEMORY.md' ? null : (
              <Confirm
                label="Forget"
                sure="Click again to forget"
                onConfirm={() => {
                  void view.run({ type: 'forget', project: project.id, name: note.name })
                }}
              />
            )}
          </>
        )}
      </details>
    </li>
  )
}

function Context(props: PanelProps) {
  const { project, view } = props
  const { detail } = view
  const update = (patch: Parameters<typeof view.run>[0] extends infer O ? (O extends { type: 'update'; patch: infer P } ? P : never) : never) =>
    view.run({ type: 'update', project: project.id, patch })
  return (
    <>
      <Field label="Goal" value={project.goal} max={2000} onSave={(goal) => update({ goal })} />
      <Field
        label="Instructions for every session"
        value={project.instructions}
        rows={8}
        max={INSTRUCTIONS_MAX_CHARS}
        onSave={(instructions) => update({ instructions })}
      />
      <section>
        <h3>Repositories</h3>
        <ul>
          {project.repositories.map((item) => (
            <li key={item} className="brumby-projects-item">
              <code title={item}>{shortPath(item)}</code>
              <Confirm
                label="Remove"
                sure="Click again to remove"
                onConfirm={() => {
                  void update({ repositories: project.repositories.filter((value) => value !== item) })
                }}
              />
            </li>
          ))}
        </ul>
        <AddLine label="Absolute path of a repository" button="Add" onAdd={(path) => update({ repositories: [...project.repositories, path] })} />
      </section>
      <Files {...props} />
      <section>
        <h3>Memory</h3>
        {detail?.notes.length ? (
          <ul>
            {detail.notes.map((note) => (
              <Note key={note.name} note={note} {...props} />
            ))}
          </ul>
        ) : (
          <p className="brumby-projects-muted">{detail ? 'Nothing remembered yet.' : 'Loading…'}</p>
        )}
      </section>
    </>
  )
}

function Schedules({ project, view }: PanelProps) {
  const [draft, setDraft] = useState({ name: '', when: '', prompt: '' })
  const field = (key: keyof typeof draft, label: string) => (
    <input aria-label={label} placeholder={label} value={draft[key]} onChange={(event) => setDraft({ ...draft, [key]: event.target.value })} />
  )
  return (
    <>
      {view.detail?.schedules.length ? (
        <ul>
          {view.detail.schedules.map((item) => (
            <li key={item.id}>
              <div className="brumby-projects-thread">
                <label>
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    disabled={project.status !== 'active'}
                    onChange={() => {
                      void view.run({ type: 'toggle-schedule', project: project.id, schedule: item.id })
                    }}
                  />{' '}
                  {item.name}
                </label>
                <small>
                  {item.when}
                  {item.enabled && item.nextRunAt ? ` · next ${whenText(item.nextRunAt, Date.now())}` : ''}
                </small>
                <span className="brumby-projects-grow" />
                <Confirm
                  label="Delete"
                  sure="Click again to delete"
                  onConfirm={() => {
                    void view.run({ type: 'delete-schedule', project: project.id, schedule: item.id })
                  }}
                />
              </div>
              <p>{item.lastError ? `Last run failed: ${item.lastError}` : item.prompt}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="brumby-projects-muted">
          {view.detail ? 'No schedules. The coordinator can propose one; it stays off until you turn it on.' : 'Loading…'}
        </p>
      )}
      {project.coordinator.session ? (
        <form
          className="brumby-projects-stack"
          onSubmit={(event) => {
            event.preventDefault()
            void view.run({ type: 'schedule', project: project.id, ...draft, enabled: true }).then((added) => {
              if (added) setDraft({ name: '', when: '', prompt: '' })
            })
          }}
        >
          <h3>Add a schedule</h3>
          {field('name', 'Name')}
          {field('when', 'When, such as "every weekday at 9am"')}
          {field('prompt', 'What to ask the coordinator')}
          <button type="submit" disabled={!draft.name.trim() || !draft.when.trim() || !draft.prompt.trim() || project.status !== 'active'}>
            Add schedule
          </button>
        </form>
      ) : (
        <p className="brumby-projects-muted">Send the coordinator a message first; schedules go to that conversation.</p>
      )}
    </>
  )
}

function Usage({ view }: PanelProps) {
  const rows = view.detail?.usage
  if (!rows) return <p className="brumby-projects-muted">Loading…</p>
  return (
    <>
      <p>{usageTotal(rows)}</p>
      <table>
        <thead>
          <tr>
            <th>Session</th>
            <th>Provider</th>
            <th>Tokens</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, at) => (
            <tr key={at}>
              <td>{row.label}</td>
              <td>{row.provider}</td>
              <td>{tokensText(row.tokens)}</td>
              <td>{costText(row.cost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="brumby-projects-muted">Read from Analytics, which must have scanned a session since its last turn.</p>
    </>
  )
}

function Settings({ project, view }: PanelProps) {
  const update = (patch: Extract<Parameters<typeof view.run>[0], { type: 'update' }>['patch']) => view.run({ type: 'update', project: project.id, patch })
  return (
    <>
      <Field label="Name" value={project.name} max={80} onSave={(name) => update({ name })} />
      <Field label="Icon" value={project.icon ?? ''} max={8} placeholder="A character or emoji" onSave={(icon) => update({ icon })} />
      <AgentField
        label="Coordinator"
        value={project.coordinator}
        fixedProvider={Boolean(project.coordinator.session)}
        onSave={(coordinator) => update({ coordinator })}
      />
      <AgentField
        label="New threads"
        value={project.threadDefaults}
        onSave={(value) => update({ threadDefaults: { ...value, permissionMode: project.threadDefaults.permissionMode } })}
      />
      <PermissionMode
        value={project.threadDefaults.permissionMode}
        onChange={(permissionMode) => {
          void update({ threadDefaults: { ...project.threadDefaults, permissionMode } })
        }}
      />
      <Field
        label="Setup command, run in each new worktree before its thread starts"
        value={project.setupCommand ?? ''}
        rows={2}
        max={4000}
        placeholder={'npm ci && cp "$BRUMBY_REPOSITORY/.env" .'}
        onSave={(setupCommand) => update({ setupCommand })}
      />
      <p className="brumby-projects-muted">A worktree holds only what is committed. $BRUMBY_REPOSITORY is your own checkout.</p>
      <div className="brumby-projects-field">
        <label htmlFor="brumby-projects-running">Threads working at once</label>
        <input
          id="brumby-projects-running"
          type="number"
          min={1}
          max={RUNNING_MAX}
          value={project.maxRunning}
          onChange={(event) => {
            const maxRunning = event.target.valueAsNumber
            if (maxRunning >= 1 && maxRunning <= RUNNING_MAX) void update({ maxRunning })
          }}
        />
      </div>
      <div className="brumby-projects-field">
        <label htmlFor="brumby-projects-alerts">Notify me about (approvals and questions always do)</label>
        <select
          id="brumby-projects-alerts"
          value={project.alerts}
          onChange={(event) => {
            void update({ alerts: event.target.value as ProjectAlerts })
          }}
        >
          {ALERTS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <div className="brumby-projects-field">
        <label htmlFor="brumby-projects-pulls">Threads open a pull request (they never merge one)</label>
        <select
          id="brumby-projects-pulls"
          value={project.pullRequests}
          onChange={(event) => {
            void update({ pullRequests: event.target.value as ProjectView['pullRequests'] })
          }}
        >
          {PULL_REQUESTS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <label>
        <input
          type="checkbox"
          checked={project.continueOnLimitReset}
          onChange={(event) => {
            void update({ continueOnLimitReset: event.target.checked })
          }}
        />{' '}
        Continue Claude sessions when a usage limit resets
      </label>
      <section className="brumby-projects-toolbar">
        <h3>Coordinator</h3>
        <button
          type="button"
          disabled={project.status !== 'active' || view.busy}
          onClick={() => {
            void view.run({ type: 'explore', project: project.id }).then((asked) => {
              if (asked) view.setTab('overview')
            })
          }}
        >
          Look over the project and propose a setup
        </button>
        {project.coordinator.session ? (
          <Confirm
            label="Restart"
            sure="Click again to start a new conversation"
            onConfirm={() => {
              void view.run({ type: 'restart-coordinator', project: project.id })
            }}
          />
        ) : null}
      </section>
      <section className="brumby-projects-toolbar">
        <h3>Project</h3>
        <button
          type="button"
          onClick={() => {
            void view.run({ type: project.status === 'active' ? 'pause' : 'resume', project: project.id })
          }}
        >
          {project.status === 'active' ? 'Pause' : 'Resume'}
        </button>
        {project.status === 'archived' ? null : (
          <button
            type="button"
            onClick={() => {
              void view.run({ type: 'archive', project: project.id })
            }}
          >
            Archive
          </button>
        )}
        <Confirm
          label="Delete"
          sure="Click again to delete it with its memory and files"
          onConfirm={() => {
            void view.run({ type: 'delete', project: project.id })
          }}
        />
      </section>
    </>
  )
}

function NewProject({ view, repository, onDone }: { view: ProjectsView; repository: string; onDone: () => void }) {
  const [draft, setDraft] = useState({ name: '', goal: '', repositories: repository, provider: 'claude', attach: '', explore: !view.projects.length })
  const [chosen, setChosen] = useState<File[]>([]),
    [failed, setFailed] = useState('')
  const lines = (text: string) =>
    text
      .split('\n')
      .map((item) => item.trim())
      .filter(Boolean)
  const set = (patch: Partial<typeof draft>) => setDraft({ ...draft, ...patch })
  return (
    <form
      className="brumby-projects-stack"
      onSubmit={(event) => {
        event.preventDefault()
        void view
          .run({
            type: 'create',
            name: draft.name,
            goal: draft.goal,
            repositories: lines(draft.repositories),
            coordinator: { provider: draft.provider as ProjectAgentChoice['provider'] },
            attach: lines(draft.attach),
            ...(draft.explore ? { explore: true } : {}),
          })
          .then(async (created) => {
            if (!created?.project) return
            const missed: string[] = []
            for (const file of chosen)
              await uploadProjectFile(created.project, file, false).catch((error) =>
                missed.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`),
              )
            if (missed.length) {
              setFailed(`The project was made. Not uploaded: ${missed.join('; ')}`)
              view.refresh()
            } else onDone()
          })
      }}
    >
      <h3>New project</h3>
      <input aria-label="Name" placeholder="Name" maxLength={80} value={draft.name} onChange={(event) => set({ name: event.target.value })} autoFocus />
      <textarea
        aria-label="Goal"
        placeholder="Goal (optional): what this work is for"
        rows={2}
        maxLength={2000}
        value={draft.goal}
        onChange={(event) => set({ goal: event.target.value })}
      />
      <textarea
        aria-label="Repositories, one path per line"
        placeholder="Repositories, one path per line (optional)"
        rows={2}
        value={draft.repositories}
        onChange={(event) => set({ repositories: event.target.value })}
      />
      <textarea
        aria-label="Files and folders, one path per line"
        placeholder="Files (copied) and folders (read in place), one path per line (optional)"
        rows={2}
        value={draft.attach}
        onChange={(event) => set({ attach: event.target.value })}
      />
      <label className="brumby-projects-upload">
        <Upload aria-hidden />
        {chosen.length ? chosen.map((file) => file.name).join(', ') : 'Upload files'}
        <input type="file" multiple onChange={(event) => setChosen([...(event.target.files ?? [])])} />
      </label>
      {failed ? (
        <p role="alert">
          {failed}{' '}
          <button type="button" onClick={onDone}>
            Open the project
          </button>
        </p>
      ) : null}
      <select aria-label="Coordinator provider" value={draft.provider} onChange={(event) => set({ provider: event.target.value })}>
        {PROVIDERS.map((item) => (
          <option key={item} value={item}>
            Coordinator: {item}
          </option>
        ))}
      </select>
      <label>
        <input type="checkbox" checked={draft.explore} onChange={(event) => set({ explore: event.target.checked })} /> Look it over first and propose a setup
        and threads (uses the coordinator's model)
      </label>
      <span className="brumby-projects-toolbar">
        <button type="submit" data-primary disabled={!draft.name.trim() || view.busy || Boolean(failed)}>
          Create project
        </button>
        {view.projects.length ? (
          <button type="button" onClick={onDone}>
            Cancel
          </button>
        ) : null}
      </span>
    </form>
  )
}

const BODY: Record<(typeof TABS)[number], (props: PanelProps) => ReactNode> = {
  overview: Threads,
  context: Context,
  schedules: Schedules,
  usage: Usage,
  settings: Settings,
}

function ProjectsPanel({ services, useState: useViewState, close, placement }: WebPluginViewProps) {
  const repository = mainCheckout(services.repository?.cwd ?? '')
  const current = services.session?.session
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const update = () => setVisible(!document.hidden)
    update()
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  const view = useProjects({
    service: services.projects!,
    useViewState,
    repository,
    visible,
    session: current?.cwd
      ? {
          provider: current.provider ?? 'claude',
          sessionId: current.sessionId,
          ...(current.providerInstanceId ? { providerInstanceId: current.providerInstanceId } : {}),
          title: current.customTitle || current.summary || undefined,
          cwd: current.cwd,
        }
      : null,
  })
  const navigation = services['session-navigation']
  const open = navigation
    ? (session: ProjectSessionRef) => {
        navigation.open(session)
        if (placement === 'overlay') close()
      }
    : undefined
  const { project, tab } = view
  const doing = useActivity(services.projects!, project, visible)
  const [creating, setCreating] = useState(false)
  // In a narrow panel the conversation and its side take turns.
  const [aside, setAside] = useState(false)
  // On a wide one the side can be put away.
  const [closed, setClosed] = useViewState('sideClosed', false)
  const show = (next: ProjectTab, thread?: string) => {
    setClosed(false)
    view.setTab(next)
    view.read(thread ?? null)
    setAside(true)
  }
  const reading = project?.threads.find((item) => item.id === view.reading)
  const Body = BODY[tab]
  const form = creating || (view.loaded && !view.projects.length && !view.bringing)
  const others = view.projects.reduce((sum, item) => sum + (item.id === project?.id ? 0 : item.waiting), 0)
  const props = project ? { project, view, service: services.projects!, visible, doing, open, show } : null
  const body = (
    <div className="brumby-projects" data-aside={aside || undefined} data-closed={closed || undefined}>
      <header>
        <Menu
          label="Switch project"
          trigger={
            <>
              <strong>{project ? `${project.icon ? `${project.icon} ` : ''}${project.name}` : 'Projects'}</strong>
              {others ? <em title="Waiting on you in other projects">{others}</em> : null}
              <ChevronRight aria-hidden />
            </>
          }
        >
          {view.projects.map((item) => (
            <button
              key={item.id}
              type="button"
              data-close
              aria-current={item.id === project?.id || undefined}
              onClick={() => {
                view.select(item.id)
                setCreating(false)
                setAside(false)
              }}
            >
              <span>
                {item.icon ? `${item.icon} ` : ''}
                {item.name}
              </span>
              {item.status === 'active' ? null : <small>{item.status}</small>}
              {item.waiting ? <em title="Waiting on you">{item.waiting}</em> : null}
            </button>
          ))}
          <hr />
          <button type="button" data-close onClick={() => setCreating(true)}>
            <Plus aria-hidden />
            New project
          </button>
          {current?.cwd ? (
            <button
              type="button"
              data-close
              onClick={() => {
                view.fromSession()
                setCreating(false)
              }}
            >
              <History aria-hidden />
              Bring in the open session
            </button>
          ) : null}
          {view.archivedCount ? (
            <label>
              <input type="checkbox" checked={view.showArchived} onChange={(event) => view.setShowArchived(event.target.checked)} /> Show {view.archivedCount}{' '}
              archived
            </label>
          ) : null}
        </Menu>
        {project ? (
          <small className="brumby-projects-state" data-attention={project.coordinator.turn.needsInput || project.coordinator.turn.error ? true : undefined}>
            {project.coordinator.provider} · {coordinatorLine(project)}
          </small>
        ) : null}
        <span className="brumby-projects-grow" />
        {project?.coordinator.session && open ? (
          <button type="button" data-quiet onClick={() => open(project.coordinator.session!)}>
            Open session
          </button>
        ) : null}
        {project && !form ? (
          <button type="button" className="brumby-projects-narrow" onClick={() => setAside(!aside)}>
            {aside ? 'Conversation' : `Threads${project.waiting ? ` · ${project.waiting} waiting` : ''}`}
          </button>
        ) : null}
        {project && !form ? (
          <button
            type="button"
            data-quiet
            className="brumby-projects-wide"
            aria-pressed={!closed}
            aria-label={closed ? `Show the side panel${project.waiting ? `; ${project.waiting} waiting on you` : ''}` : 'Hide the side panel'}
            title={closed ? 'Show the side panel' : 'Hide the side panel'}
            onClick={() => setClosed(!closed)}
          >
            <PanelRight aria-hidden />
            {closed && project.waiting ? <i /> : null}
          </button>
        ) : null}
        {placement === 'overlay' ? (
          <button type="button" data-quiet aria-label="Close" onClick={close}>
            <X aria-hidden />
          </button>
        ) : null}
      </header>
      {view.problems.map((problem) => (
        <p key={problem} role="alert">
          {problem}
        </p>
      ))}
      {view.notice ? (
        <p role="status">
          {view.notice}
          <button type="button" data-quiet aria-label="Dismiss" onClick={() => view.setNotice('')}>
            <X aria-hidden />
          </button>
        </p>
      ) : null}
      {view.bringing ? (
        <section className="brumby-projects-card brumby-projects-bring">
          <strong>Bring in "{view.bringing.title ?? 'this session'}"</strong>
          {view.bringChoices.map((choice) => (
            <button
              key={choice.label}
              type="button"
              disabled={view.busy}
              onClick={() => {
                void view.run(choice.operation).then((done) => {
                  if (done) {
                    view.stopBringing()
                    view.setTab('overview')
                  }
                })
              }}
            >
              <b>{choice.label}</b>
              <small>{choice.detail}</small>
            </button>
          ))}
          <span>
            <button type="button" data-quiet onClick={view.stopBringing}>
              Cancel
            </button>
          </span>
        </section>
      ) : null}
      {form ? (
        <div className="brumby-projects-start">
          <p className="brumby-projects-muted">
            A project is one ongoing conversation that splits your work into threads, each a full session on its own branch, and shows what needs you.
          </p>
          <NewProject view={view} repository={repository} onDone={() => setCreating(false)} />
        </div>
      ) : props ? (
        <div className="brumby-projects-split">
          <Conversation key={props.project.id} {...props} thread={null} />
          <aside aria-label="Project">
            {reading ? (
              <ThreadPane key={reading.id} {...props} thread={reading} />
            ) : (
              <>
                <nav role="tablist">
                  {TABS.map((item) => (
                    <button key={item} type="button" role="tab" aria-selected={item === tab} onClick={() => view.setTab(item)}>
                      {TAB_LABELS[item]}
                    </button>
                  ))}
                </nav>
                <div role="tabpanel" className="brumby-projects-body" data-tab={tab}>
                  <Body key={`${props.project.id}:${tab}`} {...props} />
                </div>
              </>
            )}
          </aside>
        </div>
      ) : view.loaded ? null : (
        <p className="brumby-projects-empty">Loading…</p>
      )}
    </div>
  )
  return placement === 'overlay' ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Projects"
      className="fixed inset-0 z-50 grid place-items-center bg-black/40"
      onKeyDown={(event) => {
        if (event.key === 'Escape') close()
      }}
    >
      <div className="h-[96vh] w-[min(1800px,98vw)] overflow-hidden rounded-lg border border-[var(--border-2)] shadow-xl">{body}</div>
    </div>
  ) : (
    body
  )
}

export const module: PluginViewModule<WebPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'projects', views: { projects: ProjectsPanel } }
