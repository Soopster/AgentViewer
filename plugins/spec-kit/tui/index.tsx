/** @jsxImportSource @opentui/react */
// The Spec Kit panel: features and stages, each artifact as a list or a document, editing, and a team run.
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ScrollBoxRenderable, TextareaRenderable } from '@opentui/core'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import { ClickableTabs, fitText, KeyHints, rowMouse, type TuiPluginView, type TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { specKitSessionKey } from '../../../lib/specKit/types'
import { command, healthLines, pipelineAction, pipelineLine, progressBar, TAB_LABELS, tabStage, TABS } from '../model'
import { selectable, tabRows, type SpecRow } from '../rows'
import { useSpecKit } from '../useSpecKit'

const SpecMarkdown = lazy(() => import('./SpecMarkdown').then((value) => ({ default: value.SpecMarkdown })))
const viewSession = (services: TuiPluginViewProps['services']) => {
  const session = services.session?.session
  return session ? specKitSessionKey(session) : undefined
}
const LIST_TABS = new Set(['overview', 'spec', 'tasks', 'checklists'])

function SpecKitSurface({
  services,
  theme,
  width,
  height,
  placement,
  zIndex,
  focused,
  syntaxStyle,
  registerKeys,
  setCapture,
  useState: useViewState,
  close,
}: TuiPluginViewProps) {
  const view = useSpecKit({
    service: services['spec-kit']!,
    cwd: services.repository!.cwd,
    session: viewSession(services),
    useViewState,
    playbooks: services.playbooks,
    launch: services['run-launch'],
  })
  const { state, tab, draft, artifact } = view
  const [cursor, setCursor] = useViewState('cursor', 0)
  const [raw, setRaw] = useViewState('raw', false)
  const [story, setStory] = useViewState<string | null>('story', null)
  const [asking, setAsking] = useState<number | null>(null)
  const [armed, setArmed] = useState(false)
  const editor = useRef<TextareaRenderable>(null),
    answer = useRef<TextareaRenderable>(null),
    scroll = useRef<ScrollBoxRenderable>(null)
  const editing = view.editing
  const rows = state ? tabRows(state, tab, view.path, story) : []
  const listed = LIST_TABS.has(tab) && !(raw && tab !== 'overview') && !editing && !view.team
  const pickable = rows.map((row, index) => (selectable(row) ? index : -1)).filter((index) => index >= 0)
  const at = pickable.includes(cursor) ? cursor : (pickable.find((index) => index >= cursor) ?? pickable.at(-1) ?? 0)
  const selected = rows[at]

  useEffect(() => {
    if (listed && selected) scroll.current?.scrollChildIntoView(`speckit-row-${selected.id}`)
  }, [listed, selected?.id])
  useEffect(() => {
    if (!listed) scroll.current?.scrollTo(0)
  }, [view.path, tab, raw])
  useEffect(() => {
    setCapture(focused && (editing || asking !== null) ? 'input' : false)
    return () => setCapture(false)
  }, [focused, editing, asking, setCapture])
  useEffect(() => {
    setAsking(null)
    setArmed(false)
  }, [tab, view.path])

  const insert = (text: string) => {
    if (!services.composer?.insertText) {
      view.setNotice(`Open a chat, then type ${text.trim()}`)
      return
    }
    services.composer.insertText(text, `${text.trim()} is in the composer`)
    if (placement === 'overlay') close()
  }
  const switchTab = (index: number) => {
    setCursor(0)
    view.setTab(TABS[(index + TABS.length) % TABS.length]!)
  }
  const activate = (row: SpecRow | undefined) => {
    if (!row) return
    if (row.feature) void view.select(row.feature)
    else if (row.clarification !== undefined) setAsking(row.clarification)
    else if (row.command) insert(row.command)
    else if (row.box) void view.toggle(row.box.line, !row.box.done)
  }
  const move = (delta: number) => {
    if (!listed) {
      scroll.current?.scrollBy(delta)
      return
    }
    const index = pickable.indexOf(at)
    const next = pickable[Math.max(0, Math.min(pickable.length - 1, index + delta))]
    if (next !== undefined) setCursor(next)
  }
  const stories = state?.active?.spec?.stories.map((item) => item.id) ?? []

  useEffect(() => {
    registerKeys((key) => {
      if (!focused) return false
      if (editing) {
        if (key.name === 'escape') {
          view.closeEditor()
          return true
        }
        if (key.ctrl && key.name === 's') {
          void view.save()
          return true
        }
        if (key.ctrl && key.name === 'r') {
          void view.reload()
          return true
        }
        if (key.ctrl && key.name === 'x') {
          view.discard()
          return true
        }
        return false
      }
      if (asking !== null) {
        if (key.name === 'escape') {
          setAsking(null)
          return true
        }
        if (key.name === 'return') {
          const text = answer.current?.plainText ?? ''
          if (text.trim())
            void view.clarify(asking, text).then((ok) => {
              if (ok) setAsking(null)
            })
          return true
        }
        return false
      }
      if (key.ctrl && key.name === 'c') {
        close()
        return true
      }
      if (key.ctrl || key.meta) return false
      if (view.team) {
        if (key.name === 'escape') {
          setArmed(false)
          view.cancelTeam()
        } else if (key.sequence === 's') void view.saveTeam()
        else if (key.sequence === 'L') {
          if (armed) {
            setArmed(false)
            void view.launchTeam()
          } else setArmed(true)
        } else if (key.name === 'j' || key.name === 'down') move(1)
        else if (key.name === 'k' || key.name === 'up') move(-1)
        return true
      }
      const digit = Number(key.sequence)
      if (digit >= 1 && digit <= TABS.length) {
        switchTab(digit - 1)
        return true
      }
      if (key.name === 'escape') close()
      else if (key.name === 'left' || key.name === 'h') switchTab(TABS.indexOf(tab) - 1)
      else if (key.name === 'right' || key.name === 'l' || key.name === 'tab') switchTab(TABS.indexOf(tab) + 1)
      else if (key.name === 'down' || key.name === 'j') move(1)
      else if (key.name === 'up' || key.name === 'k') move(-1)
      else if (key.name === 'pagedown') move(10)
      else if (key.name === 'pageup') move(-10)
      else if (key.name === 'return') {
        if (listed) activate(selected)
        else if (!view.path && tabStage[tab]) insert(command(tabStage[tab]!))
      } else if (key.name === 'space') {
        if (selected?.box) void view.toggle(selected.box.line, !selected.box.done)
      } else if (key.sequence === 'e') view.edit()
      else if (key.sequence === 'v') setRaw(!raw)
      else if (key.sequence === 'i') void view.initialize()
      else if (key.sequence === 'n') {
        if (state?.active) insert(state.active.next.command)
        else insert('/speckit ')
      } else if (key.sequence === 'r') insert('/speckit /run ')
      else if (key.sequence === 'p') {
        const action = pipelineAction(state?.pipeline ?? null)
        if (action) insert(action.command)
      } else if (key.sequence === 'x') void view.stopPipeline()
      else if (key.sequence === 't') {
        if (view.canTeam) void view.planTeam()
        else view.setNotice('A team run needs open tasks and the Coordinator')
      } else if (key.sequence === 'f' && tab === 'tasks') {
        setCursor(0)
        setStory(stories[stories.indexOf(story ?? '') + 1] ?? null)
      } else if ((key.sequence === '[' || key.sequence === ']') && view.artifacts.length) {
        const index = view.artifacts.findIndex((item) => item.path === view.path)
        setCursor(0)
        view.pick(view.artifacts[(index + (key.sequence === ']' ? 1 : view.artifacts.length - 1)) % view.artifacts.length]!.path)
      }
      return true
    })
    return () => registerKeys(null)
  })

  const docked = placement !== 'overlay'
  const totalW = docked ? width : Math.max(20, Math.min(width - 4, 128))
  const totalH = docked ? height : Math.max(10, height - 4)
  const inner = Math.max(totalW - 4, 10)
  const color = (row: SpecRow) =>
    row.tone === 'heading'
      ? theme.amber
      : row.tone === 'warn'
        ? theme.amber
        : row.tone === 'done'
          ? theme.green
          : row.tone === 'muted'
            ? theme.muted
            : row.tone === 'active'
              ? theme.cyan
              : theme.text
  const active = state?.active
  const pipeline = state?.pipeline && state.pipeline.status !== 'done' ? state.pipeline : null
  const hint = editing
    ? '^s save · ^r reload from disk · ^x discard · esc keeps the draft'
    : asking !== null
      ? '⏎ write the answer into the spec · esc cancel'
      : view.team
        ? `s save playbook · L ${armed ? 'again to start the team' : 'launch team'} · esc back`
        : tab === 'overview'
          ? `⏎ open/compose · n next step · r pipeline${pipelineAction(pipeline) ? ' · p approve' : ''}${pipeline ? ' · x stop' : ''}${state && !state.initialized ? ' · i initialize' : ''} · esc close`
          : tab === 'tasks'
            ? 'space tick · ⏎ implement · f story · t team · e edit · v document · n next · esc close'
            : tab === 'checklists'
              ? 'space tick · [ ] checklist · e edit · v document · n next · esc close'
              : tab === 'spec'
                ? '⏎ answer · e edit · v document · n next step · esc close'
                : 'e edit · [ ] file · j/k scroll · n next step · esc close'

  return (
    <box
      {...(docked
        ? { width, height }
        : {
            position: 'absolute' as const,
            top: 2,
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
      <box paddingX={1} height={1} flexShrink={0} backgroundColor={theme.surface2}>
        <text fg={theme.cyan} wrapMode="none">
          {fitText(
            `▤ Spec Kit · ${!state ? 'loading…' : active ? `${active.id} · ${active.title}` : state.initialized ? 'no feature' : 'not initialized'}${active?.total ? `  ${progressBar(active.done, active.total)}` : ''}`,
            inner,
          )}
        </text>
      </box>
      <box paddingX={1} height={1} flexShrink={0}>
        <ClickableTabs tabs={TABS.map((item) => TAB_LABELS[item])} active={TABS.indexOf(tab)} theme={theme} onSelect={switchTab} gap={1} width={inner} />
      </box>
      {pipeline ? (
        <box paddingX={1} height={1} flexShrink={0}>
          <text fg={pipeline.status === 'running' ? theme.cyan : theme.amber} wrapMode="none">
            {fitText(pipelineLine(pipeline), inner)}
          </text>
        </box>
      ) : null}
      {tab === 'overview' && state ? (
        <box paddingX={1} flexDirection="column" flexShrink={0}>
          {active ? (
            <text fg={theme.text} wrapMode="none">
              {fitText(`Next: ${active.next.command.trim()} · ${active.next.reason}`, inner)}
            </text>
          ) : null}
          {healthLines(state).map((line) => (
            <text key={line.text} fg={line.warn ? theme.amber : theme.muted} wrapMode="none">
              {fitText(`${line.warn ? '▲' : '✓'} ${line.text}`, inner)}
            </text>
          ))}
        </box>
      ) : null}
      {tab !== 'overview' && view.artifacts.length > 1 ? (
        <box paddingX={1} height={1} flexShrink={0}>
          <text fg={theme.dim} wrapMode="none">
            {fitText(view.artifacts.map((item) => (item.path === view.path ? `[${item.label}]` : item.label)).join('  '), inner)}
          </text>
        </box>
      ) : null}
      {tab === 'tasks' && story ? (
        <box paddingX={1} height={1} flexShrink={0}>
          <text fg={theme.cyan}>{`Story ${story}`}</text>
        </box>
      ) : null}
      {editing && draft ? (
        <box flexGrow={1} minHeight={1} paddingX={1} flexDirection="column">
          <text fg={theme.dim} flexShrink={0} wrapMode="none">
            {fitText(
              `Editing ${draft.path}${artifact && artifact.sha256 !== draft.sha256 ? ' · changed on disk since you started (^r to reload)' : ''}`,
              inner,
            )}
          </text>
          <textarea
            key={`${draft.path}:${draft.sha256}`}
            ref={editor}
            initialValue={draft.text}
            focused={focused}
            flexGrow={1}
            width="100%"
            onContentChange={() => view.write(editor.current?.plainText ?? '')}
          />
        </box>
      ) : (
        <scrollbox ref={scroll} flexGrow={1} minHeight={1} paddingX={1}>
          {view.team ? (
            <box flexDirection="column">
              <text fg={theme.cyan}>{`Team run · ${view.team.name} · up to ${view.team.maxAgents} agents, one worktree each`}</text>
              {view.team.phases.map((phase) => (
                <box key={phase.title} flexDirection="column" flexShrink={0}>
                  <text fg={theme.amber}>{phase.title}</text>
                  {phase.tasks.map((task) => (
                    <text key={task.key} fg={theme.text} wrapMode="word">{`  ${task.role === 'lead' ? 'lead' : 'teammate'} · ${task.title}`}</text>
                  ))}
                </box>
              ))}
              <text fg={theme.dim} wrapMode="word">
                Commit specs/ first so teammates' worktrees can see the design documents.
              </text>
            </box>
          ) : !state ? (
            <text fg={theme.dim}>Reading the repository…</text>
          ) : listed && rows.length ? (
            rows.map((row, index) => (
              <box
                key={row.id}
                id={`speckit-row-${row.id}`}
                flexShrink={0}
                backgroundColor={index === at && selectable(row) ? theme.surface3 : undefined}
                {...(selectable(row) ? rowMouse({ index, selected: index === at, select: setCursor, activate: () => activate(row) }) : {})}
              >
                <text fg={color(row)} wrapMode={index === at ? 'word' : 'none'} selectable={false}>
                  {index === at
                    ? `${'  '.repeat(row.indent ?? 0)}${row.box ? (row.box.done ? '[x] ' : '[ ] ') : ''}${row.text}`
                    : fitText(`${'  '.repeat(row.indent ?? 0)}${row.box ? (row.box.done ? '[x] ' : '[ ] ') : ''}${row.text}`, inner - 1)}
                </text>
              </box>
            ))
          ) : artifact ? (
            <Suspense fallback={<text fg={theme.dim}>…</text>}>
              <SpecMarkdown text={artifact.content} width={inner - 1} theme={theme} syntaxStyle={syntaxStyle} />
            </Suspense>
          ) : (
            <text fg={theme.muted} wrapMode="word">
              {tabStage[tab] ? `Nothing here yet. ⏎ puts /speckit /${tabStage[tab]} in the composer.` : 'Nothing here yet.'}
            </text>
          )}
        </scrollbox>
      )}
      {asking !== null ? (
        <box height={4} flexShrink={0} paddingX={1} flexDirection="column">
          <text fg={theme.amber} wrapMode="none">
            {fitText(active?.spec?.clarifications[asking]?.question ?? '', inner)}
          </text>
          <box height={3} border borderColor={theme.cyan}>
            <textarea
              ref={answer}
              initialValue=""
              focused={focused}
              width="100%"
              height="100%"
              placeholder="Your answer…"
              keyBindings={[{ name: 'return', action: 'submit' }]}
            />
          </box>
        </box>
      ) : null}
      {view.notice ? (
        <box paddingX={1} flexShrink={0}>
          <text fg={theme.amber} wrapMode="word">
            {view.notice}
          </text>
        </box>
      ) : null}
      <box paddingX={1} height={1} flexShrink={0} backgroundColor={theme.surface2}>
        <KeyHints hint={hint} theme={theme} fg={theme.dim} width={inner} />
      </box>
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'spec-kit',
  views: { 'spec-kit': SpecKitSurface },
}
