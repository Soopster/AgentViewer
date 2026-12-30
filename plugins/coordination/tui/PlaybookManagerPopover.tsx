/** @jsxImportSource @opentui/react */
import { PopoverDetachButton, popoverFrameCells, popoverRootProps, KeyHints, rowMouse, useKeyDispatch } from '../../../tui/opentui/shell/sdk'
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ScrollBoxRenderable, TextareaAction, TextareaRenderable } from '@opentui/core'
import type { PlaybookPhase, PlaybookSummary, PlaybookTask, RunPlaybook } from '../../../lib/agentProtocol'
import type { PluginPlaybookService } from '../../../lib/plugins/playbooks'
import { createPluginResourceScope, type TuiThemePalette, type TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'

type ManagerKey = { name: string; ctrl: boolean; shift: boolean; meta?: boolean; option?: boolean; sequence: string }
type ManagerMode = 'list' | 'edit' | 'delete'
type EditorFocus =
  | 'name'
  | 'description'
  | 'argsHint'
  | 'maxAgents'
  | 'gateCommand'
  | 'approval'
  | 'autonomy'
  | 'review'
  | 'phaseNav'
  | 'phaseTitle'
  | 'taskNav'
  | 'taskKey'
  | 'taskTitle'
  | 'taskDetail'
  | 'taskRole'
  | 'taskSeat'
  | 'taskProvider'
  | 'taskModel'
  | 'taskPaths'
  | 'taskDeps'
  | 'taskVerify'

export type PlaybookManagerPopoverProps = {
  theme: TuiThemePalette
  width: number
  height: number
  cwd: string
  onClose: () => void
  service: PluginPlaybookService
  useState: TuiPluginViewProps['useState']
  onChanged?: (playbooks: PlaybookSummary[], selectedName?: string) => void
  onNotice: (kind: 'info' | 'error', message: string, duration?: number) => void
  onKeyHandlerReady?: (handler: (key: ManagerKey) => boolean) => void
  /** Fill the given box inside a window, with no frame of its own. */
  docked?: boolean
  /** Shows the `⧉ window` button: break the popover out into a window. */
  onDetach?: () => void
}

const NEW_PLAYBOOK: RunPlaybook = {
  name: 'new-playbook',
  description: 'Describe when this workflow should be used',
  argsHint: 'Describe the target or outcome',
  maxAgents: 3,
  autonomy: 'medium',
  requireReview: true,
  phases: [
    {
      title: 'Execute',
      tasks: [
        {
          key: 'work',
          title: 'Implement the requested outcome',
          detail: 'Complete the requested outcome with focused changes and proportionate verification.',
          role: 'teammate',
        },
      ],
    },
    {
      title: 'Integrate',
      tasks: [
        {
          key: 'integrate',
          title: 'Review and integrate',
          detail: 'Review the completed lane, run final verification, and synthesize the result.',
          role: 'lead',
          dependsOn: ['work'],
        },
      ],
    },
  ],
}

const EDITOR_FOCUS_ORDER: EditorFocus[] = [
  'name',
  'description',
  'argsHint',
  'maxAgents',
  'gateCommand',
  'approval',
  'autonomy',
  'review',
  'phaseNav',
  'phaseTitle',
  'taskNav',
  'taskKey',
  'taskTitle',
  'taskDetail',
  'taskRole',
  'taskSeat',
  'taskProvider',
  'taskModel',
  'taskPaths',
  'taskDeps',
  'taskVerify',
]
const MULTILINE_EDITOR_FIELDS = new Set<EditorFocus>(['description', 'argsHint', 'taskDetail', 'taskVerify'])
const PLAYBOOK_PROVIDERS: NonNullable<PlaybookTask['provider']>[] = ['codex', 'claude', 'copilot', 'opencode', 'pi', 'acp']
const MULTILINE_KEY_BINDINGS: Array<{ name: string; action: TextareaAction }> = [
  { name: 'return', action: 'newline' },
  { name: 'kpenter', action: 'newline' },
  { name: 'linefeed', action: 'newline' },
]

function clip(value: string, width: number): string {
  if (width <= 0) return ''
  return value.length <= width ? value : `${value.slice(0, Math.max(0, width - 1))}…`
}

function clonePlaybook(playbook: RunPlaybook): RunPlaybook {
  return structuredClone(playbook)
}

function csv(values?: string[]): string {
  return values?.join(', ') ?? ''
}

function parseCsv(value: string): string[] | undefined {
  const values = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
  return values.length > 0 ? values : undefined
}

export function PlaybookManagerPopover({
  theme,
  width,
  height,
  cwd,
  service,
  useState: usePluginState,
  onClose,
  onChanged,
  onNotice,
  onKeyHandlerReady,
  docked = false,
  onDetach,
}: PlaybookManagerPopoverProps) {
  const [playbooks, setPlaybooks] = useState<PlaybookSummary[]>([])
  const [invalidCount, setInvalidCount] = useState(0)
  const [selectedIndex, setSelectedIndex] = usePluginState(`playbooks:${cwd}:selectedIndex`, 0)
  const keyDispatch = useKeyDispatch()
  const [mode, setMode] = usePluginState<ManagerMode>(`playbooks:${cwd}:mode`, 'list')
  const [editingName, setEditingName] = usePluginState<string | null>(`playbooks:${cwd}:editingName`, null)
  const [draft, setDraft] = usePluginState<RunPlaybook>(`playbooks:${cwd}:draft`, NEW_PLAYBOOK)
  const [phaseIndex, setPhaseIndex] = usePluginState(`playbooks:${cwd}:phaseIndex`, 0)
  const [taskIndex, setTaskIndex] = usePluginState(`playbooks:${cwd}:taskIndex`, 0)
  const [editorFocus, setEditorFocus] = usePluginState<EditorFocus>(`playbooks:${cwd}:editorFocus`, 'name')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const multilineEditorRef = useRef<TextareaRenderable | null>(null)
  const editorScrollRef = useRef<ScrollBoxRenderable | null>(null)

  const owner = useMemo(() => ({ cwd, service }), [cwd, service])
  const currentOwner = useRef(owner)
  useLayoutEffect(() => {
    currentOwner.current = owner
  }, [owner])
  const scopeRef = useRef<ReturnType<typeof createPluginResourceScope> | null>(null)
  const isActive = useCallback(
    (scope: ReturnType<typeof createPluginResourceScope> | null) =>
      Boolean(scope && scopeRef.current === scope && currentOwner.current === owner && !scope.signal.aborted),
    [owner],
  )

  const reload = useCallback(
    async (preferredName?: string, scope = scopeRef.current) => {
      if (!scope || !isActive(scope)) return
      const listing = await service.list(cwd, scope.signal)
      if (!isActive(scope)) return
      setPlaybooks(listing.playbooks)
      setInvalidCount(listing.invalid.length)
      const nextIndex = preferredName
        ? Math.max(
            0,
            listing.playbooks.findIndex((entry) => entry.name === preferredName),
          )
        : Math.min(selectedIndex, Math.max(0, listing.playbooks.length - 1))
      setSelectedIndex(nextIndex)
      onChanged?.(listing.playbooks, preferredName)
    },
    [cwd, service, onChanged, selectedIndex, isActive, setSelectedIndex],
  )

  useEffect(() => {
    const scope = createPluginResourceScope('coordination')
    scopeRef.current = scope
    void service
      .list(cwd, scope.signal)
      .then((listing) => {
        if (!isActive(scope)) return
        setPlaybooks(listing.playbooks)
        setInvalidCount(listing.invalid.length)
        onChanged?.(listing.playbooks)
      })
      .catch((caught) => {
        if (isActive(scope)) setError(caught instanceof Error ? caught.message : 'Failed to load playbooks')
      })
    return () => {
      scope.dispose()
      if (scopeRef.current === scope) scopeRef.current = null
    }
  }, [cwd, service, onChanged, isActive])

  const resetEditor = useCallback((playbook: RunPlaybook, previousName: string | null) => {
    setDraft(clonePlaybook(playbook))
    setEditingName(previousName)
    setPhaseIndex(0)
    setTaskIndex(0)
    setEditorFocus('name')
    setError(null)
    setMode('edit')
  }, [])

  const beginEdit = useCallback(async () => {
    const selected = playbooks[selectedIndex]
    const scope = scopeRef.current
    if (!selected || busy || !scope || !isActive(scope)) return
    setBusy(true)
    setError(null)
    try {
      const playbook = await service.read(cwd, selected.name, scope.signal)
      if (isActive(scope)) resetEditor(playbook, selected.name)
    } catch (caught) {
      if (isActive(scope)) setError(caught instanceof Error ? caught.message : 'Failed to open playbook')
    } finally {
      const active = isActive(scope)
      setBusy((previous) => (active ? false : previous))
    }
  }, [busy, cwd, service, isActive, playbooks, resetEditor, selectedIndex])

  const updateDraft = useCallback((patch: Partial<RunPlaybook>) => {
    setDraft((current) => ({ ...current, ...patch }))
  }, [])

  const updatePhase = useCallback(
    (patch: Partial<PlaybookPhase>) => {
      setDraft((current) => ({
        ...current,
        phases: current.phases.map((phase, index) => (index === phaseIndex ? { ...phase, ...patch } : phase)),
      }))
    },
    [phaseIndex],
  )

  const updateTask = useCallback(
    (patch: Partial<PlaybookTask>) => {
      setDraft((current) => ({
        ...current,
        phases: current.phases.map((phase, index) =>
          index === phaseIndex ? { ...phase, tasks: phase.tasks.map((task, taskOffset) => (taskOffset === taskIndex ? { ...task, ...patch } : task)) } : phase,
        ),
      }))
    },
    [phaseIndex, taskIndex],
  )

  const addPhase = useCallback(() => {
    const nextIndex = draft.phases.length
    setDraft((current) => ({
      ...current,
      phases: [
        ...current.phases,
        {
          title: `Phase ${nextIndex + 1}`,
          tasks: [{ key: `task-${nextIndex + 1}`, title: 'New task', detail: 'Describe the task outcome.', role: 'teammate' }],
        },
      ],
    }))
    setPhaseIndex(nextIndex)
    setTaskIndex(0)
    setEditorFocus('phaseTitle')
  }, [draft.phases.length])

  const addTask = useCallback(() => {
    const nextIndex = draft.phases[phaseIndex]?.tasks.length ?? 0
    updatePhase({
      tasks: [
        ...(draft.phases[phaseIndex]?.tasks ?? []),
        { key: `task-${phaseIndex + 1}-${nextIndex + 1}`, title: 'New task', detail: 'Describe the task outcome.', role: 'teammate' },
      ],
    })
    setTaskIndex(nextIndex)
    setEditorFocus('taskTitle')
  }, [draft.phases, phaseIndex, updatePhase])

  const deleteTask = useCallback(() => {
    const phase = draft.phases[phaseIndex]
    if (!phase || phase.tasks.length <= 1) {
      setError('Every phase needs at least one task')
      return
    }
    updatePhase({ tasks: phase.tasks.filter((_, index) => index !== taskIndex) })
    setTaskIndex(Math.max(0, taskIndex - 1))
  }, [draft.phases, phaseIndex, taskIndex, updatePhase])

  const deletePhase = useCallback(() => {
    if (draft.phases.length <= 1) {
      setError('A playbook needs at least one phase')
      return
    }
    setDraft((current) => ({ ...current, phases: current.phases.filter((_, index) => index !== phaseIndex) }))
    setPhaseIndex(Math.max(0, phaseIndex - 1))
    setTaskIndex(0)
  }, [draft.phases.length, phaseIndex])

  const saveDraft = useCallback(async () => {
    const scope = scopeRef.current
    if (busy || !scope || !isActive(scope)) return
    setBusy(true)
    setError(null)
    try {
      const result = await service.write(cwd, draft, editingName ?? undefined, scope.signal)
      await reload(result.playbook.name, scope)
      if (!isActive(scope)) return
      setMode('list')
      onNotice('info', `Saved playbook ${result.playbook.name}`, 3500)
    } catch (caught) {
      if (isActive(scope)) setError(caught instanceof Error ? caught.message : 'Failed to save playbook')
    } finally {
      const active = isActive(scope)
      setBusy((previous) => (active ? false : previous))
    }
  }, [busy, cwd, service, isActive, draft, editingName, onNotice, reload, setMode])

  const deleteSelected = useCallback(async () => {
    const selected = playbooks[selectedIndex]
    const scope = scopeRef.current
    if (!selected || busy || !scope || !isActive(scope)) return
    setBusy(true)
    setError(null)
    try {
      await service.remove(cwd, selected.name, scope.signal)
      await reload(undefined, scope)
      if (!isActive(scope)) return
      setMode('list')
      onNotice('info', `Deleted playbook ${selected.name}`, 3500)
    } catch (caught) {
      if (isActive(scope)) setError(caught instanceof Error ? caught.message : 'Failed to delete playbook')
    } finally {
      const active = isActive(scope)
      setBusy((previous) => (active ? false : previous))
    }
  }, [busy, cwd, service, isActive, onNotice, playbooks, reload, selectedIndex, setMode])

  const handleEditorKey = useCallback(
    (key: ManagerKey) => {
      if (key.name === 'escape') {
        setMode('list')
        setError(null)
        return true
      }
      if (key.ctrl && key.name === 's') {
        void saveDraft()
        return true
      }
      if (key.ctrl && key.name === 'p') {
        addPhase()
        return true
      }
      if (key.ctrl && key.name === 't') {
        addTask()
        return true
      }
      if ((key.meta || key.option) && key.name === 'x') {
        deletePhase()
        return true
      }
      if (key.ctrl && key.name === 'x') {
        key.shift ? deletePhase() : deleteTask()
        return true
      }
      if (key.name === 'tab') {
        const direction = key.shift ? -1 : 1
        setEditorFocus((current) => {
          const index = EDITOR_FOCUS_ORDER.indexOf(current)
          return EDITOR_FOCUS_ORDER[(index + direction + EDITOR_FOCUS_ORDER.length) % EDITOR_FOCUS_ORDER.length]!
        })
        return true
      }
      const direction = key.name === 'left' || key.name === 'up' ? -1 : key.name === 'right' || key.name === 'down' ? 1 : 0
      if (!direction && key.name !== 'space') return false
      if (editorFocus === 'phaseNav' && direction) {
        const next = (phaseIndex + direction + draft.phases.length) % draft.phases.length
        setPhaseIndex(next)
        setTaskIndex(0)
      } else if (editorFocus === 'taskNav' && direction) {
        const count = draft.phases[phaseIndex]?.tasks.length ?? 1
        setTaskIndex((taskIndex + direction + count) % count)
      } else if (editorFocus === 'maxAgents' && direction) {
        updateDraft({ maxAgents: Math.min(6, Math.max(2, (draft.maxAgents ?? 3) + direction)) })
      } else if (editorFocus === 'approval') {
        updateDraft({ requirePlanApproval: !draft.requirePlanApproval })
      } else if (editorFocus === 'autonomy') {
        const levels: NonNullable<RunPlaybook['autonomy']>[] = ['low', 'medium', 'high']
        const index = levels.indexOf(draft.autonomy ?? 'medium')
        updateDraft({ autonomy: levels[(index + (direction || 1) + levels.length) % levels.length] })
      } else if (editorFocus === 'review') {
        updateDraft({ requireReview: !draft.requireReview })
      } else if (editorFocus === 'taskRole') {
        const roles: PlaybookTask['role'][] = ['teammate', 'lead', 'any']
        const index = roles.indexOf(draft.phases[phaseIndex]?.tasks[taskIndex]?.role ?? 'teammate')
        updateTask({ role: roles[(index + (direction || 1) + roles.length) % roles.length] })
      } else if (editorFocus === 'taskSeat') {
        const seats: NonNullable<PlaybookTask['seat']>[] = ['director', 'executor', 'validator', 'watcher']
        const index = seats.indexOf(draft.phases[phaseIndex]?.tasks[taskIndex]?.seat ?? 'executor')
        updateTask({ seat: seats[(index + (direction || 1) + seats.length) % seats.length] })
      } else if (editorFocus === 'taskProvider') {
        const providers: Array<PlaybookTask['provider']> = [undefined, ...PLAYBOOK_PROVIDERS]
        const index = providers.indexOf(draft.phases[phaseIndex]?.tasks[taskIndex]?.provider)
        updateTask({ provider: providers[(Math.max(index, 0) + (direction || 1) + providers.length) % providers.length] })
      } else return false
      return true
    },
    [addPhase, addTask, deletePhase, deleteTask, draft, editorFocus, phaseIndex, saveDraft, taskIndex, updateDraft, updateTask],
  )

  const handleKey = useCallback(
    (key: ManagerKey) => {
      if (mode === 'edit') return handleEditorKey(key)
      if (mode === 'delete') {
        if (key.name === 'escape' || key.name === 'n') setMode('list')
        else if (key.name === 'return' || key.name === 'y') void deleteSelected()
        return true
      }
      if (key.name === 'escape') onClose()
      else if (key.name === 'up' || key.name === 'k')
        setSelectedIndex((current) => (playbooks.length === 0 ? 0 : (current - 1 + playbooks.length) % playbooks.length))
      else if (key.name === 'down' || key.name === 'j') setSelectedIndex((current) => (playbooks.length === 0 ? 0 : (current + 1) % playbooks.length))
      else if (key.name === 'n') resetEditor(NEW_PLAYBOOK, null)
      else if (key.name === 'return' || key.name === 'e') void beginEdit()
      else if (key.name === 'd' && playbooks[selectedIndex]) setMode('delete')
      return true
    },
    [beginEdit, deleteSelected, handleEditorKey, mode, onClose, playbooks, selectedIndex],
  )

  useEffect(() => {
    onKeyHandlerReady?.(handleKey)
    return () => onKeyHandlerReady?.(() => true)
  }, [handleKey, onKeyHandlerReady])

  const frame = popoverFrameCells(docked)
  const overlayWidth = docked ? width : Math.max(54, Math.min(width - 4, 140))
  const overlayHeight = docked ? height : Math.max(22, Math.min(height - 4, 42))
  const bodyWidth = overlayWidth - frame - 2
  const bodyHeight = Math.max(overlayHeight - 5 - frame - (error ? 1 : 0), 1)
  useEffect(() => {
    if (mode !== 'edit') return
    const timer = setTimeout(() => editorScrollRef.current?.scrollChildIntoView(`playbook-field:${editorFocus}`), 32)
    return () => clearTimeout(timer)
  }, [editorFocus, mode, bodyHeight])
  const listWidth = Math.max(28, Math.min(38, Math.floor(bodyWidth * 0.3)))
  const detailWidth = Math.max(20, bodyWidth - listWidth - 2)
  const editorLeftWidth = Math.floor((bodyWidth - 2) * 0.42)
  const editorRightWidth = Math.max(24, bodyWidth - editorLeftWidth - 3)
  const selected = playbooks[selectedIndex]
  const phase = draft.phases[phaseIndex]!
  const task = phase?.tasks[taskIndex]!
  const focusBg = (field: EditorFocus) => (editorFocus === field ? theme.surface3 : undefined)
  const focusFg = (field: EditorFocus) => (editorFocus === field ? theme.cyan : theme.dim)

  const field = (label: string, focus: EditorFocus, value: string, onInput: (value: string) => void, placeholder: string) => {
    const fieldWidth = EDITOR_FOCUS_ORDER.indexOf(focus) <= EDITOR_FOCUS_ORDER.indexOf('approval') ? editorLeftWidth - 2 : editorRightWidth - 2
    const multiline = MULTILINE_EDITOR_FIELDS.has(focus)
    const focused = editorFocus === focus
    return (
      <box id={`playbook-field:${focus}`} height={multiline ? 4 : 2} flexShrink={0} flexDirection="column" backgroundColor={focusBg(focus)}>
        <text fg={focusFg(focus)} wrapMode="none">
          {label}
        </text>
        <box height={multiline ? 3 : 1} width="100%" paddingLeft={1} backgroundColor={focused ? theme.surface3 : theme.surface} overflow="hidden">
          {focused ? (
            multiline ? (
              <textarea
                key={focus}
                ref={multilineEditorRef}
                width="100%"
                height={3}
                focused
                initialValue={value}
                placeholder={placeholder}
                wrapMode="word"
                keyBindings={MULTILINE_KEY_BINDINGS}
                onContentChange={() => onInput(multilineEditorRef.current?.plainText ?? '')}
              />
            ) : (
              <input width="100%" focused value={value} placeholder={placeholder} onInput={onInput} />
            )
          ) : (
            <text fg={value ? theme.text : theme.dim} wrapMode={multiline ? 'word' : 'none'}>
              {multiline ? value || placeholder : clip(value || placeholder, Math.max(8, fieldWidth))}
            </text>
          )}
        </box>
      </box>
    )
  }

  return (
    <box
      id="playbook-manager"
      {...popoverRootProps(
        docked,
        {
          top: Math.max(1, Math.floor((height - overlayHeight) / 2)),
          left: Math.max(1, Math.floor((width - overlayWidth) / 2)),
          width: overlayWidth,
          height: overlayHeight,
        },
        80,
      )}
      // borderStyle alone turns a border on, so a docked popover passes none.
      {...(docked ? {} : { border: true, borderStyle: 'heavy' as const, borderColor: theme.violet })}
      backgroundColor={theme.surface2}
      flexDirection="column"
      title={docked ? undefined : 'PLAYBOOK MANAGER'}
      titleColor={theme.violet}
    >
      {!docked && onDetach ? <PopoverDetachButton theme={theme} onPress={onDetach} /> : null}
      <box
        height={3}
        flexShrink={0}
        paddingX={1}
        border={['bottom']}
        borderStyle="single"
        borderColor={theme.border}
        flexDirection="column"
        justifyContent="center"
      >
        <text fg={theme.text}>REUSABLE COORDINATOR WORKFLOWS</text>
        <text fg={theme.dim} wrapMode="none">
          {clip(`${cwd}/.brumby/playbooks · ${playbooks.length} valid${invalidCount ? ` · ${invalidCount} invalid` : ''}`, bodyWidth)}
        </text>
      </box>

      {mode === 'edit' ? (
        <box width={bodyWidth} height={bodyHeight} flexShrink={0} paddingX={1} flexDirection="column" overflow="hidden">
          <box height={2} flexDirection="row" alignItems="center">
            <text fg={theme.cyan} wrapMode="none">
              {editingName ? clip(`EDIT ${editingName}`, Math.max(16, Math.floor(bodyWidth * 0.55))) : 'NEW PLAYBOOK'}
            </text>
            <box flexGrow={1} />
            <text fg={theme.dim} wrapMode="none">
              Tab moves fields
            </text>
          </box>
          <scrollbox ref={editorScrollRef} height={Math.max(bodyHeight - 2, 1)} scrollY>
            <box width={bodyWidth - 2} flexDirection="row" gap={2}>
              <box width={editorLeftWidth} flexDirection="column">
                <text fg={theme.violet}>PLAYBOOK SETTINGS</text>
                {field('Name', 'name', draft.name, (value) => updateDraft({ name: value }), 'lowercase-slug')}
                {field(
                  'Description',
                  'description',
                  draft.description ?? '',
                  (value) => updateDraft({ description: value || undefined }),
                  'When should this run?',
                )}
                {field('Argument guidance', 'argsHint', draft.argsHint ?? '', (value) => updateDraft({ argsHint: value || undefined }), 'Optional input hint')}
                <box id="playbook-field:maxAgents" height={2} flexShrink={0} flexDirection="column" backgroundColor={focusBg('maxAgents')}>
                  <text fg={focusFg('maxAgents')}>Agent limit</text>
                  <text fg={theme.text}>{`‹ ${draft.maxAgents ?? 3} total ›  ${editorFocus === 'maxAgents' ? '←/→ adjust' : ''}`}</text>
                </box>
                {field(
                  'Completion gate',
                  'gateCommand',
                  draft.gateCommand ?? '',
                  (value) => updateDraft({ gateCommand: value || undefined }),
                  'Optional command',
                )}
                <box id="playbook-field:approval" height={2} flexShrink={0} flexDirection="column" backgroundColor={focusBg('approval')}>
                  <text fg={focusFg('approval')}>Plan approval</text>
                  <text fg={draft.requirePlanApproval ? theme.amber : theme.green}>
                    {draft.requirePlanApproval ? '[x] Required' : '[ ] Automatic'}
                    {editorFocus === 'approval' ? '  Space toggles' : ''}
                  </text>
                </box>
                <box id="playbook-field:autonomy" height={2} flexShrink={0} flexDirection="column" backgroundColor={focusBg('autonomy')}>
                  <text fg={focusFg('autonomy')}>Autonomy</text>
                  <text fg={theme.cyan}>{`‹ ${(draft.autonomy ?? 'medium').toUpperCase()} ›${editorFocus === 'autonomy' ? '  ←/→ choose' : ''}`}</text>
                </box>
                <box id="playbook-field:review" height={2} flexShrink={0} flexDirection="column" backgroundColor={focusBg('review')}>
                  <text fg={focusFg('review')}>Judgment review</text>
                  <text fg={draft.requireReview ? theme.amber : theme.green}>
                    {draft.requireReview ? '[x] Required' : '[ ] Automatic'}
                    {editorFocus === 'review' ? '  Space toggles' : ''}
                  </text>
                </box>
              </box>
              <box width={editorRightWidth} flexDirection="column" border={['left']} borderStyle="single" borderColor={theme.border} paddingLeft={1}>
                <box id="playbook-field:phaseNav" height={2} flexShrink={0} flexDirection="column" backgroundColor={focusBg('phaseNav')}>
                  <text fg={theme.violet}>WORKFLOW STRUCTURE</text>
                  <box height={1} flexDirection="row">
                    <text
                      fg={focusFg('phaseNav')}
                      wrapMode="none"
                    >{`Phase ${phaseIndex + 1}/${draft.phases.length}  ‹ ${clip(phase?.title ?? '', Math.max(10, editorRightWidth - 34))} ›`}</text>
                    <box flexGrow={1} />
                    <text fg={editorFocus === 'phaseNav' ? theme.cyan : theme.dim} wrapMode="none">
                      {editorFocus === 'phaseNav' ? '←/→ select' : ''}
                    </text>
                  </box>
                </box>
                {field('Phase title', 'phaseTitle', phase?.title ?? '', (value) => updatePhase({ title: value }), 'Phase title')}
                <box id="playbook-field:taskNav" height={2} flexShrink={0} flexDirection="column" backgroundColor={focusBg('taskNav')}>
                  <text fg={focusFg('taskNav')}>Task</text>
                  <box height={1} flexDirection="row">
                    <text
                      fg={theme.text}
                      wrapMode="none"
                    >{`${taskIndex + 1}/${phase?.tasks.length ?? 0}  ‹ ${clip(task?.title ?? '', Math.max(10, editorRightWidth - 34))} ›`}</text>
                    <box flexGrow={1} />
                    <text fg={editorFocus === 'taskNav' ? theme.cyan : theme.dim} wrapMode="none">
                      {editorFocus === 'taskNav' ? '←/→ select' : ''}
                    </text>
                  </box>
                </box>
                {field('Task key', 'taskKey', task?.key ?? '', (value) => updateTask({ key: value || undefined }), 'stable-key')}
                {field('Task title', 'taskTitle', task?.title ?? '', (value) => updateTask({ title: value }), 'Task outcome')}
                {field('Task instructions', 'taskDetail', task?.detail ?? '', (value) => updateTask({ detail: value }), 'Full instructions')}
                <box id="playbook-field:taskRole" height={2} flexShrink={0} flexDirection="column" backgroundColor={focusBg('taskRole')}>
                  <text fg={focusFg('taskRole')}>Assigned role</text>
                  <text fg={theme.text}>{`‹ ${task?.role ?? 'teammate'} ›${editorFocus === 'taskRole' ? '  ←/→ change' : ''}`}</text>
                </box>
                <box id="playbook-field:taskSeat" height={2} flexShrink={0} flexDirection="column" backgroundColor={focusBg('taskSeat')}>
                  <text fg={focusFg('taskSeat')}>Seat</text>
                  <text fg={theme.text}>{`‹ ${(task?.seat ?? (task?.role === 'lead' ? 'director' : 'executor')).toUpperCase()} ›`}</text>
                </box>
                <box id="playbook-field:taskProvider" height={2} flexShrink={0} flexDirection="column" backgroundColor={focusBg('taskProvider')}>
                  <text fg={focusFg('taskProvider')}>Requested provider</text>
                  <text fg={theme.text}>{`‹ ${task?.provider?.toUpperCase() ?? 'ANY'} ›`}</text>
                </box>
                {field('Requested model', 'taskModel', task?.model ?? '', (value) => updateTask({ model: value || undefined }), 'Provider-native model id')}
                {field('Paths', 'taskPaths', csv(task?.paths), (value) => updateTask({ paths: parseCsv(value) }), 'comma-separated paths')}
                {field('Dependencies', 'taskDeps', csv(task?.dependsOn), (value) => updateTask({ dependsOn: parseCsv(value) }), 'comma-separated task keys')}
                {field(
                  'Verification commands',
                  'taskVerify',
                  task?.verifyCommands?.join('\n') ?? '',
                  (value) =>
                    updateTask({
                      verifyCommands: value
                        .split('\n')
                        .map((entry) => entry.trim())
                        .filter(Boolean),
                    }),
                  'one command per line',
                )}
              </box>
            </box>
          </scrollbox>
        </box>
      ) : (
        <box height={bodyHeight} flexShrink={0} paddingX={1} flexDirection="row" overflow="hidden">
          <box width={listWidth} flexDirection="column" border={['right']} borderStyle="single" borderColor={theme.border} paddingRight={1}>
            <box height={2} flexDirection="column">
              <text fg={theme.cyan}>SAVED PLAYBOOKS</text>
              <text fg={theme.dim}>
                {playbooks.length === 0 ? 'Press N to create the first one' : `${playbooks.length} reusable workflow${playbooks.length === 1 ? '' : 's'}`}
              </text>
            </box>
            {playbooks.map((entry, index) => (
              <box
                key={entry.name}
                height={2}
                flexDirection="column"
                backgroundColor={index === selectedIndex ? theme.violet : undefined}
                paddingLeft={1}
                {...rowMouse({ index, selected: index === selectedIndex, select: setSelectedIndex, dispatch: keyDispatch })}
              >
                <text fg={index === selectedIndex ? theme.surface : theme.text} wrapMode="none">
                  {clip(`${index === selectedIndex ? '› ' : '  '}${entry.name}`, listWidth - 2)}
                </text>
                <text fg={index === selectedIndex ? theme.surface : theme.dim} wrapMode="none">{`${entry.phaseCount} phases · ${entry.taskCount} tasks`}</text>
              </box>
            ))}
          </box>
          <box width={detailWidth} paddingLeft={2} flexDirection="column">
            {selected ? (
              <box height={18} flexDirection="column">
                <text fg={theme.violet}>{clip(selected.name.toUpperCase(), detailWidth)}</text>
                <box height={3} marginTop={1}>
                  <text fg={theme.text} wrapMode="word">
                    {selected.description ?? 'No description'}
                  </text>
                </box>
                <text fg={theme.cyan}>{`${selected.phaseCount} phases  ·  ${selected.taskCount} tasks`}</text>
                <text fg={selected.expectsArgs ? theme.amber : theme.green}>{selected.expectsArgs ? 'Arguments required' : 'Arguments optional'}</text>
                <text fg={theme.dim} wrapMode="word">
                  {selected.argsHint && selected.argsHint.toLowerCase() !== 'none'
                    ? `Input: ${selected.argsHint}`
                    : 'Optional arguments are attached to every task.'}
                </text>
                <box marginTop={1} flexDirection="column">
                  <text fg={theme.dim}>{`Agent limit     ${selected.maxAgents ?? 'launcher default'}`}</text>
                  <text fg={theme.dim}>{`Plan approval   ${selected.requirePlanApproval ? 'required' : 'automatic'}`}</text>
                  <text fg={theme.dim}>{`Autonomy        ${(selected.autonomy ?? 'medium').toUpperCase()}`}</text>
                  <text fg={theme.dim}>{`Judgment review ${selected.requireReview ? 'required' : 'automatic'}`}</text>
                  <text fg={theme.dim} wrapMode="word">{`Gate            ${selected.gateCommand ?? 'not configured'}`}</text>
                </box>
                {mode === 'delete' ? (
                  <box marginTop={1} flexDirection="column">
                    <text fg={theme.red}>{`DELETE ${selected.name}?`}</text>
                    <KeyHints hint="Enter/Y confirms · Esc/N cancels" theme={theme} />
                  </box>
                ) : null}
              </box>
            ) : (
              <text fg={theme.dim}>Create a playbook to seed a task board without a planning turn.</text>
            )}
          </box>
        </box>
      )}

      {error ? (
        <box height={1} paddingX={1}>
          <text fg={theme.red} wrapMode="none">
            {clip(error, bodyWidth)}
          </text>
        </box>
      ) : null}
      <box
        id="playbook-manager-footer"
        height={2}
        flexShrink={0}
        backgroundColor={theme.surface2}
        paddingX={1}
        border={['top']}
        borderStyle="single"
        borderColor={theme.border}
        flexDirection="row"
        alignItems="center"
      >
        <KeyHints
          theme={theme}
          fg={busy ? theme.amber : theme.dim}
          width={Math.max(10, bodyWidth - 2)}
          hint={
            busy
              ? 'Working…'
              : mode === 'edit'
                ? `${MULTILINE_EDITOR_FIELDS.has(editorFocus) ? 'Enter newline · ' : ''}Ctrl+S save · Ctrl+P phase · Ctrl+T task · Ctrl+X delete task · Alt+X delete phase · Esc cancel`
                : '↑/↓ select · Enter/E edit · N new · D delete · Esc close'
          }
        />
      </box>
    </box>
  )
}
