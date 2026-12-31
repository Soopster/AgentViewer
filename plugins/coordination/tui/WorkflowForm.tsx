/** @jsxImportSource @opentui/react */
import { SpanText } from '../../../tui/opentui/shell/sdk'
import type { AgentProvider } from '../../../lib/types'
import type { TuiThemePalette } from '../../../tui/opentui/shell/sdk'
import React from 'react'
import { type ScrollBoxRenderable, type TextareaRenderable } from '@opentui/core'
import { fieldMouse, getProviderAccent, KeyHints, pickByArrows, useKeyDispatch } from '../../../tui/opentui/shell/sdk'
import { type PlaybookSummary, type ProtocolAutonomy } from '../../../lib/agentProtocol'
import { type ProviderSelection, type Session } from '../../../lib/types'
import { fitText, PopoverDetachButton, popoverRootProps, useTuiIcons } from '../../../tui/opentui/shell/sdk'
import { basename } from 'node:path'
import { composerKeyBindings } from '../../../tui/opentui/shell/sdk'
import { renderInlineTextSegments } from '../../../tui/opentui/shell/sdk'
import { type CoordModalFocus, parseCoordContractLines, coordRunProviders } from './runSetup'

export function WorkflowForm({
  docked = false,
  onDetach,
  focused,
  cwd,
  zIndex,
  accountId,
  launchNotice,
  coordModalOpen,
  width,
  height,
  coordError,
  provider,
  selectedSession,
  coordProviderOverride,
  coordTeammateProviderOverride,
  coordPlaybookName,
  coordPlaybooks,
  coordPlaybookArgsDraft,
  coordDraft,
  coordModalFocus,
  theme,
  coordTextareaRef,
  handleCoordContentChange,
  submitCoordinatedRun,
  composerBaseTextareaStyle,
  coordAcceptanceDraft,
  setCoordAcceptanceDraft,
  coordNonGoalsDraft,
  setCoordNonGoalsDraft,
  coordManualQaDraft,
  setCoordManualQaDraft,
  coordEscalationDraft,
  setCoordEscalationDraft,
  setCoordPlaybookArgsDraft,
  setCoordModalFocus,
  coordProviderPoolIndex,
  coordMaxAgents,
  coordMaxTokens,
  setCoordMaxTokens,
  coordMaxDurationMinutes,
  setCoordMaxDurationMinutes,
  coordUseWorktrees,
  coordGateDraft,
  setCoordGateDraft,
  coordRequirePlanApproval,
  coordAutonomy,
  coordRequireReview,
  coordBusy,
}: {
  docked?: boolean
  onDetach?: () => void
  focused: boolean
  zIndex: number
  accountId?: string
  cwd: string
  coordModalOpen: boolean
  width: number
  height: number
  coordError: string | null
  launchNotice?: string
  provider: ProviderSelection
  selectedSession: Session | null
  coordProviderOverride: AgentProvider | null
  coordTeammateProviderOverride: AgentProvider[] | null
  coordPlaybookName: string | null
  coordPlaybooks: PlaybookSummary[]
  coordPlaybookArgsDraft: string
  coordDraft: string
  coordModalFocus:
    | 'provider'
    | 'prompt'
    | 'acceptance'
    | 'nonGoals'
    | 'manualQa'
    | 'escalation'
    | 'playbook'
    | 'playbookArgs'
    | 'pool'
    | 'agents'
    | 'tokenBudget'
    | 'durationBudget'
    | 'worktrees'
    | 'gate'
    | 'autonomy'
    | 'plans'
    | 'review'
    | 'launch'
  theme: TuiThemePalette
  coordTextareaRef: React.RefObject<TextareaRenderable | null>
  handleCoordContentChange: () => void
  submitCoordinatedRun: () => Promise<void>
  composerBaseTextareaStyle: { backgroundColor: string; textColor: string; focusedBackgroundColor: string; focusedTextColor: string; placeholderColor: string }
  coordAcceptanceDraft: string
  setCoordAcceptanceDraft: React.Dispatch<React.SetStateAction<string>>
  coordNonGoalsDraft: string
  setCoordNonGoalsDraft: React.Dispatch<React.SetStateAction<string>>
  coordManualQaDraft: string
  setCoordManualQaDraft: React.Dispatch<React.SetStateAction<string>>
  coordEscalationDraft: string
  setCoordEscalationDraft: React.Dispatch<React.SetStateAction<string>>
  setCoordPlaybookArgsDraft: React.Dispatch<React.SetStateAction<string>>
  setCoordModalFocus: React.Dispatch<
    React.SetStateAction<
      | 'provider'
      | 'prompt'
      | 'acceptance'
      | 'nonGoals'
      | 'manualQa'
      | 'escalation'
      | 'playbook'
      | 'playbookArgs'
      | 'pool'
      | 'agents'
      | 'tokenBudget'
      | 'durationBudget'
      | 'worktrees'
      | 'gate'
      | 'autonomy'
      | 'plans'
      | 'review'
      | 'launch'
    >
  >
  coordProviderPoolIndex: number
  coordMaxAgents: number
  coordMaxTokens: string
  setCoordMaxTokens: React.Dispatch<React.SetStateAction<string>>
  coordMaxDurationMinutes: string
  setCoordMaxDurationMinutes: React.Dispatch<React.SetStateAction<string>>
  coordUseWorktrees: boolean
  coordGateDraft: string
  setCoordGateDraft: React.Dispatch<React.SetStateAction<string>>
  coordRequirePlanApproval: boolean
  coordAutonomy: ProtocolAutonomy
  coordRequireReview: boolean
  coordBusy: boolean
}) {
  const icons = useTuiIcons()
  const dispatch = useKeyDispatch()
  const scroll = React.useRef<ScrollBoxRenderable>(null)
  const fieldId = React.useId()
  React.useEffect(() => {
    if (coordModalFocus === 'prompt') scroll.current?.scrollTo(0)
    else if (coordModalFocus === 'launch') scroll.current?.scrollTo(scroll.current.scrollHeight)
    else scroll.current?.scrollChildIntoView(fieldId + coordModalFocus)
  }, [coordModalFocus, fieldId, width, height, docked, coordError])
  // A click focuses the field it lands on, then presses the key that field takes.
  const field = (focus: CoordModalFocus, keys: string[] = []) => fieldMouse(() => setCoordModalFocus(focus), keys, dispatch)
  return coordModalOpen
    ? (() => {
        const overlayWidth = docked ? width : Math.max(20, Math.min(Math.max(width - 2, 20), Math.max(92, Math.min(148, Math.floor(width * 0.96)))))
        const overlayHeight = docked ? height : Math.max(1, Math.min(height - 2, 34))
        const contentWidth = Math.max(overlayWidth - (docked ? 3 : 5), 16)
        const compact = overlayHeight < 29
        const splitLayout = contentWidth >= 100
        const runtimePaneWidth = splitLayout ? Math.floor(contentWidth * 0.6) : contentWidth
        const sidePaneWidth = splitLayout ? contentWidth - runtimePaneWidth : contentWidth
        const briefHeight = 10
        const briefWidth = splitLayout ? runtimePaneWidth - 3 : contentWidth
        const briefTextareaHeight = briefHeight - 7
        const suggestedProvider = provider === 'all' ? (selectedSession?.provider ?? 'claude') : provider
        const targetProvider = coordProviderOverride ?? suggestedProvider
        const teammateProviders = coordTeammateProviderOverride ?? [targetProvider]
        const baseCwdLabel = cwd
        const workspaceLabel = basename(baseCwdLabel) || baseCwdLabel
        const selectedPlaybook = coordPlaybookName ? (coordPlaybooks.find((entry) => entry.name === coordPlaybookName) ?? null) : null
        const playbookArgsReady = !selectedPlaybook?.expectsArgs || coordPlaybookArgsDraft.trim().length > 0
        const budgetsValid = (!coordMaxTokens || Number(coordMaxTokens) > 0) && (!coordMaxDurationMinutes || Number(coordMaxDurationMinutes) > 0)
        const launchReady = Boolean(coordDraft.trim() || selectedPlaybook) && playbookArgsReady && budgetsValid
        const playbookArgsHint = selectedPlaybook?.argsHint?.trim()
        const playbookArgsPlaceholder = selectedPlaybook
          ? playbookArgsHint && playbookArgsHint.toLowerCase() !== 'none'
            ? playbookArgsHint
            : selectedPlaybook.expectsArgs
              ? 'Enter required JSON or text'
              : 'Add optional JSON or text'
          : 'Select a playbook first'
        const promptLineCount = coordDraft.length === 0 ? 1 : coordDraft.split('\n').length
        const briefPreview = coordDraft.trim().split('\n')[0] || (selectedPlaybook ? `Playbook: ${selectedPlaybook.name}` : 'Add a workflow brief to continue')
        const readiness = coordBusy
          ? 'Starting lead…'
          : !budgetsValid
            ? 'Use positive budgets or leave blank'
            : !launchReady
              ? !playbookArgsReady
                ? 'Add required playbook arguments'
                : 'Add a brief or choose a playbook'
              : 'Ready to launch'
        const step =
          coordModalFocus === 'launch'
            ? 'launch'
            : ['prompt', 'acceptance', 'nonGoals', 'manualQa', 'escalation'].includes(coordModalFocus)
              ? 'prompt'
              : 'playbook'
        const boundaries = (
          [
            ['acceptance', 'Acceptance', coordAcceptanceDraft],
            ['nonGoals', 'Non-goals', coordNonGoalsDraft],
            ['manualQa', 'Manual QA', coordManualQaDraft],
            ['escalation', 'Escalation', coordEscalationDraft],
            ['gate', 'Gate', coordGateDraft],
          ] as const
        ).filter(([, , value]) => value.trim())
        const focusBackground = (focus: CoordModalFocus) => (coordModalFocus === focus ? theme.surface3 : theme.surface2)
        return (
          <box
            {...popoverRootProps(
              docked,
              {
                width: overlayWidth,
                height: overlayHeight,
                top: Math.max(1, Math.floor((height - overlayHeight) / 2)),
                left: Math.max(1, Math.floor((width - overlayWidth) / 2)),
              },
              zIndex,
            )}
            width={overlayWidth}
            height={overlayHeight}
            border={!docked}
            {...(docked ? {} : { borderStyle: 'heavy' as const })}
            borderColor={theme.cyan}
            backgroundColor={theme.surface2}
            flexDirection="column"
            title={docked ? undefined : 'NEW WORKFLOW'}
            titleColor={theme.cyan}
            titleAlignment="left"
          >
            {!docked && onDetach ? <PopoverDetachButton theme={theme} onPress={onDetach} /> : null}
            <box height={1} flexShrink={0} paddingX={1} flexDirection="row" justifyContent="space-between">
              <text fg={theme.text} wrapMode="none">
                LAUNCH A WORKFLOW
              </text>
              {contentWidth >= 79 ? (
                <box flexDirection="row">
                  {(
                    [
                      ['prompt', 'Alt+1 Brief'],
                      ['playbook', 'Alt+2 Setup'],
                      ['launch', 'Alt+3 Review'],
                    ] as const
                  ).map(([target, label]) => (
                    <text
                      key={target}
                      fg={step === target ? theme.surface : theme.cyan}
                      bg={step === target ? theme.cyan : theme.surface2}
                      {...field(target)}
                    >{` ${label} `}</text>
                  ))}
                </box>
              ) : null}
              <text fg={theme.muted} wrapMode="none">
                {fitText(workspaceLabel, Math.max(1, contentWidth - 62)).trimEnd()}
              </text>
            </box>
            <scrollbox
              ref={scroll}
              flexGrow={1}
              minHeight={1}
              scrollbarOptions={{ trackOptions: { foregroundColor: theme.muted, backgroundColor: theme.surface3 } }}
            >
              <box flexShrink={0} flexDirection={splitLayout ? 'row' : 'column'}>
                <box
                  width={splitLayout ? runtimePaneWidth : undefined}
                  flexShrink={0}
                  backgroundColor={theme.surface}
                  border={splitLayout ? ['right'] : false}
                  borderColor={theme.border}
                >
                  <box
                    flexShrink={0}
                    height={briefHeight}
                    paddingX={1}
                    flexDirection="column"
                    overflow="hidden"
                    backgroundColor={theme.surface}
                    border={['bottom']}
                    borderStyle="single"
                    borderColor={theme.border}
                  >
                    <box height={1} flexDirection="row">
                      <text fg={theme.cyan} wrapMode="none" {...field('prompt')}>
                        {'01  WORKFLOW BRIEF'}
                      </text>
                      {briefWidth > 74 ? (
                        <text fg={theme.muted} wrapMode="none">
                          {'   Enter launches · Tab to configure'}
                        </text>
                      ) : null}
                      <box flexGrow={1} />
                      <text
                        fg={theme.dim}
                        wrapMode="none"
                      >{`${promptLineCount} ${promptLineCount === 1 ? 'line' : 'lines'} · ${coordDraft.length} chars`}</text>
                    </box>
                    <box {...field('prompt')}>
                      <textarea
                        ref={coordTextareaRef}
                        focused={focused && coordModalFocus === 'prompt'}
                        width={briefWidth}
                        height={briefTextareaHeight}
                        placeholder="Describe the outcome, constraints, paths in scope, and acceptance checks."
                        initialValue={coordDraft}
                        keyBindings={composerKeyBindings}
                        onContentChange={handleCoordContentChange}
                        onSubmit={() => {
                          void submitCoordinatedRun()
                        }}
                        style={{ ...composerBaseTextareaStyle, focusedBackgroundColor: theme.surface3 }}
                      />
                    </box>
                    <text fg={theme.violet} wrapMode="none">
                      {'OPTIONAL CHECKS  ·  separate items with semicolons'}
                    </text>
                    <box id={fieldId + 'acceptance'} height={1} flexDirection="row" backgroundColor={focusBackground('acceptance')} {...field('acceptance')}>
                      <box width={20} flexShrink={0}>
                        <text fg={coordModalFocus === 'acceptance' ? theme.cyan : theme.muted} wrapMode="none">
                          Acceptance checks
                        </text>
                      </box>
                      <box flexGrow={1} backgroundColor={coordModalFocus === 'acceptance' ? theme.surface3 : theme.surface2}>
                        <input
                          width="100%"
                          placeholderColor={theme.dim}
                          focused={focused && coordModalFocus === 'acceptance'}
                          value={coordAcceptanceDraft}
                          placeholder="checks the team must satisfy"
                          maxLength={300}
                          onInput={(value: string) => setCoordAcceptanceDraft(value)}
                        />
                      </box>
                    </box>
                    <box id={fieldId + 'nonGoals'} height={1} flexDirection="row" backgroundColor={focusBackground('nonGoals')} {...field('nonGoals')}>
                      <box width={20} flexShrink={0}>
                        <text fg={coordModalFocus === 'nonGoals' ? theme.cyan : theme.muted} wrapMode="none">
                          Non-goals
                        </text>
                      </box>
                      <box flexGrow={1} backgroundColor={coordModalFocus === 'nonGoals' ? theme.surface3 : theme.surface2}>
                        <input
                          width="100%"
                          placeholderColor={theme.dim}
                          focused={focused && coordModalFocus === 'nonGoals'}
                          value={coordNonGoalsDraft}
                          placeholder="areas to leave unchanged"
                          maxLength={240}
                          onInput={(value: string) => setCoordNonGoalsDraft(value)}
                        />
                      </box>
                    </box>
                    <box id={fieldId + 'manualQa'} height={1} flexDirection="row" backgroundColor={focusBackground('manualQa')} {...field('manualQa')}>
                      <box width={20} flexShrink={0}>
                        <text fg={coordModalFocus === 'manualQa' ? theme.cyan : theme.muted} wrapMode="none">
                          Manual QA
                        </text>
                      </box>
                      <box flexGrow={1} backgroundColor={coordModalFocus === 'manualQa' ? theme.surface3 : theme.surface2}>
                        <input
                          width="100%"
                          placeholderColor={theme.dim}
                          focused={focused && coordModalFocus === 'manualQa'}
                          value={coordManualQaDraft}
                          placeholder="manual checks before completion"
                          maxLength={240}
                          onInput={(value: string) => setCoordManualQaDraft(value)}
                        />
                      </box>
                    </box>
                    <box id={fieldId + 'escalation'} height={1} flexDirection="row" backgroundColor={focusBackground('escalation')} {...field('escalation')}>
                      <box width={20} flexShrink={0}>
                        <text fg={coordModalFocus === 'escalation' ? theme.cyan : theme.muted} wrapMode="none">
                          Escalation
                        </text>
                      </box>
                      <box flexGrow={1} backgroundColor={coordModalFocus === 'escalation' ? theme.surface3 : theme.surface2}>
                        <input
                          width="100%"
                          placeholderColor={theme.dim}
                          focused={focused && coordModalFocus === 'escalation'}
                          value={coordEscalationDraft}
                          placeholder="security, data loss, API risk"
                          maxLength={240}
                          onInput={(value: string) => setCoordEscalationDraft(value)}
                        />
                      </box>
                    </box>
                  </box>

                  <box
                    flexShrink={0}
                    paddingX={1}
                    backgroundColor={theme.surface}
                    flexDirection="column"
                    overflow="hidden"
                    border={['bottom']}
                    borderStyle="single"
                    borderColor={theme.border}
                  >
                    <text fg={theme.cyan} wrapMode="none">
                      {'02  TEAM & EXECUTION'}
                    </text>
                    <box flexShrink={0} flexDirection="column">
                      <box id={fieldId + 'playbook'} height={1} flexDirection="row" backgroundColor={focusBackground('playbook')} {...field('playbook')}>
                        <text fg={coordModalFocus === 'playbook' ? theme.cyan : theme.muted} wrapMode="none">
                          {'Playbook      '}
                        </text>
                        <text fg={selectedPlaybook ? theme.violet : theme.dim} wrapMode="none" {...field('playbook', ['left'])}>
                          {'‹ '}
                        </text>
                        <text fg={selectedPlaybook ? theme.violet : theme.dim} wrapMode="none">
                          {selectedPlaybook?.name ?? 'Lead plans tasks'}
                        </text>
                        <text fg={selectedPlaybook ? theme.violet : theme.dim} wrapMode="none" {...field('playbook', ['right'])}>
                          {' ›'}
                        </text>
                        <box flexGrow={1} />
                        <text fg={coordModalFocus === 'playbook' ? theme.cyan : theme.dim} wrapMode="none">
                          {coordModalFocus === 'playbook'
                            ? '←/→ select · Enter/M manage'
                            : selectedPlaybook
                              ? `${selectedPlaybook.phaseCount} phases · ${selectedPlaybook.taskCount} tasks`
                              : `${coordPlaybooks.length} available`}
                        </text>
                      </box>
                      <box
                        id={fieldId + 'playbookArgs'}
                        height={2}
                        flexDirection="column"
                        backgroundColor={focusBackground('playbookArgs')}
                        {...field('playbookArgs')}
                      >
                        <box height={1} flexDirection="row">
                          <text fg={coordModalFocus === 'playbookArgs' ? theme.cyan : theme.muted} wrapMode="none">
                            Arguments
                          </text>
                          <text fg={selectedPlaybook?.expectsArgs ? theme.amber : selectedPlaybook ? theme.cyan : theme.dim} wrapMode="none">
                            {selectedPlaybook ? `  ${selectedPlaybook.expectsArgs ? 'required' : 'optional'}` : ''}
                          </text>
                          <box flexGrow={1} />
                          <text fg={coordModalFocus === 'playbookArgs' ? theme.cyan : theme.dim} wrapMode="none">
                            {coordModalFocus === 'playbookArgs' && selectedPlaybook ? 'type JSON or plain text · Enter next' : ''}
                          </text>
                        </box>
                        <box height={1} flexDirection="row">
                          <text fg={coordModalFocus === 'playbookArgs' ? theme.cyan : theme.dim} wrapMode="none">
                            {coordModalFocus === 'playbookArgs' ? '› ' : '  '}
                          </text>
                          <box flexGrow={1} backgroundColor={coordModalFocus === 'playbookArgs' ? theme.surface3 : theme.surface2}>
                            {coordModalFocus === 'playbookArgs' ? (
                              <input
                                width="100%"
                                focused
                                value={coordPlaybookArgsDraft}
                                placeholder={playbookArgsPlaceholder}
                                maxLength={500}
                                onInput={(value: string) => setCoordPlaybookArgsDraft(value)}
                                onSubmit={() => setCoordModalFocus('provider')}
                              />
                            ) : (
                              <text fg={coordPlaybookArgsDraft ? theme.cyan : theme.muted} wrapMode="none">
                                {fitText(coordPlaybookArgsDraft || playbookArgsPlaceholder, Math.max(12, runtimePaneWidth - 4))}
                              </text>
                            )}
                          </box>
                        </box>
                      </box>
                      <text fg={theme.violet} wrapMode="none">
                        TEAM
                      </text>
                      <box id={fieldId + 'provider'} height={1} flexDirection="row" backgroundColor={focusBackground('provider')} {...field('provider')}>
                        <text fg={coordModalFocus === 'provider' ? theme.cyan : theme.muted} wrapMode="none">
                          {'Lead provider  '}
                        </text>
                        <text fg={getProviderAccent(targetProvider)} wrapMode="none" {...field('provider', ['left'])}>
                          {'‹ '}
                        </text>
                        <text
                          fg={getProviderAccent(targetProvider)}
                          wrapMode="none"
                        >{`${targetProvider.toUpperCase()}${targetProvider === provider && accountId ? ` @${accountId}` : ''}`}</text>
                        <text fg={getProviderAccent(targetProvider)} wrapMode="none" {...field('provider', ['right'])}>
                          {' ›'}
                        </text>
                        <box flexGrow={1} />
                        <text fg={coordModalFocus === 'provider' ? theme.cyan : theme.dim} wrapMode="none">
                          {coordModalFocus === 'provider' ? '←/→ choose' : 'coordinates the team'}
                        </text>
                      </box>
                      <box
                        id={fieldId + 'pool'}
                        height={2}
                        flexDirection="column"
                        backgroundColor={focusBackground('pool')}
                        overflow="hidden"
                        {...field('pool')}
                      >
                        <box height={1} flexDirection="row">
                          <text fg={coordModalFocus === 'pool' ? theme.cyan : theme.muted} wrapMode="none">
                            Teammate provider pool
                          </text>
                          <box flexGrow={1} />
                          <text fg={coordModalFocus === 'pool' ? theme.cyan : theme.dim} wrapMode="none">
                            {coordModalFocus === 'pool' ? '←/→ · Space' : 'round-robin'}
                          </text>
                        </box>
                        <box height={1} flexDirection="row" overflow="hidden">
                          {coordRunProviders().map((providerName, index) => {
                            const selected = teammateProviders.includes(providerName)
                            const cursor = coordModalFocus === 'pool' && coordProviderPoolIndex === index
                            return (
                              <text
                                key={providerName}
                                fg={cursor ? theme.surface : selected ? getProviderAccent(providerName) : theme.dim}
                                bg={cursor ? theme.cyan : undefined}
                                wrapMode="none"
                                // Focus the pool, walk its cursor to this provider, then toggle it.
                                {...fieldMouse(() => setCoordModalFocus('pool'), [], dispatch)}
                                onMouseUp={() => setTimeout(() => pickByArrows(coordProviderPoolIndex, index, 'space', dispatch, 16, 'horizontal'), 16)}
                              >
                                {runtimePaneWidth < 77
                                  ? `${cursor ? '›' : ''}${selected ? '●' : '○'}${providerName.toUpperCase()}${cursor ? '‹' : ' '}`
                                  : `${cursor ? '›' : ' '}${selected ? '[x]' : '[ ]'}${providerName.toUpperCase()}${cursor ? '‹' : ' '} `}
                              </text>
                            )
                          })}
                        </box>
                      </box>
                      <box id={fieldId + 'agents'} height={1} flexDirection="row" backgroundColor={focusBackground('agents')} {...field('agents')}>
                        <text fg={coordModalFocus === 'agents' ? theme.cyan : theme.muted} wrapMode="none">
                          {'Agent limit   '}
                        </text>
                        <text fg={theme.cyan} wrapMode="none" {...field('agents', ['left'])}>
                          {'−  '}
                        </text>
                        <text fg={theme.cyan} wrapMode="none">{`${coordMaxAgents} total`}</text>
                        <text fg={theme.cyan} wrapMode="none" {...field('agents', ['right'])}>
                          {'  +'}
                        </text>
                        <box flexGrow={1} />
                        <text fg={coordModalFocus === 'agents' ? theme.cyan : theme.dim} wrapMode="none">
                          {coordModalFocus === 'agents' ? '←/→ adjust' : 'includes the lead'}
                        </text>
                      </box>
                      <box
                        height={1}
                        flexDirection="row"
                        backgroundColor={focusBackground(coordModalFocus === 'durationBudget' ? 'durationBudget' : 'tokenBudget')}
                      >
                        <text
                          id={fieldId + 'tokenBudget'}
                          fg={coordModalFocus === 'tokenBudget' ? theme.cyan : theme.muted}
                          wrapMode="none"
                          {...field('tokenBudget')}
                        >
                          Tokens{' '}
                        </text>
                        {coordModalFocus === 'tokenBudget' ? (
                          <input
                            width={Math.max(10, Math.floor(runtimePaneWidth * 0.2))}
                            focused
                            value={coordMaxTokens}
                            placeholder="optional"
                            maxLength={12}
                            onInput={(value: string) => setCoordMaxTokens(value.replace(/[^0-9]/g, ''))}
                          />
                        ) : (
                          <text fg={coordMaxTokens ? theme.cyan : theme.muted} wrapMode="none" {...field('tokenBudget')}>
                            {coordMaxTokens || '—'}
                          </text>
                        )}
                        <text id={fieldId + 'durationBudget'} fg={theme.dim} wrapMode="none" {...field('durationBudget')}>
                          {'  ·  Minutes '}
                        </text>
                        {coordModalFocus === 'durationBudget' ? (
                          <input
                            width={Math.max(8, Math.floor(runtimePaneWidth * 0.16))}
                            focused
                            value={coordMaxDurationMinutes}
                            placeholder="optional"
                            maxLength={8}
                            onInput={(value: string) => setCoordMaxDurationMinutes(value.replace(/[^0-9]/g, ''))}
                          />
                        ) : (
                          <text fg={coordMaxDurationMinutes ? theme.cyan : theme.muted} wrapMode="none" {...field('durationBudget')}>
                            {coordMaxDurationMinutes || '—'}
                          </text>
                        )}
                        <box flexGrow={1} />
                        <text fg={coordModalFocus === 'tokenBudget' || coordModalFocus === 'durationBudget' ? theme.cyan : theme.dim} wrapMode="none">
                          {coordModalFocus === 'tokenBudget' || coordModalFocus === 'durationBudget' ? 'Enter next' : 'optional'}
                        </text>
                      </box>
                      <text fg={theme.violet} wrapMode="none">
                        EXECUTION
                      </text>
                      <box
                        id={fieldId + 'worktrees'}
                        height={1}
                        flexDirection="row"
                        backgroundColor={focusBackground('worktrees')}
                        {...field('worktrees', ['space'])}
                      >
                        <text fg={coordUseWorktrees ? theme.green : theme.amber} wrapMode="none">
                          {coordUseWorktrees ? '[x]' : '[ ]'}
                        </text>
                        <text fg={coordModalFocus === 'worktrees' ? theme.cyan : theme.muted} wrapMode="none">
                          {' Use separate teammate checkouts'}
                        </text>
                        <box flexGrow={1} />
                        <text fg={coordModalFocus === 'worktrees' ? theme.cyan : theme.dim} wrapMode="none">
                          {coordUseWorktrees ? 'isolated' : 'shared checkout'}
                        </text>
                      </box>
                      <box id={fieldId + 'gate'} height={2} flexDirection="column" backgroundColor={focusBackground('gate')} {...field('gate')}>
                        <box height={1} flexDirection="row">
                          <text fg={coordModalFocus === 'gate' ? theme.cyan : theme.muted} wrapMode="none">
                            Completion gate
                          </text>
                          <text fg={theme.dim} wrapMode="none">
                            {'  optional'}
                          </text>
                          <box flexGrow={1} />
                          <text fg={coordModalFocus === 'gate' ? theme.cyan : theme.dim} wrapMode="none">
                            {coordModalFocus === 'gate' ? 'shell command · Enter next' : ''}
                          </text>
                        </box>
                        <box height={1} flexDirection="row">
                          <text fg={coordModalFocus === 'gate' ? theme.cyan : theme.dim} wrapMode="none">
                            {coordModalFocus === 'gate' ? '› ' : '  '}
                          </text>
                          <box flexGrow={1} backgroundColor={coordModalFocus === 'gate' ? theme.surface3 : theme.surface2}>
                            {coordModalFocus === 'gate' ? (
                              <input
                                width="100%"
                                focused
                                value={coordGateDraft}
                                placeholder="Example: npx tsc --noEmit"
                                maxLength={200}
                                onInput={(value: string) => setCoordGateDraft(value)}
                                onSubmit={() => setCoordModalFocus('autonomy')}
                              />
                            ) : (
                              <text fg={coordGateDraft ? theme.cyan : theme.muted} wrapMode="none">
                                {fitText(coordGateDraft || 'Example: npx tsc --noEmit', Math.max(12, runtimePaneWidth - 4))}
                              </text>
                            )}
                          </box>
                        </box>
                      </box>
                      <box id={fieldId + 'autonomy'} height={1} flexDirection="row" backgroundColor={focusBackground('autonomy')} {...field('autonomy')}>
                        <text fg={coordModalFocus === 'autonomy' ? theme.cyan : theme.muted} wrapMode="none">
                          {'Autonomy      '}
                        </text>
                        <text fg={coordAutonomy === 'high' ? theme.amber : theme.cyan} wrapMode="none" {...field('autonomy', ['left'])}>
                          {'‹ '}
                        </text>
                        <text fg={coordAutonomy === 'high' ? theme.amber : theme.cyan} wrapMode="none">
                          {coordAutonomy.toUpperCase()}
                        </text>
                        <text fg={coordAutonomy === 'high' ? theme.amber : theme.cyan} wrapMode="none" {...field('autonomy', ['right'])}>
                          {' ›'}
                        </text>
                        <box flexGrow={1} />
                        <text fg={coordModalFocus === 'autonomy' ? theme.cyan : theme.dim} wrapMode="none">
                          {coordModalFocus === 'autonomy' ? '←/→ choose' : 'decision threshold'}
                        </text>
                      </box>
                      <box id={fieldId + 'plans'} height={1} flexDirection="row" backgroundColor={focusBackground('plans')} {...field('plans', ['space'])}>
                        <text fg={coordRequirePlanApproval ? theme.amber : theme.dim} wrapMode="none">
                          {coordRequirePlanApproval ? '[x]' : '[ ]'}
                        </text>
                        <text fg={coordModalFocus === 'plans' ? theme.cyan : theme.muted} wrapMode="none">
                          {' Review the lead plan before implementation'}
                        </text>
                        <box flexGrow={1} />
                        <text fg={coordModalFocus === 'plans' ? theme.cyan : theme.dim} wrapMode="none">
                          {coordRequirePlanApproval ? 'required' : 'automatic'}
                        </text>
                      </box>
                      <box id={fieldId + 'review'} height={1} flexDirection="row" backgroundColor={focusBackground('review')} {...field('review', ['space'])}>
                        <text fg={coordRequireReview ? theme.amber : theme.dim} wrapMode="none">
                          {coordRequireReview ? '[x]' : '[ ]'}
                        </text>
                        <text fg={coordModalFocus === 'review' ? theme.cyan : theme.muted} wrapMode="none">
                          {' '}
                          Judgment review before synthesis
                        </text>
                        <box flexGrow={1} />
                        <text fg={coordModalFocus === 'review' ? theme.cyan : theme.dim} wrapMode="none">
                          {coordRequireReview ? 'required' : 'automatic'}
                        </text>
                      </box>
                    </box>
                  </box>
                </box>
                <box
                  flexShrink={0}
                  width={splitLayout ? sidePaneWidth : undefined}
                  flexGrow={splitLayout ? 1 : 0}
                  paddingX={1}
                  backgroundColor={theme.surface2}
                  flexDirection="column"
                >
                  <text fg={theme.cyan} wrapMode="none">
                    {splitLayout ? '03  LAUNCH SUMMARY  ·  click to edit' : '03  LAUNCH SUMMARY'}
                  </text>
                  {splitLayout ? (
                    <>
                      <box marginTop={1} {...field('prompt')}>
                        <text fg={theme.violet}>OUTCOME</text>
                        <text fg={theme.text} wrapMode="word" maxHeight={3}>
                          {coordDraft.trim() || briefPreview}
                        </text>
                      </box>
                      <text marginTop={1} fg={theme.violet} wrapMode="none">
                        WORKFLOW
                      </text>
                      <box height={1} flexDirection="row">
                        <text fg={theme.dim}>Workspace</text>
                        <box flexGrow={1} />
                        <text fg={theme.text}>{fitText(workspaceLabel, Math.max(sidePaneWidth - 16, 12)).trimEnd()}</text>
                      </box>
                      <box height={1} flexDirection="row" {...field('playbook')}>
                        <text fg={theme.dim}>Playbook</text>
                        <box flexGrow={1} />
                        <text fg={selectedPlaybook ? theme.violet : theme.dim}>
                          {fitText(selectedPlaybook?.name ?? 'Lead plans tasks', Math.max(sidePaneWidth - 16, 12)).trimEnd()}
                        </text>
                      </box>
                      <text marginTop={1} fg={theme.violet} wrapMode="none">
                        TEAM
                      </text>
                      <box height={1} flexDirection="row" {...field('provider')}>
                        <text fg={theme.dim}>Lead</text>
                        <box flexGrow={1} />
                        <text
                          fg={getProviderAccent(targetProvider)}
                        >{`${targetProvider.toUpperCase()}${targetProvider === provider && accountId ? ` @${accountId}` : ''}`}</text>
                      </box>
                      <box height={1} flexDirection="row" {...field('pool')}>
                        <text fg={theme.dim}>Teammate pool</text>
                        <box flexGrow={1} />
                        <text fg={theme.violet}>
                          {fitText(teammateProviders.map((entry) => entry.toUpperCase()).join(' + '), Math.max(sidePaneWidth - 20, 12)).trimEnd()}
                        </text>
                      </box>
                      <box height={1} flexDirection="row" {...field('agents')}>
                        <text fg={theme.dim}>Agent limit</text>
                        <box flexGrow={1} />
                        <text fg={theme.cyan}>{`1 lead + up to ${coordMaxAgents - 1} teammates`}</text>
                      </box>
                      <text marginTop={1} fg={theme.violet} wrapMode="none">
                        EXECUTION
                      </text>
                      <box height={1} flexDirection="row" {...field('worktrees')}>
                        <text fg={theme.dim}>Checkout mode</text>
                        <box flexGrow={1} />
                        <text fg={coordUseWorktrees ? theme.green : theme.amber}>{coordUseWorktrees ? 'Isolated checkouts' : 'Shared checkout'}</text>
                      </box>
                      <box height={1} flexDirection="row" {...field('plans')}>
                        <text fg={theme.dim}>Plan review</text>
                        <box flexGrow={1} />
                        <text fg={coordRequirePlanApproval ? theme.amber : theme.green}>{coordRequirePlanApproval ? 'Required' : 'Automatic'}</text>
                      </box>
                      <box height={1} flexDirection="row" {...field('autonomy')}>
                        <text fg={theme.dim}>Autonomy</text>
                        <box flexGrow={1} />
                        <text fg={coordAutonomy === 'high' ? theme.amber : theme.cyan}>{coordAutonomy.toUpperCase()}</text>
                      </box>
                      <box height={1} flexDirection="row" {...field('review')}>
                        <text fg={theme.dim}>Judgment review</text>
                        <box flexGrow={1} />
                        <text fg={coordRequireReview ? theme.amber : theme.green}>{coordRequireReview ? 'Required' : 'Automatic'}</text>
                      </box>
                      <box height={1} flexDirection="row" {...field('tokenBudget')}>
                        <text fg={theme.dim}>Limits</text>
                        <box flexGrow={1} />
                        <text fg={budgetsValid ? theme.muted : theme.red} wrapMode="none">
                          {[coordMaxTokens && `${coordMaxTokens} tokens`, coordMaxDurationMinutes && `${coordMaxDurationMinutes} min`]
                            .filter(Boolean)
                            .join(' · ') || 'No token or time limit'}
                        </text>
                      </box>
                      <text marginTop={1} fg={theme.violet}>
                        CHECKS &amp; BOUNDARIES
                      </text>
                      {!boundaries.length ? (
                        <text fg={theme.muted} wrapMode="word" {...field('acceptance')}>
                          + Add acceptance checks
                        </text>
                      ) : null}
                      {boundaries.map(([key, label, value]) => (
                        <box key={key} flexDirection="row" {...field(key)}>
                          <text width={12} flexShrink={0} fg={theme.dim}>
                            {label}
                          </text>
                          <text flexGrow={1} flexShrink={1} fg={theme.text} wrapMode="word">
                            {value.trim()}
                          </text>
                        </box>
                      ))}
                    </>
                  ) : (
                    <>
                      <SpanText fg={theme.dim} wrapMode="none">
                        {renderInlineTextSegments(
                          [
                            { text: `workspace ${workspaceLabel}`, fg: theme.text },
                            { text: '  ·  ', fg: theme.dim },
                            { text: selectedPlaybook?.name ?? 'lead-planned', fg: selectedPlaybook ? theme.violet : theme.dim },
                            { text: '  ·  ', fg: theme.dim },
                            {
                              text: `${targetProvider.toUpperCase()}${targetProvider === provider && accountId ? ` @${accountId}` : ''}`,
                              fg: getProviderAccent(targetProvider),
                            },
                            { text: '  ·  ', fg: theme.dim },
                            { text: `pool ${teammateProviders.map((entry) => entry.toUpperCase()).join('+')}`, fg: theme.violet },
                            { text: '  ·  ', fg: theme.dim },
                            { text: `${coordMaxAgents} agents`, fg: theme.cyan },
                            { text: '  ·  ', fg: theme.dim },
                            { text: coordUseWorktrees ? 'isolated' : 'shared checkout', fg: coordUseWorktrees ? theme.green : theme.amber },
                            { text: '  ·  ', fg: theme.dim },
                            {
                              text: `${parseCoordContractLines(coordAcceptanceDraft).length} acceptance checks`,
                              fg: coordAcceptanceDraft.trim() ? theme.cyan : theme.dim,
                            },
                          ],
                          sidePaneWidth - 2,
                          theme.dim,
                        )}
                      </SpanText>
                      {!compact ? (
                        <text fg={theme.dim} wrapMode="none">
                          {fitText(`Brief: ${briefPreview}`, sidePaneWidth - 2)}
                        </text>
                      ) : null}
                    </>
                  )}
                </box>
              </box>
            </scrollbox>
            <box height={1} paddingX={1} flexShrink={0} flexDirection="row" backgroundColor={focusBackground('launch')}>
              <box
                onMouseDown={(event) => {
                  if (event.button === 0 && !coordBusy) void submitCoordinatedRun()
                }}
              >
                <text
                  fg={launchReady ? theme.surface : theme.muted}
                  bg={launchReady ? (coordModalFocus === 'launch' ? theme.cyan : theme.green) : theme.surface3}
                  wrapMode="none"
                >
                  {coordBusy ? ` ${icons.g('◇')} LAUNCHING WORKFLOW… ` : ` ${icons.g('▶')} LAUNCH WORKFLOW `}
                </text>
              </box>
              {contentWidth > 87 ? (
                <text
                  fg={theme.muted}
                  wrapMode="none"
                >{`   ${targetProvider.toUpperCase()} · ${coordMaxAgents} agents max · ${coordUseWorktrees ? 'isolated' : 'shared checkout'}`}</text>
              ) : null}
              <box flexGrow={1} />
              <text fg={launchReady ? theme.green : theme.amber} wrapMode="none">
                {fitText(readiness, contentWidth - 22).trimEnd()}
              </text>
            </box>
            {launchNotice && (
              <text fg={theme.dim} truncate>
                {launchNotice}
              </text>
            )}
            {coordError ? (
              <box paddingX={1} height={1} overflow="hidden">
                <text fg={theme.red} wrapMode="none">
                  {fitText(coordError, contentWidth)}
                </text>
              </box>
            ) : null}

            <box height={1} flexShrink={0} paddingX={1} backgroundColor={theme.surface3} flexDirection="row">
              <KeyHints
                hint={
                  contentWidth >= 105
                    ? 'Tab/Shift+Tab focus · ←/→ adjust · Space toggle · Enter activate · Ctrl+T agents · Ctrl+P plan · Esc close'
                    : 'Tab next · ←/→ adjust · Space toggle · Enter activate · Esc close'
                }
                theme={theme}
                width={contentWidth}
              />
            </box>
          </box>
        )
      })()
    : null
}
