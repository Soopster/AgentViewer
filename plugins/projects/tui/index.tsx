/** @jsxImportSource @opentui/react */
// The Projects panel: the conversation with the coordinator, beside its threads, context, schedules, usage and settings.
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { RGBA, SyntaxStyle, TextAttributes, type ScrollBoxRenderable, type TextareaRenderable } from '@opentui/core'
import { useRenderer } from '@opentui/react'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import {
  RUNNING_MAX,
  type ProjectAsk,
  type ProjectConversation,
  type ProjectOperation,
  type ProjectSessionRef,
  type ProjectThread,
  type ProjectView,
  type ThreadGroup,
} from '../../../lib/projects/model'
import {
  ClickableTabs,
  fitText,
  KeyHints,
  openExternalUrl,
  rowMouse,
  ShortcutHelp,
  useWindowVisible,
  type TuiPluginView,
  type TuiPluginViewProps,
} from '../../../tui/opentui/shell/sdk'
import { displayHighlightClient } from '../../../tui/opentui/shell/sdkHighlight'
import {
  age,
  agentText,
  ALERTS,
  coordinatorLine,
  GROUP_GLYPH,
  parseAgent,
  PERMISSION_MODES,
  mainCheckout,
  projectRows,
  shortPath,
  TAB_LABELS,
  TABS,
  talkItems,
  WELCOME,
  WELCOME_TITLE,
  type ProjectRow,
} from '../model'
import { useActivity, useConversation, useProjects } from '../useProjects'

/** Below this the conversation and its side take turns. */
const SPLIT_MIN_WIDTH = 104
type Theme = TuiPluginViewProps['theme']
type Pane = 'chat' | 'side'
const cells = (globalThis as unknown as { Bun: { stringWidth: (text: string) => number } }).Bun.stringWidth
/** Numbered answers to one question the panel asks. */
type Choice = { label: string; options: { label: string; detail?: string; run: () => unknown }[]; cancel?: () => void }
type Ask = {
  label: string
  initial?: string
  long?: boolean
  /** An empty answer counts. */ empty?: boolean
  submit: (text: string) => Promise<unknown> | unknown
  cancel?: () => void
}
type NewProject = { name: string; goal: string; attach: string[]; repositories: string[]; coordinator?: ReturnType<typeof parseAgent> }

/** Paths as a person types them: `~` is home, and a relative one starts at the repository. */
const pathOf = (text: string, base: string) => resolve(base, text.trim().replace(/^~(?=\/|$)/, homedir()))
const pathLines = (text: string, base: string) => [
  ...new Set(
    text
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => pathOf(line, base)),
  ),
]

const clip = (text: string, lines: number) => {
  const all = text.split('\n')
  return all.length > lines ? `${all.slice(0, lines).join('\n')}\n… ${all.length - lines} more lines` : text
}

const HELP = [
  {
    title: 'Anywhere',
    rows: [
      ['m', 'write to the coordinator, or to the open thread'],
      ['tab', 'move between the conversation and its side'],
      ['1-5  ←/→', 'threads, context, schedules, usage, settings'],
      ['p  [  ]', 'choose, previous and next project'],
      ['n', 'new project'],
      ['b', 'bring in the session open behind this panel'],
      ['i', 'pick up recent work'],
      ['f', 'make a plan'],
      ['r', 'add a repository'],
      ['c', "open the coordinator's session"],
    ],
  },
  {
    title: 'When something asks',
    rows: [
      ['y', 'allow it, or answer its questions'],
      ['Y', 'always allow it'],
      ['N', 'reject it'],
    ],
  },
  {
    title: 'Threads',
    rows: [
      ['⏎', 'read it here'],
      ['t', 'reply'],
      ['o', 'open its session'],
      ['s', 'stop'],
      ['x', 'mark resolved, or reopen'],
      ['R R', 'go on in a new session, in the same folder'],
      ['e', 'title, model, effort and permissions'],
      ['O', 'open its pull request'],
      ['w', 'follow its pull request, or stop'],
      ['d d', 'delete it; its session stays'],
      ['a', 'start a thread yourself'],
      ['/', 'search'],
    ],
  },
  {
    title: 'This project',
    rows: [
      ['z', 'one side at a time, or both'],
      ['P', 'pause or resume'],
      ['A', 'archive or restore'],
      ['v', 'show or hide archived projects'],
      ['D D', 'delete it with its memory and files'],
    ],
  },
] as const
const TABS_WIDTH = TABS.reduce((sum, item) => sum + TAB_LABELS[item].length, 0)
const GROUP_COLOR = (theme: Theme, group: ThreadGroup | undefined) =>
  group === 'waiting' ? theme.amber : group === 'review' ? theme.cyan : group === 'working' || group === 'landing' ? theme.green : theme.muted

function Markdown({ text, width, theme }: { text: string; width: number; theme: Theme }) {
  const renderer = useRenderer()
  const style = useMemo(
    () =>
      SyntaxStyle.fromStyles(
        {
          default: { fg: RGBA.fromHex(theme.text) },
          'markup.heading': { fg: RGBA.fromHex(theme.text), bold: true },
          'markup.strong': { fg: RGBA.fromHex(theme.text), bold: true },
          'markup.raw': { fg: RGBA.fromHex(theme.cyan) },
          'markup.link': { fg: RGBA.fromHex(theme.cyan) },
          'markup.link.label': { fg: RGBA.fromHex(theme.cyan) },
        },
        renderer.nativeScene,
      ),
    [theme, renderer],
  )
  return <markdown content={text} syntaxStyle={style} treeSitterClient={displayHighlightClient} fg={theme.text} width={width} streaming={false} conceal />
}

/** What an empty conversation offers. */
type Start = { key: string; label: string; detail: string; run: () => void }
/**
 * What a click does here happens on the press. A press already redraws the view (the pane it is in takes the
 * keys, a thread opens), so a release can land on something else: it missed the link, or opened a second thread.
 */
const pressed = (run: () => void) => ({
  onMouseDown: (event: { button: number; preventDefault: () => void }) => {
    if (event.button !== 0) return
    event.preventDefault()
    run()
  },
})

