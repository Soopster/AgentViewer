/** @jsxImportSource @opentui/react */
// The Compound Engineering panel: the loop, plans, ideas, learnings, strategy and skills; documents, editing and a team run.
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ScrollBoxRenderable, TextareaRenderable } from '@opentui/core'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import { installWorkflowPack } from '../../../lib/plugins/workflowPacks'
import { ClickableTabs, fitText, KeyHints, rowMouse, type TuiPluginView, type TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { COMPOUND_PACK } from '../../../lib/compound/playbooks'
import { ceSessionKey } from '../../../lib/compound/types'
import { healthLines, pipelineAction, pipelineLine, skillCommand, TAB_LABELS, TABS } from '../model'
import { tabRows, type CeRow } from '../rows'
import { useCompound } from '../useCompound'

const Markdown = lazy(() => import('./Markdown').then((value) => ({ default: value.CompoundMarkdown })))
const viewSession = (services: TuiPluginViewProps['services']) => {
  const session = services.session?.session
  return session ? ceSessionKey(session) : undefined
}

function CompoundSurface({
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
  const view = useCompound({
    service: services.compound!,
    cwd: services.repository!.cwd,
    session: viewSession(services),
    useViewState,
    playbooks: services.playbooks,
    launch: services['run-launch'],
  })
  const { state, tab, draft, artifact, path } = view
  const [cursor, setCursor] = useViewState('cursor', 0)
  const [filtering, setFiltering] = useState(false)
  const [armed, setArmed] = useState(false)
  const editor = useRef<TextareaRenderable>(null),
    filter = useRef<TextareaRenderable>(null),
    scroll = useRef<ScrollBoxRenderable>(null)
  const editing = view.editing
  const rows = state ? tabRows(state, tab, view.query) : []
  const listed = !path && !editing && !view.team
  const pickable = rows.map((row, index) => (row.tone !== 'heading' ? index : -1)).filter((index) => index >= 0)
  const at = pickable.includes(cursor) ? cursor : (pickable.find((index) => index >= cursor) ?? pickable.at(-1) ?? 0)
  const selected = rows[at]

  useEffect(() => {
    if (listed && selected) scroll.current?.scrollChildIntoView(`ce-row-${selected.id}`)
  }, [listed, selected?.id])
  useEffect(() => {
    if (!listed) scroll.current?.scrollTo(0)
  }, [path, tab, listed])
  useEffect(() => {
    setCapture(focused && (editing || filtering) ? 'input' : false)
    return () => setCapture(false)
  }, [focused, editing, filtering, setCapture])
  useEffect(() => {
    setFiltering(false)
    setArmed(false)
  }, [tab, path])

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
  const activate = (row: CeRow | undefined) => {
    if (row?.open) view.openDocument(row.open)
    else if (row?.command) insert(row.command)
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
  const installReview = () => {
    if (!services.playbooks) {
      view.setNotice('Playbooks need the Coordinator')
      return
    }
    void view.installReview(async () =>
      (await installWorkflowPack(services.playbooks!, services.repository!.cwd, COMPOUND_PACK)).installed.length
        ? 'Installed the ce-review playbook'
        : 'The ce-review playbook is already there',
    )
  }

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
      if (filtering) {
        if (key.name === 'escape') {
          view.setQuery('')
          setFiltering(false)
          return true
        }
        if (key.name === 'return') {
          setFiltering(false)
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
      if (key.name === 'escape') {
        if (path) view.openDocument(null)
        else close()
      } else if (key.name === 'left' || key.name === 'h') switchTab(TABS.indexOf(tab) - 1)
      else if (key.name === 'right' || key.name === 'l' || key.name === 'tab') switchTab(TABS.indexOf(tab) + 1)
      else if (key.name === 'down' || key.name === 'j') move(1)
      else if (key.name === 'up' || key.name === 'k') move(-1)
      else if (key.name === 'pagedown') move(10)
      else if (key.name === 'pageup') move(-10)
      else if (key.name === 'return') {
        if (listed) activate(selected)
      } else if (key.sequence === 'c') {
        if (listed && selected?.command) insert(selected.command)
      } else if (key.sequence === 't') {
        const plan = listed ? selected?.plan : state?.plans.find((item) => item.path === path)
        if (plan && view.canTeam) void view.planTeam(plan)
        else view.setNotice('A team run needs a selected plan and the Coordinator')
      } else if (key.sequence === 'e') view.edit()
      else if (key.sequence === '/' && tab === 'learnings' && listed) setFiltering(true)
      else if (key.sequence === 'i') void view.initialize()
      else if (key.sequence === 'n') insert('/ce ')
      else if (key.sequence === 'r') insert('/ce /run ')
      else if (key.sequence === 'p') {
        const action = pipelineAction(state?.pipeline ?? null)
        if (action) insert(action.command)
      } else if (key.sequence === 's') {
        if (state?.pipeline?.status === 'done') insert(skillCommand('ce-commit-push-pr'))
      } else if (key.sequence === 'x') void view.stopPipeline()
      else if (key.sequence === 'w') installReview()
      return true
    })
    return () => registerKeys(null)
  })

  const docked = placement !== 'overlay'
  const totalW = docked ? width : Math.max(20, Math.min(width - 4, 128))
  const totalH = docked ? height : Math.max(10, height - 4)
  const inner = Math.max(totalW - 4, 10)
  const color = (row: CeRow) =>
    row.tone === 'heading' || row.tone === 'warn'
      ? theme.amber
      : row.tone === 'done'
        ? theme.green
        : row.tone === 'muted'
          ? theme.muted
          : row.tone === 'active'
            ? theme.cyan
            : theme.text
  const pipeline = state?.pipeline ?? null
  const action = pipelineAction(pipeline)
  const hint = editing
    ? '^s save · ^r reload from disk · ^x discard · esc keeps the draft'
    : filtering
      ? '⏎ keep filter · esc clear'
      : view.team
        ? `s save playbook · L ${armed ? 'again to start the team' : 'launch team'} · esc back`
        : path
          ? 'e edit · j/k scroll · t team · esc back'
          : tab === 'overview'
            ? `⏎ open/compose · n new idea · r pipeline${action ? ' · p approve' : ''}${pipeline && pipeline.status !== 'done' ? ' · x stop' : ''}${pipeline?.status === 'done' ? ' · s ship' : ''}${state && !state.configured ? ' · i initialize' : ''} · w review playbook · esc close`
            : tab === 'plans'
              ? '⏎ open · c compose · t team · n new idea · esc close'
              : tab === 'learnings'
                ? '⏎ open · / filter · c compose refresh · esc close'
                : tab === 'skills'
                  ? '⏎ put in composer · esc close'
                  : '⏎ open · c compose · esc close'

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
          {fitText(`∞ Compound Engineering · ${!state ? 'loading…' : state.configured ? `${state.docs}/` : 'not initialized'}`, inner)}
        </text>
      </box>
      <box paddingX={1} height={1} flexShrink={0}>
        <ClickableTabs tabs={TABS.map((item) => TAB_LABELS[item])} active={TABS.indexOf(tab)} theme={theme} onSelect={switchTab} gap={1} width={inner} />
      </box>
      {pipeline ? (
        <box paddingX={1} height={1} flexShrink={0}>
          <text fg={pipeline.status === 'running' ? theme.cyan : pipeline.status === 'done' ? theme.green : theme.amber} wrapMode="none">
            {fitText(pipelineLine(pipeline), inner)}
          </text>
        </box>
      ) : null}
      {tab === 'overview' && listed && state ? (
        <box paddingX={1} flexDirection="column" flexShrink={0}>
          {healthLines(state).map((line) => (
            <text key={line.text} fg={line.warn ? theme.amber : theme.muted} wrapMode="none">
              {fitText(`${line.warn ? '▲' : '✓'} ${line.text}`, inner)}
            </text>
          ))}
        </box>
      ) : null}
      {tab === 'learnings' && listed && (filtering || view.query) ? (
        <box height={1} flexShrink={0} paddingX={1} flexDirection="row">
          <text fg={theme.cyan} flexShrink={0}>
            {'/ '}
          </text>
          {filtering ? (
            <textarea
              ref={filter}
              initialValue={view.query}
              focused={focused}
              height={1}
              flexGrow={1}
              onContentChange={() => {
                setCursor(0)
                view.setQuery((filter.current?.plainText ?? '').replace(/\n/g, ''))
              }}
            />
          ) : (
            <text fg={theme.text}>{view.query}</text>
          )}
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
              <text fg={theme.cyan}>{`Team run · ${view.team.playbook.name} · up to ${view.team.playbook.maxAgents} agents, one worktree each`}</text>
              {view.team.playbook.phases.map((phase) => (
                <box key={phase.title} flexDirection="column" flexShrink={0}>
                  <text fg={theme.amber}>{phase.title}</text>
                  {phase.tasks.map((task) => (
                    <text key={task.key} fg={theme.text} wrapMode="word">{`  ${task.role === 'lead' ? 'lead' : 'teammate'} · ${task.title}`}</text>
                  ))}
                </box>
              ))}
              <text fg={theme.dim} wrapMode="word">{`Commit ${view.team.plan.path} first so teammates' worktrees can read it.`}</text>
            </box>
          ) : !state ? (
            <text fg={theme.dim}>Reading the repository…</text>
          ) : path ? (
            artifact ? (
              <Suspense fallback={<text fg={theme.dim}>…</text>}>
                <Markdown text={artifact.content} width={inner - 1} theme={theme} syntaxStyle={syntaxStyle} />
              </Suspense>
            ) : (
              <text fg={theme.dim}>Reading…</text>
            )
          ) : (
            rows.map((row, index) => (
              <box
                key={row.id}
                id={`ce-row-${row.id}`}
                flexShrink={0}
                backgroundColor={index === at && row.tone !== 'heading' ? theme.surface3 : undefined}
                {...(row.tone !== 'heading' ? rowMouse({ index, selected: index === at, select: setCursor, activate: () => activate(row) }) : {})}
              >
                <text fg={color(row)} wrapMode={index === at ? 'word' : 'none'} selectable={false}>
                  {index === at ? row.text : fitText(row.text, inner - 1)}
                </text>
              </box>
            ))
          )}
        </scrollbox>
      )}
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
  pluginId: 'compound-engineering',
  views: { 'compound-engineering': CompoundSurface },
}
