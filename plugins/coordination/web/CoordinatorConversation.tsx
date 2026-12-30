'use client'

import { sharedJson } from '@/lib/web/poll'

import { coordinatorAttentionCount } from '@/lib/coordinatorAttentionCount'
import {
  coordinatorAgentActivity,
  coordinatorAgentNote,
  coordinatorAgentWorkspace,
  coordinatorDeathReason,
  coordinatorInstanceLabel,
  coordinatorStalledAgentIds,
  type CoordinatorInteractiveState,
} from '@/lib/coordinatorInteractiveState'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { COORDINATOR_ROSTER_FILTERS, COORDINATOR_ROSTER_LABELS, filterCoordinatorRoster, type CoordinatorRosterFilter } from '@/lib/coordinatorRosterFilter'
import dynamic from 'next/dynamic'
import type { PluginPlaybookService } from '@/lib/plugins/playbooks'
import type { Session } from '@/lib/types'
import type { ProtocolRunBudget, RunPlaybook, ProtocolAgent, ProtocolRunSnapshot } from '@/lib/agentProtocol'
import { coordinatorAttention, type CoordinatorAttentionItem } from '@/lib/coordinatorAttention'
import { describeRunRollup } from '@/lib/coordinatorRollup'
import { holdDelivery } from '@/lib/plugins/deliveryGate'
import {
  COORDINATOR_NOTIFICATION_DELAY_MS,
  coordinatorResultIdsForAgent,
  coordinatorSignals,
  coordinatorSignalSuppressed,
  newCoordinatorSignals,
} from '@/lib/coordinatorSignals'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'

const CoordinatorModelCatalog = dynamic(() => import('./CoordinatorModelCatalog'))
const CoordinatorRecovery = dynamic(() => import('./CoordinatorRecovery'))
const CoordinatorResources = dynamic(() => import('./CoordinatorResources'))
const CoordinatorWorkflow = dynamic(() => import('./CoordinatorWorkflow'))
const CoordinatorResultReview = dynamic(() => import('./CoordinatorResultReview'))

/** Providers a chat can staff a new teammate from. */
const COORDINATOR_TEAMMATE_PROVIDERS = ['claude', 'codex', 'opencode', 'copilot', 'pi', 'acp'] as const

type RequestBody = {
  providerInstanceId?: string
  action:
    | 'start-workflow'
    | 'disable'
    | 'enable'
    | 'settings'
    | 'reconcile'
    | 'resume-agent'
    | 'reconcile-agent'
    | 'interrupt-agent'
    | 'cancel-task'
    | 'delegate'
    | 'message'
    | 'review-plan'
    | 'decision'
  provider: Session['provider']
  requestId: string
  detail: string
  to?: string
  paths?: string[]
  maxAgents?: number
  budget?: ProtocolRunBudget | null
  cwd?: string
  autoContinue?: boolean
  autoResume?: boolean
  useWorktrees?: boolean
  batchId?: string
  received?: boolean
  taskId?: string
  decisionId?: string
  approved?: boolean
  inReplyTo?: string
  /** Provider for a NEW teammate; an existing one keeps its own. */
  teammateProvider?: Session['provider']
  expectedRunId?: string
  playbook?: RunPlaybook
  workflowArgs?: unknown
  teammateName?: string
  requestedProviderInstanceId?: string
  requestedModel?: string
  requestedEffort?: string
}