type TalkProps = {
  conversation: ProjectConversation | null
  error: string
  project: ProjectView
  thread: ProjectThread | null
  working: boolean
  width: number
  theme: Theme
  scroll: RefObject<ScrollBoxRenderable | null>
  onThread: (id: string) => void
  starts?: Start[]
}
/** One conversation: the coordinator's, or a thread's. */
function Talk({ conversation, error, project, thread, working, width, theme, scroll, onThread, starts }: TalkProps) {
  const owner = thread ?? project.coordinator,
    inner = Math.max(width - 3, 10)
  const items = useMemo(() => talkItems(conversation?.entries ?? [], Date.now()), [conversation])
  const rule = (text: string) => {
    const label = ` ${fitText(text, Math.max(inner - 6, 4)).trimEnd()} `,
      side = Math.max(1, Math.floor((inner - label.length) / 2))
    return `${'─'.repeat(side)}${label}${'─'.repeat(Math.max(1, inner - label.length - side))}`
  }
  const said = (key: string, text: string, waiting = false) => {
    const widest = Math.max(...text.split('\n').map((line) => cells(line)))
    return (
      <box
        key={key}
        alignSelf="flex-end"
        flexShrink={0}
        flexDirection="column"
        marginTop={1}
        width={Math.min(widest + 2, Math.max(12, Math.floor(inner * 0.82)))}
        paddingX={1}
        backgroundColor={theme.surface3}
      >
        <text fg={waiting ? theme.muted : theme.text} wrapMode="word">
          {text}
        </text>
      </box>
    )
  }
  return (
    <scrollbox
      ref={scroll}
      flexGrow={1}
      minHeight={1}
      paddingX={1}
      stickyScroll
      stickyStart="bottom"
      {...(!items.length && !thread ? { contentOptions: { minHeight: '100%', justifyContent: 'flex-end', paddingBottom: 1 } as const } : {})}
    >
      {conversation?.cut ? (
        <text fg={theme.muted}>Earlier messages are in the session: press o.</text>
      ) : thread ? (
        <text fg={theme.dim} wrapMode="none">
          {rule(`Working in ${shortPath(thread.worktree?.path || thread.cwd) || 'the project folder'}`)}
        </text>
      ) : (
        <box flexShrink={0} flexDirection="column">
          <text fg={theme.text} attributes={TextAttributes.BOLD}>
            {WELCOME_TITLE}
          </text>
          <text fg={theme.muted} wrapMode="word">
            {WELCOME}
          </text>
          {items.length ? null : (
            <box marginTop={1} flexDirection="column">
              {starts?.map((start) => (
                <box key={start.key} height={1} flexShrink={0} flexDirection="row" {...pressed(start.run)}>
                  <text fg={theme.cyan} selectable={false}>{`${start.key}  `}</text>
                  <text width={24} flexShrink={0} fg={theme.text} wrapMode="none" selectable={false}>
                    {start.label}
                  </text>
                  <text fg={theme.muted} wrapMode="none" selectable={false}>
                    {fitText(start.detail, Math.max(inner - 28, 4))}
                  </text>
                </box>
              ))}
            </box>
          )}
        </box>
      )}
      {items.map((item) =>
        item.kind === 'time' ? (
          <box key={item.id} marginTop={1} flexShrink={0}>
            <text fg={theme.dim} wrapMode="none">
              {rule(item.text)}
            </text>
          </box>
        ) : item.kind === 'user' ? (
          said(item.id, item.text)
        ) : item.kind === 'agent' ? (
          <box key={item.id} marginTop={1} flexShrink={0}>
            <Markdown text={item.text} width={inner} theme={theme} />
          </box>
        ) : item.kind === 'note' ? (
          <box key={item.id} marginTop={1} flexShrink={0}>
            <text fg={theme.muted} wrapMode="word">
              {item.text}
            </text>
          </box>
        ) : (
          <box key={item.id} marginTop={1} flexShrink={0} flexDirection="column">
            <text fg={theme.text}>{item.label}</text>
            {item.threads.map((link, at) => {
              const known = project.threads.find((value) => value.id === link.id),
                group = known && project.groups[known.id]
              return (
                <box key={at} height={1} flexShrink={0} flexDirection="row" {...(known ? pressed(() => onThread(known.id)) : {})}>
                  <text fg={theme.dim} selectable={false}>
                    {at === item.threads.length - 1 ? '╰ ' : '├ '}
                  </text>
                  <text fg={GROUP_COLOR(theme, group)} selectable={false}>
                    {group ? `${GROUP_GLYPH[group]} ` : ''}
                  </text>
                  <text fg={known ? theme.cyan : theme.muted} wrapMode="none" selectable={false}>
                    {fitText(`${known?.title ?? `${link.title} (deleted)`}${group === 'working' ? ' ···' : ''}`, Math.max(inner - 5, 4))}
                  </text>
                </box>
              )
            })}
          </box>
        ),
      )}
      {thread && !thread.session ? said('task', thread.task) : null}
      {conversation?.tasks.length ? (
        <box marginTop={1} flexShrink={0} flexDirection="column" backgroundColor={theme.surface2} paddingX={1}>
          {conversation.tasks.map((task, at) => (
            <text
              key={at}
              fg={task.state === 'done' ? theme.muted : theme.text}
              wrapMode="word"
            >{`${task.state === 'done' ? '✓' : task.state === 'doing' ? '●' : '○'} ${task.text}`}</text>
          ))}
        </box>
      ) : null}
      {owner.queue.map((text, at) => said(`q${at}`, `${text}\n(${working ? 'sent when this turn ends' : 'sending'})`, true))}
      {error ? (
        <text fg={theme.red} wrapMode="word">{`Could not read it: ${error}`}</text>
      ) : !conversation && owner.session ? (
        <text fg={theme.muted}>Loading…</text>
      ) : null}
      {owner.turn.error ? (
        <box marginTop={1} flexShrink={0}>
          <text fg={theme.red} wrapMode="word">{`! ${owner.turn.error}`}</text>
        </box>
      ) : null}
      {working && !owner.turn.needsInput ? (
        <box marginTop={1} flexShrink={0}>
          <text fg={theme.green} wrapMode="word">{`● ${conversation?.doing ?? 'Working'}`}</text>
        </box>
      ) : null}
    </scrollbox>
  )
}

/** The message box under a conversation. It is always there; it takes the keys only while it is written in. */
function MessageBox({
  label,
  draft,
  placeholder,
  writing,
  focused,
  lit,
  width,
  theme,
  input,
  onWrite,
}: {
  label: string
  draft: string
  placeholder: string
  writing: boolean
  focused: boolean
  lit: boolean
  width: number
  theme: Theme
  input: RefObject<TextareaRenderable | null>
  onWrite: () => void
}) {
  const [lines, setLines] = useState(1)
  const measure = (text: string) => setLines(text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(cells(line) / Math.max(width - 4, 1))), 0))
  return (
    <box
      height={(writing ? Math.min(Math.max(lines, 1), 7) : 1) + 2}
      flexShrink={0}
      border
      borderStyle="rounded"
      borderColor={writing ? theme.cyan : lit ? theme.muted : theme.border}
      paddingX={1}
      {...(writing ? {} : pressed(onWrite))}
    >
      {writing ? (
        <textarea
          key={label}
          ref={input}
          initialValue={draft}
          placeholder={placeholder}
          focused={focused}
          width="100%"
          height="100%"
          onContentChange={() => measure(input.current?.plainText ?? '')}
          keyBindings={[
            { name: 'return', action: 'submit' },
            { name: 'j', ctrl: true, action: 'newline' },
            { name: 'linefeed', action: 'newline' },
          ]}
        />
      ) : (
        <text fg={draft ? theme.text : theme.muted} wrapMode="none" selectable={false}>
          {fitText(draft.replace(/\s+/g, ' ') || placeholder, Math.max(width - 4, 4))}
        </text>
      )}
    </box>
  )
}

function ProjectsSurface({
  services,
  theme,
  width,
  height,
  placement,
  zIndex,
  focused,
  registerKeys,
  setCapture,
  useState: useViewState,
  close,
}: TuiPluginViewProps) {
  const visible = useWindowVisible()
  const repository = mainCheckout(services.repository!.cwd)
  const current = services.session?.session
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
  const { project, detail, tab } = view
  const [cursor, setCursor] = useViewState('row', '')
  const [ask, setAsk] = useState<Ask | null>(null)
  const [choice, setChoice] = useState<Choice | null>(null)
  const [skipped, setSkipped] = useState<string[]>([])
  const [help, setHelp] = useState(false)
  const helpScroll = useRef<ScrollBoxRenderable>(null)
  const [armed, setArmed] = useState('')
  const [pane, setPane] = useViewState<Pane | null>('pane', null)
  const [writing, setWriting] = useState<Pane | null>(null)
  const [drafts, setDrafts] = useViewState<Record<string, string>>('drafts', {})
  const [search, setSearch] = useState('')
  const input = useRef<TextareaRenderable>(null),
    box = useRef<TextareaRenderable>(null),
    scroll = useRef<ScrollBoxRenderable>(null),
    chat = useRef<ScrollBoxRenderable>(null)
  const docked = placement !== 'overlay'
  const totalW = docked ? width : Math.max(20, Math.min(width - 4, 200))
  const totalH = docked ? height : Math.max(10, height - 2)
  const frameW = totalW - (docked ? 0 : 2)
  // Side by side when there is room, unless the side was put away: then the two take turns as in a narrow panel.
  const [solo, setSolo] = useViewState('solo', false)
  const split = totalW >= SPLIT_MIN_WIDTH && !solo
  const sideW = split ? Math.max(54, Math.min(80, Math.floor(frameW * 0.38))) : frameW
  const chatW = split ? frameW - sideW : frameW
  const inner = Math.max(sideW - (split ? 6 : 5), 10)
  // Long lines are hard to read: a wide conversation keeps to the middle.
  const gutter = Math.max(1, Math.floor((chatW - 112) / 2)),
    talkW = chatW - gutter * 2
  // A coordinator that stopped for an answer comes first; a narrow panel opens on the conversation.
  const focus: Pane = pane ?? (!split || project?.coordinator.turn.needsInput || (!project?.coordinator.session && !project?.threads.length) ? 'chat' : 'side')
  const doing = useActivity(services.projects!, project, visible)
  const rows = project ? projectRows(project, detail, tab, Date.now(), { skipped, folded: view.folded, search, doing }) : []
  const pickable = rows.flatMap((row, index) => (row.action ? [index] : []))
  // By id, because threads move between groups under the cursor and its keys must not land on another.
  // Until it is moved it rests on what needs an answer.
  const at =
    pickable.find((index) => rows[index]!.id === cursor) ??
    pickable.find((index) => rows[index]!.tone === 'warn') ??
    pickable.find((index) => rows[index]!.action!.kind !== 'group') ??
    pickable[0] ??
    -1
  const row = rows[at],
    action = row?.action

  // A thread being read takes the rows' place; the coordinator's conversation stays beside it.
  const reading = project && view.reading ? (project.threads.find((item) => item.id === view.reading) ?? null) : null
  /** Whose keys act now: the coordinator's conversation, the thread being read, or the row under the cursor. */
  const onCoordinator = focus === 'chat'
  const thread: ProjectThread | null = onCoordinator ? null : (reading ?? (action?.kind === 'thread' ? action.thread : null))
  const owner = thread ?? (onCoordinator ? project?.coordinator : undefined)
  const pending: ProjectAsk | undefined = owner?.turn.asks?.[0]
  const live = (item: ProjectThread | null) => (item ?? project?.coordinator)?.turn.state === 'running' && !(item && project!.interrupted.includes(item.id))
  const working = Boolean(owner) && live(thread)
  const stamp = (item: ProjectThread | ProjectView['coordinator'] | null | undefined) => `${item?.turn.state}${item?.turn.at}${item?.session?.sessionId ?? ''}`
  const talk = useConversation(services.projects!, project?.id ?? null, null, {
    active: visible && (split || onCoordinator),
    working: live(null),
    stamp: stamp(project?.coordinator),
  })
  const threadTalk = useConversation(services.projects!, project?.id ?? null, reading?.id ?? null, {
    active: visible && Boolean(reading),
    working: Boolean(reading) && live(reading),
    stamp: stamp(reading),
  })

  useEffect(() => {
    if (row && !reading) scroll.current?.scrollChildIntoView(`project-row-${row.id}`)
  }, [row?.id, Boolean(reading)])
  useEffect(() => {
    setCapture(focused && (ask || writing) ? 'input' : false)
    return () => setCapture(false)
  }, [focused, ask, writing, setCapture])
  // A line that is already filled in is added to, not typed in front of.
  useEffect(() => {
    if (ask?.initial && !ask.long) input.current?.gotoBufferEnd()
  }, [ask])
  // Which box to write in once the conversation just asked for is on screen.
  const writeNext = useRef<Pane | null>(null)
  useEffect(() => {
    setWriting(writeNext.current)
    if (writeNext.current) setPane(writeNext.current)
    writeNext.current = null
    setSearch('')
  }, [project?.id, view.reading])

  const run = (operation: ProjectOperation) => view.run(operation)
  const id = project?.id ?? ''
  const open = (session: ProjectSessionRef | null | undefined) => {
    if (!session) {
      view.setNotice('It has no session yet')
      return
    }
    services['session-navigation']?.open(session)
    if (placement === 'overlay') close()
  }
  const move = (delta: number) => {
    const next = pickable[Math.max(0, Math.min(pickable.length - 1, pickable.indexOf(at) + delta))]
    if (next !== undefined) setCursor(rows[next]!.id)
    setArmed('')
  }
  const switchTab = (index: number) => {
    setPane('side')
    view.read(null)
    setCursor('')
    setArmed('')
    view.setTab(TABS[(index + TABS.length) % TABS.length]!)
  }
  const switchProject = (delta: number) => {
    const index = view.projects.findIndex((item) => item.id === id)
    const next = view.projects[(index + delta + view.projects.length) % view.projects.length]
    if (next) {
      setCursor('')
      setArmed('')
      view.select(next.id)
    }
  }
  /** Runs on the second press; the footer says so after the first. */
  const twice = (key: string, does: () => void) => {
    if (armed === key) {
      setArmed('')
      does()
    } else setArmed(key)
  }

  /** Drafts are kept per conversation: the coordinator's by the project, a thread's by its id. */
  const draftOf = (where: Pane) => (where === 'chat' ? view.draft : (drafts[reading?.id ?? ''] ?? ''))
  const keepDraft = (where: Pane, text: string) => {
    if (where === 'chat') view.setDraft(text)
    else if (reading) setDrafts((previous) => ({ ...previous, [reading.id]: text }))
  }
  const write = (where: Pane, text?: string) => {
    if (!project) return
    if (project.status !== 'active') {
      view.setNotice(`This project is ${project.status}: resume it to go on (P)`)
      return
    }
    if (text !== undefined) keepDraft(where, text)
    setArmed('')
    setPane(where)
    setWriting(where)
  }
  const stopWriting = () => {
    if (writing) keepDraft(writing, box.current?.plainText ?? '')
    setWriting(null)
  }
  const send = () => {
    const text = box.current?.plainText ?? '',
      where = writing
    if (!where || !text.trim()) return
    // Clear at once, so what is typed next is not taken for part of it; put it back if it did not go.
    box.current?.setText('')
    keepDraft(where, '')
    void run(where === 'chat' ? { type: 'message', project: id, text } : { type: 'message-thread', project: id, thread: reading!.id, text }).then((sent) => {
      if (sent) return
      keepDraft(where, text)
      if (box.current && !box.current.plainText) box.current.setText(text)
    })
  }
  const read = (threadId: string) => {
    setArmed('')
    setPane('side')
    view.setTab('overview')
    view.read(threadId)
  }
  const chooseProject = () =>
    setChoice({
      label: 'Projects',
      options: [
        ...view.projects.map((item) => ({
          label: `${item.icon ?? '▦'} ${item.name}`,
          detail:
            [item.waiting ? `${item.waiting} waiting on you` : '', item.status === 'active' ? '' : item.status, item.id === id ? 'open now' : '']
              .filter(Boolean)
              .join(' · ') || undefined,
          run: () => {
            setCursor('')
            view.select(item.id)
          },
        })),
        { label: '+ New project', run: () => create() },
        ...(current?.cwd ? [{ label: 'Bring in the open session', run: () => view.fromSession() }] : []),
        ...(project
          ? [
              {
                label: `${project.status === 'active' ? 'Pause' : 'Resume'} ${project.name}`,
                run: () => run({ type: project.status === 'active' ? ('pause' as const) : ('resume' as const), project: id }),
              },
            ]
          : []),
      ],
    })
  const pickUp = () => {
    view.setNotice('Reading recent sessions')
    void services.projects!.recent(id).then(
      (sessions) => {
        view.setNotice(sessions.length ? '' : 'No recent session to pick up here')
        if (sessions.length)
          setChoice({
            label: 'Pick up recent work: the coordinator reads the session and goes on from it',
            options: sessions.map(({ title, at: when, ...session }) => ({
              label: title,
              detail: `${session.provider} · ${age(when, Date.now())}`,
              run: () => run({ type: 'pick-up', project: id, session: { ...session, title } }),
            })),
          })
      },
      (error) => view.setNotice(error instanceof Error ? error.message : String(error)),
    )
  }
  /** Everything a new project can start with, on one menu: only the name is asked for first. */
  const createMenu = (draft: NewProject): void => {
    const again = (patch: Partial<NewProject>) => createMenu({ ...draft, ...patch })
    const edit = (label: string, initial: string, save: (text: string) => Partial<NewProject>) =>
      setAsk({
        label,
        initial,
        empty: true,
        cancel: () => createMenu(draft),
        submit: (text) => {
          try {
            again(save(text))
          } catch (error) {
            view.setNotice(error instanceof Error ? error.message : String(error))
            createMenu(draft)
          }
        },
      })
    const make = (explore: boolean) => {
      writeNext.current = explore ? null : 'chat'
      const { name, goal, repositories, attach, coordinator } = draft
      return (
        run({
          type: 'create',
          name,
          repositories,
          ...(goal ? { goal } : {}),
          ...(attach.length ? { attach } : {}),
          ...(coordinator ? { coordinator } : {}),
          ...(explore ? { explore } : {}),
        })
          // What was filled in is not lost to a mistake in it.
          .then((made) => {
            if (!made) {
              writeNext.current = null
              createMenu(draft)
            }
          })
      )
    }
    const listed = (paths: string[]) => paths.map(shortPath).join(', ')
    setChoice({
      label: `Create ${draft.name}`,
      options: [
        { label: 'Have the coordinator look it over first', detail: 'It proposes a setup and threads; uses its model.', run: () => make(true) },
        { label: 'Start empty', detail: 'It waits for your first message.', run: () => make(false) },
        {
          label: `Goal: ${draft.goal.replace(/\s+/g, ' ') || 'none'}`,
          run: () => edit('Goal: what this work is for', draft.goal, (goal) => ({ goal: goal.trim() })),
        },
        {
          label: `Files and folders: ${listed(draft.attach) || 'none'}`,
          run: () =>
            edit('Files (copied) and folders (read in place), one path per line (^J)', draft.attach.join('\n'), (text) => ({
              attach: pathLines(text, repository),
            })),
        },
        {
          label: `Repositories: ${listed(draft.repositories) || 'none'}`,
          run: () => edit('Repositories, one path per line (^J)', draft.repositories.join('\n'), (text) => ({ repositories: pathLines(text, repository) })),
        },
        {
          label: `Coordinator: ${agentText(draft.coordinator ?? { provider: 'claude' })}`,
          run: () =>
            edit('Coordinator: provider[:account] [model] [effort]', agentText(draft.coordinator ?? { provider: 'claude' }), (text) => ({
              coordinator: text.trim() ? parseAgent(text) : undefined,
            })),
        },
      ],
    })
  }
  const create = (): void =>
    setAsk({ label: `New project (in ${repository})`, submit: (name) => createMenu({ name: name.trim(), goal: '', attach: [], repositories: [repository] }) })
  const respond = (value: { response?: 'once' | 'always' | 'reject'; answers?: Record<string, string[]> }) =>
    pending && run({ type: 'answer', project: id, ...(thread ? { thread: thread.id } : {}), answer: { ask: pending.id, token: pending.token, ...value } })
  /** Goes through an agent's questions one at a time, then sends all the answers together. */
  const answerQuestions = (index = 0, answers: Record<string, string[]> = {}) => {
    const question = pending?.questions?.[index]
    if (!question) {
      void respond({ answers })
      return
    }
    const next = (values: string[]) => answerQuestions(index + 1, { ...answers, [question.id ?? question.question]: values })
    const write = () =>
      setAsk({
        label: `${question.question}${question.multiSelect ? ' (several: separate with commas)' : ''}`,
        submit: (text) => {
          const known = (part: string) => {
            const option = question.options[Number(part) - 1] ?? question.options.find((item) => item.label.toLowerCase() === part.toLowerCase())
            return option ? (option.value ?? option.label) : part
          }
          next(
            question.multiSelect
              ? text
                  .split(',')
                  .map((part) => known(part.trim()))
                  .filter(Boolean)
              : [text.trim()],
          )
        },
      })
    const pick = question.options.map((option) => ({ label: option.label, detail: option.description, run: () => next([option.value ?? option.label]) }))
    if (!pick.length) write()
    else
      setChoice({
        label: question.question,
        options: [
          ...pick,
          ...(question.allowFreeform || question.multiSelect
            ? [{ label: question.multiSelect ? 'Choose several, or write one' : 'Write an answer', run: write }]
            : []),
          ...(question.required === false ? [{ label: 'Leave it out', run: () => next([]) }] : []),
        ],
      })
  }
  const allow = (response: 'once' | 'always') => {
    if (!pending) return
    if (pending.inChat) {
      view.setNotice('This one has to be answered in its session: press o')
      return
    }
    if (pending.questions) answerQuestions()
    else if (response === 'always' && !pending.always) view.setNotice('This cannot be allowed for good; press y to allow it once')
    else if (pending.careful)
      twice(`ask-${pending.token}`, () => {
        void respond({ response })
      })
    else void respond({ response })
  }
  const bring = view.bringing
    ? ({
        label: `Bring in "${view.bringing.title ?? 'this session'}"`,
        cancel: view.stopBringing,
        options: view.bringChoices.map((item) => ({
          label: item.label,
          detail: item.detail,
          run: () => {
            view.stopBringing()
            void run(item.operation)
            view.setTab('overview')
          },
        })),
      } satisfies Choice)
    : null
  const choosing = choice ?? bring
  const [pick, setPick] = useState(0)
  useEffect(() => {
    setPick(0)
  }, [choosing?.label])
  const choose = (index: number) => {
    const option = choosing?.options[index]
    if (!option) return
    setChoice(null)
    option.run()
  }
  const edit = () => {
    if (project && thread) {
      const { agent } = thread
      setAsk({
        label: 'title | model | effort | permission mode (empty for the default)',
        initial: [thread.title, agent.model ?? '', agent.effort ?? '', agent.permissionMode ?? ''].join(' | '),
        submit: (text) => {
          const [title = '', model = '', effort = '', permissionMode = ''] = text.split('|').map((part) => part.trim())
          return run({
            type: 'update-thread',
            project: id,
            thread: thread.id,
            patch: { title, model, effort, ...(agent.provider === 'claude' ? { permissionMode } : {}) },
          })
        },
      })
      return
    }
    if (!project || !action) return
    if (action.kind === 'note') {
      const note = detail?.notes.find((item) => item.name === action.name)
      if (note)
        setAsk({
          label: note.name,
          initial: note.content,
          long: true,
          submit: (content) => run({ type: 'save-note', project: id, name: note.name, content, sha256: note.sha256 }),
        })
      return
    }
    if (action.kind !== 'field') return
    const patch = (value: Extract<ProjectOperation, { type: 'update' }>['patch']) => run({ type: 'update', project: id, patch: value })
    const agent = (text: string, save: (value: ReturnType<typeof parseAgent>) => unknown) => {
      try {
        return save(parseAgent(text))
      } catch (error) {
        view.setNotice(error instanceof Error ? error.message : String(error))
        return null
      }
    }
    switch (action.field) {
      case 'name':
        return setAsk({ label: 'Name', initial: project.name, submit: (name) => patch({ name }) })
      case 'goal':
        return setAsk({ label: 'Goal', initial: project.goal, submit: (goal) => patch({ goal }) })
      case 'instructions':
        return setAsk({ label: 'Instructions for every session', initial: project.instructions, long: true, submit: (instructions) => patch({ instructions }) })
      case 'coordinator':
        return setAsk({
          label: 'Coordinator: provider[:account] [model] [effort]',
          initial: agentText(project.coordinator),
          submit: (text) => agent(text, (coordinator) => patch({ coordinator })),
        })
      case 'threads':
        return setAsk({
          label: 'New threads: provider[:account] [model] [effort]',
          initial: agentText(project.threadDefaults),
          submit: (text) =>
            agent(text, (value) =>
              patch({
                threadDefaults: { ...value, ...(project.threadDefaults.permissionMode ? { permissionMode: project.threadDefaults.permissionMode } : {}) },
              }),
            ),
        })
      case 'permission': {
        const permissionMode =
          PERMISSION_MODES[
            (PERMISSION_MODES.findIndex(([mode]) => mode === (project.threadDefaults.permissionMode || 'default')) + 1) % PERMISSION_MODES.length
          ]![0]
        return void patch({ threadDefaults: { ...project.threadDefaults, permissionMode } })
      }
      case 'icon':
        return setAsk({ label: 'Icon: a character or emoji', initial: project.icon ?? '', submit: (icon) => patch({ icon }) })
      case 'running':
        return setAsk({
          label: `Threads that may work at once, 1 to ${RUNNING_MAX}`,
          initial: String(project.maxRunning),
          submit: (text) => patch({ maxRunning: Number(text) }),
        })
      case 'setup':
        return setAsk({
          label: 'Setup command, run in each new worktree ($BRUMBY_REPOSITORY is your checkout; empty for none)',
          initial: project.setupCommand ?? '',
          long: true,
          submit: (setupCommand) => patch({ setupCommand }),
        })
      case 'alerts':
        return void patch({ alerts: ALERTS[(ALERTS.findIndex(([value]) => value === project.alerts) + 1) % ALERTS.length]![0] })
      case 'explore':
        return void run({ type: 'explore', project: id })
      case 'restart':
        return twice('restart', () => {
          void run({ type: 'restart-coordinator', project: id })
        })
      case 'pulls':
        return void patch({ pullRequests: project.pullRequests === 'ready' ? 'asked' : 'ready' })
      case 'continue':
        return void patch({ continueOnLimitReset: !project.continueOnLimitReset })
    }
  }
  const activate = () => {
    if (onCoordinator) {
      write('chat')
      return
    }
    if (reading) {
      write('side')
      return
    }
    if (!action) return
    if (action.kind === 'thread') read(action.thread.id)
    else if (action.kind === 'group') view.fold(action.group)
    else if (action.kind === 'setup') setSkipped(skipped.includes(action.id) ? skipped.filter((item) => item !== action.id) : [...skipped, action.id])
    else if (action.kind === 'file' && !action.path.startsWith('/') && detail && services['open-file'])
      services['open-file'].open(`${detail.filesPath}/${action.path}`)
    else if (action.kind === 'suggestion') void run({ type: 'start-suggestion', project: id, suggestion: action.id })
    else if (action.kind === 'schedule') void run({ type: 'toggle-schedule', project: id, schedule: action.id })
    else edit()
  }
  const remove = () => {
    if (project && thread) {
      twice(`thread-${thread.id}`, () => {
        void run({ type: 'delete-thread', project: id, thread: thread.id }).then((deleted) => {
          if (deleted && view.reading === thread.id) view.read(null)
        })
      })
      return
    }
    if (!project || !action) return
    if (action.kind === 'setup') void run({ type: 'apply-setup', project: id, items: [] })
    else if (action.kind === 'suggestion') void run({ type: 'dismiss-suggestion', project: id, suggestion: action.id })
    else if (action.kind === 'schedule')
      twice(row!.id, () => {
        void run({ type: 'delete-schedule', project: id, schedule: action.id })
      })
    else if (action.kind === 'note')
      twice(row!.id, () => {
        void run({ type: 'forget', project: id, name: action.name })
      })
    else if (action.kind === 'file')
      twice(row!.id, () => {
        void run({ type: 'detach', project: id, path: action.path })
      })
    else if (action.kind === 'repository')
      twice(row!.id, () => {
        void run({ type: 'update', project: id, patch: { repositories: project.repositories.filter((item) => item !== action.path) } })
      })
  }
  const add = () => {
    if (!project) return
    if (tab === 'context')
      setAsk({
        label: 'Attach a file (copied) or folder (read in place): its path',
        submit: (path) => run({ type: 'attach', project: id, path: pathOf(path, repository) }),
      })
    else if (tab === 'schedules')
      setAsk({
        label: 'when | name | prompt, such as: every weekday at 9am | Digest | What needs me today?',
        submit: (text) => {
          const [when = '', name = '', ...prompt] = text.split('|').map((part) => part.trim())
          return run({ type: 'schedule', project: id, when, name, prompt: prompt.join(' | '), enabled: true })
        },
      })
    else if (tab === 'overview')
      setAsk({
        label: 'New thread: title, then a line break (^J) and its task',
        submit: (text) => {
          const [title = '', ...task] = text.split('\n')
          return run({ type: 'start-thread', project: id, title: title.slice(0, 120), task: task.join('\n').trim() || title })
        },
      })
  }
  const addRepository = () =>
    project &&
    setAsk({
      label: 'Add a repository: its path',
      initial: project.repositories.includes(repository) ? '' : repository,
      submit: (path) => run({ type: 'update', project: id, patch: { repositories: [...project.repositories, pathOf(path, repository)] } }),
    })
  const submit = () => {
    const text = input.current?.plainText ?? ''
    if (!ask || (!ask.long && !ask.empty && !text.trim())) return
    setAsk(null)
    void ask.submit(text)
  }

  useEffect(() => {
    registerKeys((key) => {
      if (!focused) return false
      if (ask) {
        if (key.name === 'escape') {
          setAsk(null)
          ask.cancel?.()
          return true
        }
        if ((key.name === 'return' && !ask.long && !key.shift && !key.meta) || (key.ctrl && key.name === 's')) {
          submit()
          return true
        }
        return false
      }
      if (writing) {
        if (key.name === 'escape') {
          stopWriting()
          return true
        }
        if (key.name === 'return' && !key.shift && !key.meta) {
          send()
          return true
        }
        return false
      }
      if (help) {
        if (key.name === 'escape' || key.sequence === '?') setHelp(false)
        else if (key.name === 'down' || key.name === 'j') helpScroll.current?.scrollBy(1)
        else if (key.name === 'up' || key.name === 'k') helpScroll.current?.scrollBy(-1)
        return true
      }
      if (key.ctrl && key.name === 'c') {
        close()
        return true
      }
      if (key.ctrl || key.meta) return false
      if (choosing) {
        if (key.name === 'escape') {
          setChoice(null)
          choosing.cancel?.()
        } else if (key.name === 'down' || key.name === 'j') setPick(Math.min(pick + 1, choosing.options.length - 1))
        else if (key.name === 'up' || key.name === 'k') setPick(Math.max(pick - 1, 0))
        else if (key.name === 'return') choose(pick)
        else if (Number(key.sequence) >= 1) choose(Number(key.sequence) - 1)
        return true
      }
      const digit = Number(key.sequence)
      if (digit >= 1 && digit <= TABS.length) {
        switchTab(digit - 1)
        return true
      }
      if (key.name === 'escape') {
        if (armed) setArmed('')
        else if (reading && focus === 'side') view.read(null)
        else if (search) setSearch('')
        else close()
      } else if (key.sequence === '[' || key.sequence === ']') switchProject(key.sequence === ']' ? 1 : -1)
      else if (key.sequence === 'p' && view.projects.length) chooseProject()
      else if (key.sequence === '?') setHelp(true)
      else if (key.sequence === 'n') create()
      else if (key.sequence === 'v') view.setShowArchived(!view.showArchived)
      else if (!project) return true
      else if (key.name === 'left' || key.name === 'h') switchTab(TABS.indexOf(tab) - 1)
      else if (key.name === 'right' || key.name === 'l') switchTab(TABS.indexOf(tab) + 1)
      else if (key.name === 'tab') {
        setArmed('')
        setPane(focus === 'chat' ? 'side' : 'chat')
      } else if ((onCoordinator || reading) && ['down', 'j', 'up', 'k', 'pagedown', 'pageup', 'home', 'end'].includes(key.name)) {
        const target = onCoordinator ? chat.current : scroll.current,
          page = Math.max(1, (target?.viewport.height ?? 10) - 2),
          step = { down: 1, j: 1, up: -1, k: -1, pagedown: page, pageup: -page, home: -1e9, end: 1e9 }[key.name]!
        target?.scrollBy(step)
      } else if (key.name === 'down' || key.name === 'j') move(1)
      else if (key.name === 'up' || key.name === 'k') move(-1)
      else if (key.name === 'pagedown') move(10)
      else if (key.name === 'pageup') move(-10)
      else if (key.name === 'return' || key.name === 'space') activate()
      else if (pending && key.sequence === 'y') allow('once')
      else if (pending && key.sequence === 'Y') allow('always')
      else if (pending && key.sequence === 'N') void respond({ response: 'reject' })
      else if (key.sequence === 'u' && tab === 'overview' && project.setup.length)
        void run({ type: 'apply-setup', project: id, items: project.setup.filter((item) => !skipped.includes(item.id)).map((item) => item.id) })
      else if (key.sequence === 'g' && tab === 'overview' && project.suggestions.length)
        twice('all', () => {
          void run({ type: 'start-all-suggestions', project: id })
        })
      else if (key.sequence === 'w' && thread?.pr)
        void run({ type: 'update-thread', project: id, thread: thread.id, patch: { watch: Boolean(thread.unwatched) } })
      else if (key.sequence === 'b') view.fromSession()
      else if (key.sequence === 'm') write(reading && focus === 'side' ? 'side' : 'chat')
      else if (key.sequence === 'i') pickUp()
      else if (key.sequence === 'f') write('chat', view.draft || 'Make a plan for ')
      else if (key.sequence === '/') {
        switchTab(0)
        setAsk({ label: 'Search threads', initial: search, submit: setSearch })
      } else if (key.sequence === 'o' && owner) open(owner.session)
      else if (key.sequence === 'c') open(project.coordinator.session)
      else if (key.sequence === 'a') add()
      else if (key.sequence === 'e') edit()
      else if (key.sequence === 'd') remove()
      else if (key.sequence === 'r') addRepository()
      else if (key.sequence === 't' && thread) {
        if (reading) write('side')
        else {
          writeNext.current = 'side'
          read(thread.id)
        }
      } else if (key.sequence === 's' && thread) void run({ type: 'stop-thread', project: id, thread: thread.id })
      else if (key.sequence === 's' && onCoordinator) void run({ type: 'stop-coordinator', project: id })
      else if (key.sequence === 'x' && thread)
        void run({ type: project.groups[thread.id] === 'resolved' ? 'reopen-thread' : 'resolve-thread', project: id, thread: thread.id })
      else if (key.sequence === 'O' && thread?.pr)
        void openExternalUrl(thread.pr.url).catch((error) => view.setNotice(error instanceof Error ? error.message : String(error)))
      else if (key.sequence === 'R' && thread?.session)
        twice(`renew-${thread.id}`, () => {
          void run({ type: 'restart-thread', project: id, thread: thread.id })
        })
      else if (key.sequence === 'R' && onCoordinator && project.coordinator.session)
        twice('renew', () => {
          void run({ type: 'restart-coordinator', project: id })
        })
      else if (key.sequence === 'z' && totalW >= SPLIT_MIN_WIDTH) {
        if (!solo) setPane('chat')
        setSolo(!solo)
      } else if (key.sequence === 'P') void run({ type: project.status === 'active' ? 'pause' : 'resume', project: id })
      else if (key.sequence === 'A') void run({ type: project.status === 'archived' ? 'resume' : 'archive', project: id })
      else if (key.sequence === 'D')
        twice('project', () => {
          void run({ type: 'delete', project: id })
        })
      return true
    })
    return () => registerKeys(null)
  })

  /** The label column: settings have short names, usage has thread titles beside a short number. */
  const label = tab === 'usage' ? Math.max(20, inner - 26) : 20
  const color = (item: ProjectRow) =>
    item.tone === 'heading'
      ? theme.text
      : item.tone === 'warn'
        ? theme.amber
        : item.tone === 'active'
          ? theme.cyan
          : item.tone === 'good'
            ? theme.green
            : item.tone === 'muted'
              ? theme.muted
              : theme.text
  const answering = pending
    ? pending.inChat
      ? 'o answer in its session · '
      : pending.questions
        ? 'y answer · N skip · '
        : `y allow${pending.always ? ' · Y always' : ''} · N reject · `
    : ''
  const more = `tab ${focus === 'chat' ? TAB_LABELS[tab].toLowerCase() : 'conversation'} · p projects · ? help · esc close`
  const starts: Start[] = [
    { key: 'i', label: 'Pick up recent work', detail: 'carry on from an earlier session', run: pickUp },
    { key: 'r', label: 'Add a repository', detail: project?.repositories.map(shortPath).join(', ') ?? '', run: () => addRepository() },
    { key: 'f', label: 'Make a plan', detail: 'before any work starts', run: () => write('chat', view.draft || 'Make a plan for ') },
    { key: '3', label: 'Schedule something', detail: 'the coordinator runs it on time', run: () => switchTab(2) },
  ]
  /** Takes the message box's place while the project takes no messages. */
  const held =
    project && project.status !== 'active' ? (
      <box height={3} flexShrink={0} border borderStyle="rounded" borderColor={theme.amber} paddingX={1}>
        <KeyHints
          hint={project.status === 'paused' ? 'P resume · this project is paused: no turns, no schedules' : 'A restore · this project is archived'}
          theme={theme}
          fg={theme.text}
          width={Math.max((split ? sideW : frameW) - 6, 10)}
        />
      </box>
    ) : null
  const hint = ask
    ? `${ask.long ? '^s save' : '⏎ send · ^j new line'} · esc cancel`
    : writing
      ? '⏎ send · ^j new line · esc done writing'
      : choosing
        ? `↑↓ ⏎ or 1-${Math.min(9, choosing.options.length)} choose · esc cancel`
        : armed === 'all'
          ? `g again starts all ${project?.suggestions.length} suggested threads · esc keep`
          : armed === 'restart'
            ? '⏎ again starts a new coordinator conversation · esc keep'
            : armed.startsWith('ask-')
              ? 'y again allows it · esc keep'
              : armed.startsWith('renew')
                ? 'R again goes on in a new session; this one stays · esc keep'
                : armed.startsWith('thread-')
                  ? 'd again deletes the thread; its session stays · esc keep'
                  : armed === 'project'
                    ? 'D again deletes this project, its memory and files · esc keep'
                    : armed
                      ? 'd again removes it · esc keep'
                      : !project
                        ? 'n new project · v archived · esc close'
                        : onCoordinator
                          ? `${answering}m write${project.coordinator.session ? ' · o open session' : ''}${working ? ' · s stop' : project.coordinator.turn.error && project.coordinator.session ? ' · R restart' : ''} · ↑↓ scroll · ${more}`
                          : reading
                            ? `${answering}m reply${working ? ' · s stop' : reading.turn.error && reading.session ? ' · R restart' : ''} · o open session · ↑↓ scroll · e edit${reading.pr ? ' · O pull request' : ''} · esc threads · tab conversation`
                            : thread
                              ? `${answering}⏎ read · t reply${working ? ' · s stop' : ` · x ${project.groups[thread.id] === 'resolved' ? 'reopen' : 'resolve'}`} · o open session · e edit · d delete${thread.pr ? ` · O pull request · w ${thread.unwatched ? 'watch it' : 'stop watching it'}` : ''} · m write · a new thread · / search · ${more}`
                              : action?.kind === 'setup'
                                ? `space include · u update setup · d dismiss all · ${more}`
                                : action?.kind === 'suggestion'
                                  ? `⏎ start${project.suggestions.length > 1 ? ' · g start all' : ''} · d dismiss · m write · ${more}`
                                  : tab === 'context'
                                    ? `${action?.kind === 'file' ? '⏎ open' : 'e edit'} · a attach · r repository · d remove · m write · ${more}`
                                    : tab === 'schedules'
                                      ? `space on/off · a add · d delete · m write · ${more}`
                                      : tab === 'settings'
                                        ? `⏎ change · m write · ${more}`
                                        : tab === 'overview'
                                          ? `m write · a new thread · / search · ${more}`
                                          : `m write · ${more}`

  return (
    <box
      {...(docked
        ? { width, height }
        : {
            position: 'absolute' as const,
            top: 1,
            left: Math.max(Math.floor((width - totalW) / 2), 0),
            width: totalW,
            height: totalH,
            zIndex,
            border: true,
            borderStyle: 'single' as const,
            borderColor: theme.cyan,
          })}
      backgroundColor={theme.surface}
      flexDirection="column"
      overflow="hidden"
    >
      {project ? (
        <box height={1} flexShrink={0} paddingX={1} flexDirection="row" backgroundColor={theme.surface2}>
          <box flexShrink={0} height={1} {...pressed(chooseProject)}>
            <text fg={theme.cyan} wrapMode="none" selectable={false}>
              {fitText(`${project.icon ?? '▦'} ${project.name} ▾`, Math.max(10, Math.floor(frameW / 2))).trimEnd()}
            </text>
          </box>
          <text fg={project.coordinator.turn.needsInput || project.coordinator.turn.error ? theme.amber : theme.muted} wrapMode="none">
            {fitText(
              `  ${project.coordinator.provider} · ${coordinatorLine(project)}${project.waiting ? ` · ${project.waiting} waiting on you` : ''}${view.projects.length > 1 ? ` · project ${view.projects.findIndex((item) => item.id === id) + 1} of ${view.projects.length}` : ''}`,
              Math.max(4, frameW - 4 - Math.min(Math.floor(frameW / 2), cells(project.name) + 4)),
            )}
          </text>
        </box>
      ) : null}
      {project ? (
        <box flexDirection="row" flexGrow={1} minHeight={1}>
          {split || onCoordinator ? (
            <box
              width={chatW}
              flexShrink={0}
              flexDirection="column"
              overflow="hidden"
              paddingTop={1}
              paddingX={gutter}
              onMouseDown={(event) => {
                if (!event.defaultPrevented && !onCoordinator) setPane('chat')
              }}
            >
              <Talk
                key={id}
                conversation={talk.conversation}
                error={talk.error}
                project={project}
                thread={null}
                working={live(null)}
                width={talkW}
                theme={theme}
                scroll={chat}
                onThread={read}
                starts={starts}
              />
              {held ?? (
                <MessageBox
                  label={`chat:${id}`}
                  draft={draftOf('chat')}
                  placeholder={writing === 'chat' ? 'Ask a question or start a task…' : '⏎ Ask a question or start a task…'}
                  writing={writing === 'chat'}
                  focused={focused}
                  lit={onCoordinator}
                  width={talkW}
                  theme={theme}
                  input={box}
                  onWrite={() => {
                    stopWriting()
                    write('chat')
                  }}
                />
              )}
            </box>
          ) : null}
          {split || !onCoordinator ? (
            <box
              width={sideW}
              flexShrink={0}
              flexDirection="column"
              overflow="hidden"
              paddingTop={1}
              {...(split ? { border: ['left' as const], borderColor: onCoordinator ? theme.border : theme.cyan } : {})}
              onMouseDown={(event) => {
                if (!event.defaultPrevented && onCoordinator) {
                  stopWriting()
                  setPane('side')
                }
              }}
            >
              {reading ? (
                <>
                  <box paddingX={1} height={2} flexShrink={0} flexDirection="row" {...pressed(() => view.read(null))}>
                    <text fg={theme.cyan} selectable={false}>
                      {'‹ '}
                    </text>
                    <text fg={GROUP_COLOR(theme, project.groups[reading.id])} selectable={false}>{`${GROUP_GLYPH[project.groups[reading.id]!]} `}</text>
                    <text fg={theme.text} wrapMode="none" selectable={false}>
                      {fitText(`${reading.title}  ${reading.agent.provider}${reading.pr ? ` · PR #${reading.pr.number}` : ''}`, inner - 4)}
                    </text>
                  </box>
                  <Talk
                    key={reading.id}
                    conversation={threadTalk.conversation}
                    error={threadTalk.error}
                    project={project}
                    thread={reading}
                    working={live(reading)}
                    width={sideW - (split ? 1 : 0)}
                    theme={theme}
                    scroll={scroll}
                    onThread={read}
                  />
                  {held ?? (
                    <MessageBox
                      label={`thread:${reading.id}`}
                      draft={draftOf('side')}
                      placeholder="Reply in thread"
                      writing={writing === 'side'}
                      focused={focused}
                      lit={!onCoordinator}
                      width={sideW - (split ? 1 : 0)}
                      theme={theme}
                      input={box}
                      onWrite={() => {
                        stopWriting()
                        write('side')
                      }}
                    />
                  )}
                </>
              ) : (
                <>
                  <box paddingX={2} height={2} flexShrink={0}>
                    <ClickableTabs
                      tabs={TABS.map((item) => TAB_LABELS[item])}
                      active={TABS.indexOf(tab)}
                      theme={theme}
                      onSelect={switchTab}
                      numbered={inner >= TABS_WIDTH + 20}
                      gap={inner >= TABS_WIDTH + 25 ? 3 : 2}
                      width={inner}
                    />
                  </box>
                  {search ? (
                    <box paddingX={1} height={1} flexShrink={0} {...pressed(() => setSearch(''))}>
                      <text fg={theme.amber} wrapMode="none" selectable={false}>
                        {fitText(`Matching "${search}" · esc clears`, inner)}
                      </text>
                    </box>
                  ) : null}
                  {rows.length === 1 && rows[0]!.id === 'empty' ? (
                    <box flexGrow={1} paddingX={3} paddingBottom={4} justifyContent="center" flexDirection="column">
                      <text fg={theme.muted} wrapMode="word">
                        {rows[0]!.text}
                      </text>
                      {search ? null : (
                        <box marginTop={1}>
                          <KeyHints hint={tab === 'schedules' ? 'a add a schedule' : 'a start one yourself'} theme={theme} fg={theme.text} width={inner} />
                        </box>
                      )}
                    </box>
                  ) : (
                    <scrollbox ref={scroll} flexGrow={1} minHeight={1} paddingX={2}>
                      {rows.map((item, index) => {
                        const here = index === at && !onCoordinator
                        return (
                          <box
                            key={item.id}
                            id={`project-row-${item.id}`}
                            flexShrink={0}
                            flexDirection="column"
                            paddingTop={
                              index &&
                              (item.tone === 'heading' ||
                                item.id === 'u0' ||
                                item.id === 'scan' ||
                                (['setup', 'suggestion'].includes(item.action?.kind ?? '') && rows[index - 1]!.tone !== 'heading'))
                                ? 1
                                : 0
                            }
                            backgroundColor={here ? theme.surface3 : undefined}
                            {...(item.action
                              ? rowMouse({
                                  index,
                                  selected: here || item.action.kind === 'thread' || item.action.kind === 'group',
                                  select: (value) => {
                                    setArmed('')
                                    setPane('side')
                                    setCursor(rows[value]!.id)
                                  },
                                  activate: () => {
                                    setPane('side')
                                    setCursor(item.id)
                                    if (item.action!.kind === 'thread') read(item.id)
                                    else if (item.action!.kind === 'group') view.fold(item.action!.group)
                                    else activate()
                                  },
                                })
                              : {})}
                          >
                            <box flexDirection="row" flexShrink={0}>
                              {item.value === undefined ? null : (
                                <text width={label + 1} flexShrink={0} fg={theme.muted} wrapMode="none" selectable={false}>
                                  {fitText(item.text, label)}
                                </text>
                              )}
                              <text
                                flexGrow={1}
                                fg={color(item)}
                                attributes={item.tone === 'heading' ? TextAttributes.BOLD : TextAttributes.NONE}
                                wrapMode={item.action ? 'none' : 'word'}
                                selectable={false}
                              >
                                {item.value !== undefined
                                  ? fitText(item.value, inner - label - 2)
                                  : item.action
                                    ? fitText(item.text, inner - 1 - (item.age ? item.age.length + 1 : 0))
                                    : item.text}
                              </text>
                              {item.age ? (
                                <text flexShrink={0} fg={theme.dim} selectable={false}>
                                  {item.age}
                                </text>
                              ) : null}
                            </box>
                            {item.detail && (here || item.value === undefined) ? (
                              <box paddingLeft={2} flexShrink={0}>
                                <text fg={theme.muted} wrapMode={here ? 'word' : 'none'} selectable={false}>
                                  {here ? clip(item.detail, 6) : fitText(item.detail, inner - 3)}
                                </text>
                              </box>
                            ) : null}
                          </box>
                        )
                      })}
                    </scrollbox>
                  )}
                </>
              )}
            </box>
          ) : null}
        </box>
      ) : (
        <box paddingX={2} paddingTop={1} flexDirection="column" flexGrow={1}>
          <text fg={theme.cyan}>▦ Projects</text>
          <text fg={theme.muted} wrapMode="word">
            {view.loaded
              ? 'A project is one ongoing conversation that splits your work into threads, each a full session on its own branch, and shows what needs you.'
              : 'Loading…'}
          </text>
          {view.loaded ? (
            <box marginTop={1}>
              <KeyHints hint="n new project here" theme={theme} fg={theme.text} width={frameW - 4} />
            </box>
          ) : null}
        </box>
      )}
      {pending && !ask && !choosing ? (
        <box flexShrink={0} paddingX={1} flexDirection="column" border borderColor={theme.amber}>
          <text fg={theme.amber} wrapMode="word">
            {pending.title}
          </text>
          {[pending.detail, pending.command, pending.diff, pending.plan, ...(pending.questions ?? []).map((question) => question.question)]
            .filter(Boolean)
            .map((text, index) => (
              <text key={index} fg={theme.text} wrapMode="word">
                {clip(text!, Math.max(3, Math.floor(totalH / 4)))}
              </text>
            ))}
        </box>
      ) : null}
      {owner?.turn.answerError ? (
        <box paddingX={1} flexShrink={0}>
          <text fg={theme.red} wrapMode="word">{`Your answer did not go through: ${owner.turn.answerError}`}</text>
        </box>
      ) : null}
      {choosing && !ask ? (
        <box flexShrink={0} paddingX={1} flexDirection="column" border borderColor={theme.cyan}>
          <text fg={theme.amber} wrapMode="word">
            {choosing.label}
          </text>
          {choosing.options.slice(Math.max(0, pick - 8), Math.max(0, pick - 8) + 9).map((option, slot) => {
            const index = Math.max(0, pick - 8) + slot
            return (
              <box
                key={index}
                flexShrink={0}
                flexDirection="column"
                backgroundColor={index === pick ? theme.surface3 : undefined}
                {...pressed(() => choose(index))}
              >
                <text fg={theme.text} wrapMode="word" selectable={false}>{`${index < 9 ? index + 1 : ' '} ${option.label}`}</text>
                {option.detail ? <text fg={theme.muted} wrapMode="word" selectable={false}>{`  ${option.detail}`}</text> : null}
              </box>
            )
          })}
        </box>
      ) : null}
      {ask ? (
        <box height={ask.long ? Math.min(16, Math.floor(totalH / 2)) : 5} flexShrink={0} paddingX={1} flexDirection="column">
          <text fg={theme.amber} wrapMode="none">
            {fitText(ask.label, totalW - 4)}
          </text>
          <box flexGrow={1} border borderColor={theme.cyan}>
            <textarea
              key={ask.label}
              ref={input}
              initialValue={ask.initial ?? ''}
              focused={focused}
              width="100%"
              height="100%"
              keyBindings={
                ask.long
                  ? []
                  : [
                      { name: 'return', action: 'submit' },
                      { name: 'j', ctrl: true, action: 'newline' },
                      { name: 'linefeed', action: 'newline' },
                    ]
              }
            />
          </box>
        </box>
      ) : null}
      {view.problems.map((problem) => (
        <box key={problem} paddingX={1} flexShrink={0}>
          <text fg={theme.red} wrapMode="word">
            {problem}
          </text>
        </box>
      ))}
      {view.notice ? (
        <box paddingX={1} flexShrink={0}>
          <text fg={theme.amber} wrapMode="word">
            {view.notice}
          </text>
        </box>
      ) : null}
      <box paddingX={1} height={1} flexShrink={0} backgroundColor={theme.surface2}>
        <KeyHints hint={hint} theme={theme} fg={theme.muted} width={Math.max(totalW - 4, 10)} />
      </box>
      {help ? (
        <ShortcutHelp
          title="Projects"
          theme={theme}
          width={frameW}
          height={totalH - (docked ? 0 : 2)}
          scrollRef={helpScroll}
          onClose={() => setHelp(false)}
          groups={HELP}
        />
      ) : null}
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = { apiVersion: PLUGIN_API_VERSION, pluginId: 'projects', views: { projects: ProjectsSurface } }