export default function CoordinatorConversation({
  session,
  playbooksService,
  onInspect,
  onReturnToChat,
  onAttentionChange,
  onTeamChange,
}: {
  playbooksService?: PluginPlaybookService
  session: Session
  onInspect: (agent: ProtocolAgent) => void
  onReturnToChat: () => void
  onAttentionChange: (count: number) => void
  onTeamChange: (hasTeam: boolean) => void
}) {
  const id = useId()
  const [state, setState] = useState<CoordinatorInteractiveState | null>(null)
  const snapshot = state?.snapshot ?? null
  const [detail, setDetail] = useState('')
  const [to, setTo] = useState('auto')
  // Provider for a NEW teammate — an existing one keeps its own, so this only
  // applies when the work goes to a teammate that does not exist yet.
  const [teammateProvider, setTeammateProvider] = useState<'lead' | Session['provider']>('lead')
  // herdr's `agent start <name>`: name the teammate by its job, e.g. reviewer.
  const [teammateName, setTeammateName] = useState('')
  const catalogTarget =
    snapshot?.agents.find((agent) => (agent.id === to || (to === 'auto' && agent.name === teammateName)) && !['failed', 'stopped'].includes(agent.status))
      ?.provider ??
    (teammateProvider === 'lead' ? session.provider : teammateProvider) ??
    'claude'
  const [requestedProviderInstanceId, setRequestedProviderInstanceId] = useState('')
  const [requestedModel, setRequestedModel] = useState('')
  const [requestedEffort, setRequestedEffort] = useState('')
  const [paths, setPaths] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  // What turning off would leave behind; read only when the user asks to.
  const [teardown, setTeardown] = useState<{
    worktrees: Array<{ agentName: string; branch: string; path: string; changedFiles: number }>
    runningTurns: string[]
  } | null>(null)
  const [seen, setSeen] = useState<string[]>([])
  // Herdr's ui.toast.delivery, per browser. Read through a ref so the polling
  // effect sees a change without being torn down and re-subscribed.
  const [alerts, setAlerts] = useState<'off' | 'in-app' | 'desktop'>('desktop')
  const alertsRef = useRef(alerts)
  useEffect(() => {
    alertsRef.current = alerts
  }, [alerts])
  const revision = useRef(0)
  const pending = useRef<RequestBody | null>(null)
  const requestKey = `coordinator:request:v1:${session.providerInstanceId ?? session.provider}:${session.sessionId}`
  const seenKey = `coordinator:seen:v1:${session.providerInstanceId ?? session.provider}:${session.sessionId}`
  const alertsKey = 'coordinator:alerts:v1'
  const instanceQuery = session.providerInstanceId ? `&providerInstanceId=${encodeURIComponent(session.providerInstanceId)}` : ''
  const endpoint = `/api/sessions/${encodeURIComponent(session.sessionId)}/coordination`
  useEffect(() => {
    try {
      setSeen(JSON.parse(localStorage.getItem(seenKey) || '[]'))
      const storedAlerts = localStorage.getItem(alertsKey)
      if (storedAlerts === 'off' || storedAlerts === 'in-app') setAlerts(storedAlerts)
      const stored = sessionStorage.getItem(requestKey)
      if (stored) {
        pending.current = JSON.parse(stored)
        setError('A previous submission is unconfirmed. Retry the same request to reconcile it.')
      }
    } catch {
      /* Storage may be disabled. In-memory retry remains available. */
    }
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    let refreshing = false
    let quiet = false
    let changes: EventSource | null = null
    // Transitions only, per lib/coordinatorSignals.ts: the first read is a
    // baseline, and a visible, focused page is already looking at this team.
    let signalBaseline: Set<string> | null = null
    const notificationTimers = new Set<ReturnType<typeof setTimeout>>()
    function notifyTransitions(data: CoordinatorInteractiveState) {
      const signals = coordinatorSignals(data)
      const fresh = newCoordinatorSignals(signalBaseline, signals)
      signalBaseline = new Set(signals.map((signal) => signal.id))
      if (!fresh.length || alertsRef.current !== 'desktop') return
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
      // Held briefly and dropped if resolved meanwhile; focus is judged at delivery.
      const timer = setTimeout(() => {
        notificationTimers.delete(timer)
        const current = fresh.filter((signal) => signalBaseline?.has(signal.id))
        if (disposed || !current.length || coordinatorSignalSuppressed(!document.hidden, document.hasFocus())) return
        for (const signal of current.slice(0, 3)) {
          // A finished teammate can wait out a focus block; one that needs the lead cannot.
          if (
            holdDelivery({
              channel: 'desktop',
              urgent: signal.kind !== 'finished',
              title: `Teammates · ${signal.title}`,
              detail: signal.detail,
              source: 'coordination',
              ...(session.provider
                ? {
                    target: {
                      provider: session.provider,
                      sessionId: session.sessionId,
                      ...(session.providerInstanceId ? { providerInstanceId: session.providerInstanceId } : {}),
                    },
                  }
                : {}),
            })
          )
            continue
          try {
            new Notification(signal.title, { body: signal.detail.slice(0, 160), tag: `coordinator:${signal.id}` })
          } catch {
            /* Unsupported context. */
          }
        }
      }, COORDINATOR_NOTIFICATION_DELAY_MS)
      notificationTimers.add(timer)
    }
    async function refresh() {
      if (refreshing || disposed) return
      clearTimeout(timer)
      refreshing = true
      const observedRevision = revision.current
      try {
        const response = await sharedJson(`${endpoint}?provider=${session.provider}${instanceQuery}`)
        if (!response.ok || !response.body) throw new Error('Could not refresh teammate state')
        const data = response.body as CoordinatorInteractiveState
        // Most chats have no team: ask about those less often.
        quiet = !data.snapshot
        if (!disposed && data.snapshot && !changes) {
          changes = new EventSource('/api/agent-protocol/runs/changes')
          changes.onmessage = () => {
            void refresh()
          }
        }
        if (!disposed && observedRevision === revision.current) {
          setState(data)
          setNotice('')
          notifyTransitions(data)
        }
      } catch {
        if (!disposed && observedRevision === revision.current) setNotice('Teammate state is unavailable; showing the last observation.')
      } finally {
        refreshing = false
        if (!disposed) timer = setTimeout(refresh, quiet ? 60_000 : document.hidden ? 20_000 : 5000)
      }
    }
    const onVisibility = () => {
      if (!document.hidden) void refresh()
    }
    document.addEventListener('visibilitychange', onVisibility)
    void refresh()
    return () => {
      disposed = true
      changes?.close()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      for (const pending of notificationTimers) clearTimeout(pending)
    }
  }, [endpoint, session.provider, instanceQuery, requestKey, seenKey, alertsKey])

  async function send(body?: Omit<RequestBody, 'provider' | 'requestId'>) {
    if (busy) return
    const request =
      pending.current ??
      (body
        ? {
            ...body,
            expectedRunId: body.expectedRunId ?? (body.action === 'start-workflow' || body.action === 'settings' ? snapshot?.run.id : undefined),
            cwd: session.cwd,
            provider: session.provider,
            providerInstanceId: session.providerInstanceId,
            requestId: crypto.randomUUID(),
          }
        : null)
    if (!request) return
    pending.current = request
    try {
      sessionStorage.setItem(requestKey, JSON.stringify(request))
    } catch {
      /* Optional persistence. */
    }
    revision.current += 1
    setBusy(true)
    setError('')
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Request could not be confirmed')
      if (data.result?.warnings?.length) {
        setState(data)
        throw new Error(`Workflow saved; ${data.result.warnings.join('; ')}. Retry the same request to reconcile staffing.`)
      }
      revision.current += 1
      setState(data)
      setNotice('')
      if (request.action === 'disable') onReturnToChat()
      if (request.action === 'delegate' || request.action === 'message') setDetail('')
      pending.current = null
      try {
        sessionStorage.removeItem(requestKey)
      } catch {
        /* Optional persistence. */
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Request could not be confirmed')
    } finally {
      setBusy(false)
    }
  }
  // Herdr marks a completion seen when its agent is focused; reading a teammate's transcript is that focus.
  function inspect(agent: ProtocolAgent) {
    markSeenIds(coordinatorResultIdsForAgent(snapshot, agent.id))
    onReturnToChat()
    onInspect(agent)
  }
  function markSeen(item: CoordinatorAttentionItem) {
    markSeenIds([item.id])
  }
  function markSeenIds(ids: string[]) {
    if (!ids.length || ids.every((id) => seen.includes(id))) return
    const next = [...seen.filter((id) => !ids.includes(id)), ...ids].slice(-500)
    setSeen(next)
    try {
      localStorage.setItem(seenKey, JSON.stringify(next))
    } catch {
      /* Optional persistence. */
    }
  }
  const attentionCount = coordinatorAttentionCount(state, seen) + Number(Boolean(error && pending.current))
  useEffect(() => {
    onAttentionChange(attentionCount)
  }, [attentionCount, onAttentionChange])
  const hasTeam = Boolean(state?.interactive.enabled || snapshot?.agents.some((agent) => agent.role !== 'lead'))
  useEffect(() => {
    onTeamChange(hasTeam)
  }, [hasTeam, onTeamChange])
  const items = snapshot ? coordinatorAttention(snapshot) : []
  const visible = items.filter((item) => item.kind !== 'result' || !seen.includes(item.id))
  const elsewhere = state?.interactive.executionElsewhere === true
  const locked = busy || Boolean(error && pending.current) || elsewhere
  const terminal = snapshot ? ['completed', 'failed', 'stopped'].includes(snapshot.run.status) : false
  const canLead = !snapshot || snapshot.agents.some((agent) => agent.role === 'lead' && agent.sessionId === session.sessionId)
  const disabled = locked || terminal || !canLead
  const nativeAttention = state?.permissions.filter((item) => item.agentId !== snapshot?.run.leadAgentId) ?? []
  const runInfo = snapshot?.rollup && snapshot.rollup.tasks.total > 0 ? describeRunRollup(snapshot.rollup, snapshot.run.budget) : null
  return (
    <section className="brumby-coord-conversation" aria-label="Conversation teammates">
      {elsewhere ? (
        <p role="status">Running in another host. Use that window or connect the TUI to its server to control this team. Transcripts remain available here.</p>
      ) : null}
      <div className="brumby-coord-conversation-heading">
        <strong>Teammates{visible.length + nativeAttention.length ? ` · ${visible.length + nativeAttention.length} need attention` : ''}</strong>
        {terminal ? <span className="text-sm text-muted-foreground">Coordinator off</span> : null}
        {terminal || !state?.interactive.enabled ? (
          <Button
            size="sm"
            variant="outline"
            disabled={locked || !canLead}
            onClick={() => {
              requestTeammateNotifications()
              void send({ action: 'enable', detail: 'Enable interactive coordination' })
            }}
          >
            Enable coordinator
          </Button>
        ) : (
          <span className="text-sm text-muted-foreground">Coordinator on</span>
        )}
        {state?.interactive.enabled && !terminal ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={locked || !canLead}
            title="Stop teammate work and automatic continuation; keep conversation history"
            onClick={async () => {
              // Herdr never closes a workspace group or a dirty checkout silently.
              // Ending a team leaves its teammate branches on disk, so say so first.
              if (!teardown) {
                try {
                  const response = await fetch(`${endpoint}/teardown?provider=${session.provider}`)
                  const data = await response.json()
                  if (response.ok && (data.worktrees?.length || data.runningTurns?.length)) {
                    setTeardown(data)
                    return
                  }
                } catch {
                  /* fall through: a failed inspection must not block turning off */
                }
              }
              setTeardown(null)
              void send({ action: 'disable', detail: 'Turn off coordination for this conversation' })
            }}
          >
            Turn off
          </Button>
        ) : null}
      </div>
      {teardown ? (
        <div role="alert" className="rounded border p-3">
          <p>Turning off leaves these behind — the branches stay on disk:</p>
          {teardown.runningTurns.length ? <p>Still working: {teardown.runningTurns.join(', ')}</p> : null}
          {teardown.worktrees.map((entry) => (
            <p key={entry.path}>
              {entry.agentName}:{' '}
              {entry.changedFiles < 0
                ? `${entry.branch || entry.path} could not be read`
                : `${entry.changedFiles} uncommitted in ${entry.branch || entry.path}`}
            </p>
          ))}
          <Button
            size="sm"
            variant="outline"
            disabled={locked}
            onClick={() => {
              setTeardown(null)
              void send({ action: 'disable', detail: 'Turn off coordination for this conversation' })
            }}
          >
            Turn off anyway
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setTeardown(null)}>
            Keep coordinating
          </Button>
        </div>
      ) : null}
      <div id={`${id}-body`} className="brumby-coord-conversation-body">
        <CoordinatorRecovery
          key={`${session.providerInstanceId ?? session.provider}:${session.sessionId}`}
          state={state}
          endpoint={endpoint}
          provider={session.provider ?? 'claude'}
          disabled={disabled}
          pendingRequest={pending.current ? `${pending.current.action} · ${pending.current.requestId}` : null}
          onInspect={(agentId) => {
            const agent = snapshot?.agents.find((agent) => agent.id === agentId)
            if (agent) inspect(agent)
          }}
          onResume={(agentId) =>
            void send({ action: 'resume-agent', to: agentId, detail: 'Resume saved conversation after inspecting recovery evidence and transcript' })
          }
          onReconcile={(agentId) =>
            void send({ action: 'reconcile-agent', to: agentId, detail: 'Acknowledge inspected terminal result without restarting work' })
          }
        />
        {state?.interactive.resources ? (
          <CoordinatorResources
            key={`${session.providerInstanceId ?? session.provider}:${session.sessionId}`}
            resources={state.interactive.resources}
            disabled={disabled}
            onApply={(limits) => void send({ action: 'settings', detail: 'Apply interactive team resource limits', ...limits })}
          />
        ) : null}
        {state?.interactive.enabled && runInfo ? (
          <div className="brumby-coord-run" aria-label="Run summary">
            <p>
              <strong>Run</strong> · {runInfo.summary}
            </p>
            {runInfo.warning ? (
              <p role="status" className="brumby-coord-run-warn">
                ⚠ {runInfo.warning}
              </p>
            ) : null}
            {runInfo.idleWarning ? (
              <p role="status" className="brumby-coord-run-warn">
                ⚠ {runInfo.idleWarning}
              </p>
            ) : null}
            {runInfo.overlapLines.map((line) => (
              <p key={line} role="status" className="brumby-coord-run-warn">
                ⚠ {line}
              </p>
            ))}
            {runInfo.holdUpLines.map((line) => (
              <p key={line} className="text-sm text-muted-foreground">
                ⚑ {line}
              </p>
            ))}
            {runInfo.hiddenOverlaps ? (
              <p className="text-sm text-muted-foreground">
                +{runInfo.hiddenOverlaps} more overlapping path{runInfo.hiddenOverlaps === 1 ? '' : 's'}
              </p>
            ) : null}
          </div>
        ) : null}
        {state?.interactive.enabled ? (
          <details className="brumby-coord-settings">
            <summary>Team settings</summary>
            <div className="brumby-coord-settings-content">
              {state?.interactive.enabled ? (
                <label className="brumby-coord-alerts">
                  Alerts
                  <NativeSelect
                    value={alerts}
                    aria-label="Teammate alerts"
                    onChange={(event) => {
                      const next = event.target.value as 'off' | 'in-app' | 'desktop'
                      setAlerts(next)
                      try {
                        localStorage.setItem(alertsKey, next)
                      } catch {
                        /* Optional persistence. */
                      }
                      if (next === 'desktop') requestTeammateNotifications()
                    }}
                  >
                    <option value="desktop">Desktop notifications</option>
                    <option value="in-app">In the panel only</option>
                    <option value="off">Off</option>
                  </NativeSelect>
                </label>
              ) : null}
              {state?.interactive.enabled ? (
                <label className="brumby-coord-continuation">
                  <input
                    type="checkbox"
                    checked={
                      pending.current?.action === 'settings' ? (pending.current.autoContinue ?? state.interactive.autoContinue) : state.interactive.autoContinue
                    }
                    disabled={disabled}
                    onChange={(event) => void send({ action: 'settings', detail: 'Update automatic continuation', autoContinue: event.target.checked })}
                  />
                  Continue when teammates respond
                </label>
              ) : null}
              {state?.interactive.enabled && snapshot ? (
                <label className="brumby-coord-continuation" title="Applies to teammates started after the change">
                  <input
                    type="checkbox"
                    checked={
                      pending.current?.action === 'settings'
                        ? (pending.current.useWorktrees ?? snapshot.run.useWorktrees !== false)
                        : snapshot.run.useWorktrees !== false
                    }
                    disabled={disabled}
                    onChange={(event) => void send({ action: 'settings', detail: 'Update teammate worktrees', useWorktrees: event.target.checked })}
                  />
                  Give new teammates their own worktree
                </label>
              ) : null}
              {state?.interactive.enabled ? (
                <label className="brumby-coord-continuation" title="Up to two automatic tries per task; after that a teammate waits for Resume">
                  <input
                    type="checkbox"
                    checked={
                      pending.current?.action === 'settings'
                        ? (pending.current.autoResume ?? state.interactive.autoResume !== false)
                        : state.interactive.autoResume !== false
                    }
                    disabled={disabled}
                    onChange={(event) => void send({ action: 'settings', detail: 'Update restart recovery', autoResume: event.target.checked })}
                  />
                  Resume teammates after a restart
                </label>
              ) : null}
            </div>
          </details>
        ) : null}
        {state?.interactive.autoContinue && state.interactive.remainingTurns === 0 ? (
          <p role="status">Automatic continuation paused after four turns. Send a message to continue.</p>
        ) : null}
        {state?.interactive.delivery && !state.interactive.delivery.active ? (
          <div role="alert" className="rounded border p-3">
            <p>A previous lead delivery is unconfirmed. Inspect this conversation before choosing whether its mail arrived.</p>
            <Button
              disabled={locked}
              onClick={() =>
                void send({ action: 'reconcile', detail: 'Confirmed delivery in transcript', batchId: state.interactive.delivery!.batchId, received: true })
              }
            >
              Mail was received
            </Button>
            <Button
              variant="outline"
              disabled={locked}
              onClick={() =>
                void send({ action: 'reconcile', detail: 'Confirmed mail was not received', batchId: state.interactive.delivery!.batchId, received: false })
              }
            >
              Mail was not received · requeue
            </Button>
          </div>
        ) : null}
        {snapshot && state ? (
          <TeammateRoster
            snapshot={snapshot}
            state={state}
            seen={seen}
            observationUnavailable={Boolean(notice)}
            onOpen={inspect}
            onFollowup={(agent) => {
              setTo(agent.id)
              setRequestedModel('')
              setRequestedEffort('')
              setDetail(`Follow up with ${agent.name}: `)
            }}
            onInterrupt={(agent) => void send({ action: 'interrupt-agent', to: agent.id, detail: `Interrupt ${agent.name}` })}
            onCancelTask={(agent, taskId) => void send({ action: 'cancel-task', taskId, to: agent.id, detail: `Cancel ${taskId} for ${agent.name}` })}
            disabled={disabled}
          />
        ) : null}
        {nativeAttention.map((item) => (
          <div key={`${item.agentId}:${item.permission.id}`} className="flex items-center justify-between gap-2 rounded border p-2" role="status">
            <span>
              {item.agentName}: {item.permission.title}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const agent = snapshot?.agents.find((agent) => agent.id === item.agentId)
                if (agent) inspect(agent)
              }}
            >
              Inspect and answer
            </Button>
          </div>
        ))}
        {state?.recoveries.map((agentId) => (
          <div key={agentId} className="flex flex-wrap items-center gap-2 rounded border p-2">
            <span>
              {snapshot?.agents.find((agent) => agent.id === agentId)?.name}:{' '}
              {((dead) => (dead ? `turn ended with ${coordinatorDeathReason(dead)}; resuming starts a new turn` : 'execution needs reconciliation'))(
                state.deadAgents?.find((entry) => entry.agentId === agentId),
              )}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const agent = snapshot?.agents.find((agent) => agent.id === agentId)
                if (agent) inspect(agent)
              }}
            >
              Inspect
            </Button>
            <Button
              size="sm"
              disabled={disabled}
              onClick={() => void send({ action: 'resume-agent', to: agentId, detail: 'Resume after inspecting the teammate transcript' })}
            >
              Resume after inspection
            </Button>
          </div>
        ))}
        {notice ? (
          <p role="status" className="text-sm">
            {notice}
          </p>
        ) : null}
        {!terminal ? (
          <>
            <CoordinatorWorkflow
              key={`${session.providerInstanceId ?? session.provider}:${session.sessionId}`}
              cwd={session.cwd ?? ''}
              service={playbooksService}
              provider={session.provider ?? 'claude'}
              disabled={disabled}
              onStart={(playbook, workflowArgs) => void send({ action: 'start-workflow', detail: `Start workflow ${playbook.name}`, playbook, workflowArgs })}
            />
            <label htmlFor={`${id}-target`}>Send to</label>
            <NativeSelect
              id={`${id}-target`}
              value={to}
              disabled={disabled}
              onChange={(event) => {
                setTo(event.target.value)
                setRequestedProviderInstanceId('')
                setRequestedModel('')
                setRequestedEffort('')
              }}
            >
              <option value="auto">Available teammate or a new one</option>
              {snapshot?.agents
                .filter((agent) => agent.role === 'teammate')
                .map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name} · {agent.status}
                  </option>
                ))}
            </NativeSelect>
            {to === 'auto' ? (
              <>
                <label htmlFor={`${id}-provider`}>New teammate uses</label>
                {/* One option per provider instance, so a configured ACP agent is chosen by its name. */}
                <NativeSelect
                  id={`${id}-provider`}
                  value={teammateProvider === 'lead' ? 'lead' : `${teammateProvider}|${requestedProviderInstanceId || teammateProvider}`}
                  disabled={disabled}
                  onChange={(event) => {
                    const [provider, instanceId] = event.target.value.split('|')
                    setTeammateProvider(provider as typeof teammateProvider)
                    setRequestedProviderInstanceId(instanceId && instanceId !== provider ? instanceId : '')
                    setRequestedModel('')
                    setRequestedEffort('')
                  }}
                >
                  <option value="lead">Same provider as this chat</option>
                  {(
                    state?.staffing ??
                    COORDINATOR_TEAMMATE_PROVIDERS.map((provider) => ({
                      provider,
                      providerInstanceId: provider as string,
                      label: provider as string,
                      isDefault: true,
                    }))
                  ).map((choice) => (
                    <option key={`${choice.provider}|${choice.providerInstanceId}`} value={`${choice.provider}|${choice.providerInstanceId}`}>
                      {choice.isDefault ? choice.provider : `${choice.label} (${choice.provider})`}
                    </option>
                  ))}
                </NativeSelect>
                <label htmlFor={`${id}-name`}>Teammate name (optional)</label>
                <Input
                  id={`${id}-name`}
                  value={teammateName}
                  disabled={disabled}
                  maxLength={32}
                  placeholder="reviewer"
                  onChange={(event) => setTeammateName(event.target.value.toLowerCase())}
                />
              </>
            ) : null}
            <details>
              <summary>Task model and effort</summary>
              <p className="text-sm text-muted-foreground">
                Applies to the next delegated task, including follow-ups. Leave blank to use team defaults. Use a model ID and effort supported by the selected
                teammate’s provider.
              </p>
              <label htmlFor={`${id}-instance`}>Provider instance ID</label>
              <Input
                id={`${id}-instance`}
                value={requestedProviderInstanceId}
                maxLength={64}
                placeholder="Inherit lead account or provider default"
                disabled={disabled}
                onChange={(event) => {
                  setRequestedProviderInstanceId(event.target.value)
                  setRequestedModel('')
                  setRequestedEffort('')
                }}
              />
              <CoordinatorModelCatalog
                key={`${endpoint}:${catalogTarget}:${requestedProviderInstanceId}`}
                endpoint={`${endpoint}?provider=${session.provider}${instanceQuery}&inspect=capabilities&targetProvider=${catalogTarget}${requestedProviderInstanceId ? `&targetProviderInstanceId=${encodeURIComponent(requestedProviderInstanceId)}` : ''}`}
                instanceId={requestedProviderInstanceId}
                onInstance={(instanceId) => {
                  setRequestedProviderInstanceId(instanceId)
                  setRequestedModel('')
                  setRequestedEffort('')
                }}
                model={requestedModel}
                effort={requestedEffort}
                onModel={setRequestedModel}
                onEffort={setRequestedEffort}
                disabled={disabled}
              />
              <label htmlFor={`${id}-model`}>Task model ID</label>
              <Input
                id={`${id}-model`}
                value={requestedModel}
                maxLength={200}
                disabled={disabled}
                onChange={(event) => setRequestedModel(event.target.value)}
              />
              <label htmlFor={`${id}-effort`}>Task effort</label>
              <Input
                id={`${id}-effort`}
                value={requestedEffort}
                maxLength={100}
                disabled={disabled}
                onChange={(event) => setRequestedEffort(event.target.value)}
              />
            </details>
            <label htmlFor={`${id}-detail`}>Task or follow-up</label>
            <Textarea
              id={`${id}-detail`}
              value={detail}
              maxLength={8000}
              disabled={disabled}
              onChange={(event) => setDetail(event.target.value)}
              placeholder="Review the changes and report actionable findings."
              rows={2}
            />
            <details>
              <summary>Files the teammate may edit</summary>
              <label htmlFor={`${id}-paths`}>Write paths, one per line</label>
              <Textarea id={`${id}-paths`} value={paths} disabled={disabled} onChange={(event) => setPaths(event.target.value)} rows={2} />
            </details>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={disabled || !detail.trim()}
                onClick={() =>
                  void send({
                    action: 'delegate',
                    detail,
                    to,
                    paths: paths
                      .split('\n')
                      .map((value) => value.trim())
                      .filter(Boolean),
                    teammateProvider: to === 'auto' && teammateProvider !== 'lead' ? teammateProvider : undefined,
                    teammateName: to === 'auto' && teammateName.trim() ? teammateName.trim() : undefined,
                    requestedProviderInstanceId: requestedProviderInstanceId.trim() || undefined,
                    requestedModel: requestedModel.trim() || undefined,
                    requestedEffort: requestedEffort.trim() || undefined,
                  })
                }
              >
                Ask teammate
              </Button>
              <Button variant="outline" disabled={disabled || to === 'auto' || !detail.trim()} onClick={() => void send({ action: 'message', detail, to })}>
                Message working teammate
              </Button>
            </div>
          </>
        ) : null}
        {error ? (
          <div role="alert">
            <p>{error}</p>
            <Button disabled={busy} onClick={() => void send()}>
              Retry same request
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                pending.current = null
                setError('')
                try {
                  sessionStorage.removeItem(requestKey)
                } catch {
                  /* Optional persistence. */
                }
              }}
            >
              Edit after checking task history
            </Button>
          </div>
        ) : null}
        {terminal ? <p>This run has ended. Its results and teammate transcripts remain available.</p> : null}
        {visible.map((item) => (
          <AttentionCard key={item.id} session={session} item={item} disabled={disabled} onSeen={() => markSeen(item)} onAction={(body) => void send(body)} />
        ))}
        {snapshot ? (
          <details>
            <summary>Task history ({snapshot.tasks.length})</summary>
            {snapshot.tasks.map((task) => (
              <div key={task.id} className="whitespace-pre-wrap py-2">
                {task.title} · {task.status}
                {task.resultSummary ? `\n${task.resultSummary}` : ''}
                {['completed', 'failed', 'cancelled'].includes(task.status) ? (
                  <CoordinatorResultReview key={task.id} sessionId={session.sessionId} provider={session.provider ?? 'claude'} taskId={task.id} />
                ) : null}
              </div>
            ))}
          </details>
        ) : null}
      </div>
    </section>
  )
}

/** Asked from the enabling click: browsers only grant permission to a user gesture. */
function requestTeammateNotifications() {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission()
  } catch {
    /* Unsupported context. */
  }
}

function TeammateRoster({
  snapshot,
  state,
  seen,
  observationUnavailable,
  onOpen,
  onFollowup,
  onInterrupt,
  onCancelTask,
  disabled,
}: {
  snapshot: ProtocolRunSnapshot
  state: CoordinatorInteractiveState
  seen: string[]
  onInterrupt: (agent: ProtocolAgent) => void
  onCancelTask: (agent: ProtocolAgent, taskId: string) => void
  observationUnavailable: boolean
  onOpen: (agent: ProtocolAgent) => void
  onFollowup: (agent: ProtocolAgent) => void
  disabled: boolean
}) {
  // Cancelling takes the task away and fails what depends on it, so it asks twice.
  const [confirmingTask, setConfirmingTask] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<CoordinatorRosterFilter>('all')
  const filterId = useId()
  const roster = useMemo(
    () => filterCoordinatorRoster(state, seen, query, filter, observationUnavailable),
    [state, seen, query, filter, observationUnavailable],
  )
  if (!snapshot.agents.some((agent) => agent.role === 'teammate')) return null
  const stalled = coordinatorStalledAgentIds(state)
  return (
    <div className="brumby-coord-roster" aria-label="Persistent teammate conversations">
      <div className="brumby-coord-roster-filters">
        <div>
          <label htmlFor={`${filterId}-query`} className="text-sm">
            Find teammate
          </label>
          <Input id={`${filterId}-query`} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search teammates…" />
        </div>
        <div>
          <label htmlFor={`${filterId}-state`} className="text-sm">
            Teammate state
          </label>
          <NativeSelect id={`${filterId}-state`} value={filter} onChange={(event) => setFilter(event.target.value as CoordinatorRosterFilter)}>
            {COORDINATOR_ROSTER_FILTERS.map((value) => (
              <option key={value} value={value}>
                {COORDINATOR_ROSTER_LABELS[value]} ({roster.counts[value]})
              </option>
            ))}
          </NativeSelect>
        </div>
        <span className="text-sm text-muted-foreground" role="status">
          {roster.agents.length} of {roster.counts.all} teammates
        </span>
        {query || filter !== 'all' ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setQuery('')
              setFilter('all')
            }}
          >
            Clear teammate filters
          </Button>
        ) : null}
      </div>
      {!roster.agents.length ? <p>No teammates match these filters.</p> : null}
      <div className="brumby-coord-roster-grid">
        {roster.agents.map((agent) => (
          <div key={agent.id} className="brumby-coord-teammate">
            <div className="brumby-coord-teammate-heading">
              <strong>{agent.name}</strong>
              <span className="brumby-coord-teammate-status">{coordinatorAgentActivity(agent, state, observationUnavailable, stalled.includes(agent.id))}</span>
            </div>
            {coordinatorInstanceLabel(agent, state.staffing) ? (
              <p className="brumby-coord-teammate-meta">{coordinatorInstanceLabel(agent, state.staffing)}</p>
            ) : null}
            {coordinatorAgentWorkspace(agent, snapshot) ? <p className="brumby-coord-teammate-meta">{coordinatorAgentWorkspace(agent, snapshot)}</p> : null}
            {coordinatorAgentNote(agent, snapshot) ? <p className="text-sm text-muted-foreground">“{coordinatorAgentNote(agent, snapshot)}”</p> : null}
            <div className="brumby-coord-teammate-actions">
              {!agent.sessionId.startsWith('external:') ? (
                <Button variant="ghost" size="sm" onClick={() => onOpen(agent)}>
                  Transcript
                </Button>
              ) : null}
              {state.runningAgentIds.includes(agent.id) || agent.turnActive ? (
                <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onInterrupt(agent)}>
                  Interrupt
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onFollowup(agent)}>
                Follow up
              </Button>
              {(() => {
                const task = snapshot.tasks.find((entry) => entry.id === agent.taskId)
                if (!task || ['completed', 'failed', 'cancelled'].includes(task.status)) return null
                return confirmingTask === task.id ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={disabled}
                      title={`Cancel ${task.title}: releases its locks and fails tasks that depend on it`}
                      onClick={() => {
                        setConfirmingTask(null)
                        onCancelTask(agent, task.id)
                      }}
                    >
                      Confirm cancel
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmingTask(null)}>
                      Keep task
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={disabled}
                    title="Take this task away from the teammate"
                    onClick={() => setConfirmingTask(task.id)}
                  >
                    Cancel task
                  </Button>
                )
              })()}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function AttentionCard({
  item,
  session,
  disabled,
  onSeen,
  onAction,
}: {
  session: Session
  item: CoordinatorAttentionItem
  disabled: boolean
  onSeen: () => void
  onAction: (body: Omit<RequestBody, 'provider' | 'requestId'>) => void
}) {
  const id = useId()
  const [answer, setAnswer] = useState('')
  const replyable = ['decision', 'message', 'blocker'].includes(item.kind)
  return (
    <article className="rounded border p-3" aria-label={item.kind}>
      <strong>{item.title}</strong>
      <p className="whitespace-pre-wrap text-sm">{item.detail}</p>
      {item.kind === 'result' && item.taskId ? (
        <CoordinatorResultReview sessionId={session.sessionId} provider={session.provider ?? 'claude'} taskId={item.taskId} />
      ) : null}
      {item.kind === 'result' ? (
        <Button variant="ghost" size="sm" onClick={onSeen}>
          Mark reviewed
        </Button>
      ) : null}
      {item.kind === 'plan' ? (
        <div className="flex gap-2">
          {[true, false].map((approved) => (
            <Button
              key={String(approved)}
              disabled={disabled}
              onClick={() =>
                onAction({
                  action: 'review-plan',
                  taskId: item.taskId,
                  approved,
                  detail: approved ? 'Plan approved by user' : 'Plan rejected; revise before proceeding',
                })
              }
            >
              {approved ? 'Approve plan' : 'Request revision'}
            </Button>
          ))}
        </div>
      ) : null}
      {replyable ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={id}>Your reply</label>
          <Textarea id={id} value={answer} disabled={disabled} onChange={(event) => setAnswer(event.target.value)} rows={2} />
          <Button
            disabled={disabled || !answer.trim()}
            onClick={() =>
              onAction({
                action: item.kind === 'decision' ? 'decision' : 'message',
                detail: answer,
                to: item.agentId,
                taskId: item.taskId,
                decisionId: item.decisionId,
                inReplyTo: item.messageId,
              })
            }
          >
            Send reply
          </Button>
        </div>
      ) : null}
    </article>
  )
}
