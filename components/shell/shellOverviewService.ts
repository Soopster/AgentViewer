'use client'

// The Web's `shell-overview` service (lib/plugins/shellOverview.ts): read-only
// context built from the app state the page already publishes (modAppStore —
// the cwd, sessions with their activity, the selection, the available
// commands), with actions that go back through that host. The TUI builds the
// same contract from its root.
import { readPublishedPaletteActions } from '@/components/command-palette/paletteActions'
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react'
import { modAppStore } from '../../lib/plugins/modApp'
import { useBarItems } from '../../lib/plugins/useBarItems'
import { webBeads } from './beadsService'
import { webSchedules } from './schedulesService'
import { webFocus } from './focusService'
import { shellUsageStore, shellStopStore } from '../../lib/plugins/shellUsage'
import { routeFileOpen } from '../../lib/plugins/openInIde'
import type { PersistedSearchResponse } from '../../lib/session-index/types'
import { buildPrHandoffPrompt, resolvePrNextAction } from '../../lib/github/prWork'
import { githubRepoArgument } from '../../lib/github/links'
import { readGitSummary, subscribeGitSummary } from '../../lib/web/gitSummary'
import { sharedJson } from '../../lib/web/poll'
import type { GithubPrDetail } from '../../lib/github/types'
import { tightestPlanLimit } from '../../lib/sessionStripStats'
import type { ClaudePlanLimits } from '../../lib/claudePlanLimits'
import type { LinkedPullRequest } from '../../lib/types'
import type { PluginSessionRef } from '../../lib/plugins/bookmarks'
import type { GitSummary } from '../../lib/gitProvider'
import type {
  PluginShellOverview,
  ShellOverviewAction,
  ShellOverviewLimit,
  ShellOverviewPr,
  ShellOverviewPullRequest,
  ShellOverviewSession,
  ShellOverviewSnapshot,
} from '../../lib/plugins/shellOverview'

/** Page-owned navigation and workspace context. */
export type WebShellActions = {
  readonly openPalette: () => void
  readonly newSession: () => void
  readonly openSpaces?: () => void
  readonly spaces?: ShellOverviewSnapshot['spaces']
  /** The selected session's linked pull request, with the directory `gh` is run in. */
  readonly linkedPr?: LinkedPullRequest & { readonly cwd: string }
  readonly insertText?: (text: string) => void
}

const PENDING_POLL_MS = 30_000
const IDLE_POLL_MS = 120_000
const LIMITS_POLL_MS = 60_000

/** Reads `url` while the page is visible, waiting between reads as long as `next` says. */
function pollJson<T>(url: string, read: (body: T) => void, next: () => number): () => void {
  let live = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const load = async () => {
    try {
      if (document.visibilityState !== 'hidden') {
        const response = await sharedJson(url, 1000)
        if (response.ok && live) read(response.body as T)
      }
    } catch {
      /* the last reading stays */
    }
    if (live)
      timer = setTimeout(() => {
        void load()
      }, next())
  }
  void load()
  return () => {
    live = false
    clearTimeout(timer)
  }
}

/** One pull request's live detail. `latest` is what the next step is taken from. */
function pullRequestSource(
  pr: LinkedPullRequest & { readonly cwd: string },
  latest: Map<string, GithubPrDetail>,
  act: (detail: GithubPrDetail | undefined) => void,
): ShellOverviewPullRequest {
  const id = `${pr.cwd} ${pr.url || `${pr.repo}#${pr.number}`}`
  return {
    id,
    watch: (listener: (detail: ShellOverviewPr | null) => void) => {
      let pending = false
      return pollJson<{ pr: GithubPrDetail }>(
        `/api/github/prs?cwd=${encodeURIComponent(pr.cwd)}&number=${pr.number}&repo=${encodeURIComponent(githubRepoArgument(pr.url, pr.repo))}`,
        (body) => {
          latest.set(id, body.pr)
          pending = body.pr.checkRuns.some((check) => check.state === 'pending')
          listener(body.pr)
        },
        () => (pending ? PENDING_POLL_MS : IDLE_POLL_MS),
      )
    },
    act: () => act(latest.get(id)),
  }
}

export async function readGit(cwd: string): Promise<GitSummary | null> {
  return readGitSummary(cwd).catch(() => null)
}

/** The transcript on screen stops its own turn, restoring queued text; any other is interrupted directly. */
function stopTurn(sessionKey: string, target: PluginSessionRef) {
  if (shellStopStore.run(sessionKey)) return
  void fetch(`/api/sessions/${encodeURIComponent(target.sessionId)}/interrupt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: target.provider, providerInstanceId: target.providerInstanceId, cancelQueued: true }),
  })
}

async function readJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Search failed (${response.status})`)
  return (await response.json()) as T
}

const joinPath = (cwd: string, file: string) => `${cwd.replace(/\/+$/, '')}/${file}`

function openProjectFile(cwd: string, file: string) {
  const absolute = joinPath(cwd, file)
  const preview = () => {
    try {
      void modAppStore.host()?.openFile?.(absolute)
    } catch (error) {
      console.warn(error)
    }
  }
  // The person's own editor first, where they use one.
  if (!routeFileOpen({ path: absolute }, preview)) preview()
}

export function useWebShellOverview(actions: WebShellActions): PluginShellOverview {
  const app = useSyncExternalStore(modAppStore.subscribe, modAppStore.getSnapshot, modAppStore.getSnapshot)
  const activity = useMemo(() => {
    let runningCount = 0
    const waiting = []
    for (const session of app.sessions) {
      if (session.activity === 'running') runningCount++
      if (session.activity === 'needs-input') waiting.push({ key: session.key, title: session.title })
    }
    return { runningCount, attentionCount: waiting.length, waiting }
  }, [app.sessions])
  const run = useCallback(
    (action: ShellOverviewAction) => {
      const host = modAppStore.host()
      const current = modAppStore.getSnapshot()
      if (action === 'commands') actions.openPalette()
      else if (action === 'new-session') actions.newSession()
      else if (action === 'spaces') actions.openSpaces?.()
      else if (action === 'repository') host?.runCommand('git')
      else if (action === 'session' || action === 'attention') {
        const target =
          action === 'attention'
            ? current.sessions.find((session) => session.activity === 'needs-input')
            : current.sessions.find((session) => session.key === current.selectedKey)
        if (target) void host?.openSession?.(target.target)
        else if (action === 'attention') host?.runCommand('attention')
      }
    },
    [actions],
  )
  const openSession = useCallback((entry: ShellOverviewSession) => {
    if (entry.target) void modAppStore.host()?.openSession?.(entry.target as PluginSessionRef)
  }, [])
  const openWaiting = useCallback((key: string) => {
    const target = modAppStore.getSnapshot().sessions.find((session) => session.key === key)?.target
    if (target) void modAppStore.host()?.openSession?.(target)
  }, [])
  const usage = useSyncExternalStore(shellUsageStore.subscribe, shellUsageStore.get, () => null)
  const prDetails = useRef(new Map<string, GithubPrDetail>())
  const { linkedPr, insertText } = actions
  const pullRequest = useMemo(
    () =>
      linkedPr
        ? pullRequestSource(linkedPr, prDetails.current, (detail) => {
            const next = detail ? resolvePrNextAction(detail) : null
            // Ready and merge go to the review surface, which asks before changing anything on GitHub.
            if (detail && next && next !== 'ready' && next !== 'merge' && insertText) insertText(buildPrHandoffPrompt(next, detail))
            else modAppStore.host()?.runCommand('pull-requests')
          })
        : undefined,
    [linkedPr, insertText],
  )
  const barServices = useMemo(() => ({ beads: webBeads, schedules: webSchedules, 'focus-mode': webFocus }), [])
  const barItems = useBarItems('web', app.cwd ?? '', app.selectedKey, barServices, (id) => {
    modAppStore.host()?.runCommand(id)
  })
  return useMemo(() => {
    const toEntry = (session: (typeof app.sessions)[number]): ShellOverviewSession => ({
      key: session.key,
      title: session.title,
      provider: session.target.provider,
      target: session.target,
      project: session.cwd?.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) ?? '',
    })
    const selected = app.sessions.find((session) => session.key === app.selectedKey) ?? null
    // Plan windows are the account's, read through a Claude session.
    const claude = selected?.target.provider === 'claude' ? selected.target : null
    const limitUrl = claude
      ? `/api/sessions/${encodeURIComponent(claude.sessionId)}/plan-limits?providerInstanceId=${encodeURIComponent(claude.providerInstanceId ?? 'default')}`
      : null
    const owned = usage && usage.sessionKey === app.selectedKey ? usage : null
    const available = app.commands.filter((command) => command.available).map((command) => command.id)
    return {
      snapshot: {
        cwd: app.cwd ?? '',
        sessionKey: app.selectedKey,
        sessionTitle: selected?.title ?? null,
        provider: selected?.target.provider,
        activity: selected?.activity ?? 'idle',
        running: selected?.activity === 'running',
        startedAt: selected?.activity === 'running' ? (selected.startedAt ?? null) : null,
        ...activity,
        usage: owned ? { contextPercent: owned.contextPercent, costUsd: owned.costUsd } : undefined,
        spaces: actions.spaces,
      },
      stop: selected?.activity === 'running' ? () => stopTurn(selected.key, selected.target) : undefined,
      copyText: (text) => {
        void navigator.clipboard?.writeText(text)
      },
      insertText: actions.insertText,
      searchFiles: app.cwd
        ? async (query) =>
            (await readJson<{ files: { path: string }[] }>(`/api/files?${new URLSearchParams({ cwd: app.cwd!, q: query })}`)).files.map((file) => file.path)
        : undefined,
      openFile: app.cwd ? (file) => openProjectFile(app.cwd!, file) : undefined,
      searchHistory: async (query) =>
        (await readJson<PersistedSearchResponse>(`/api/session-index/search?${new URLSearchParams({ q: query, limit: '50' })}`)).results.map(
          ({ session, matches, nativeSnippet }) => ({
            session: {
              key: session.key,
              title: session.title,
              provider: session.provider,
              project: session.cwd?.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) ?? '',
              target: { provider: session.provider, sessionId: session.sessionId } satisfies PluginSessionRef,
            },
            snippet: matches[0]?.snippet ?? nativeSnippet ?? '',
          }),
        ),
      readGit,
      watchGit: subscribeGitSummary,
      run,
      listSessions: () => app.sessions.map(toEntry),
      currentSession: selected ? () => toEntry(selected) : undefined,
      openSession,
      openWaiting,
      barItems,
      pullRequest,
      watchLimit: limitUrl
        ? {
            id: limitUrl,
            watch: (listener: (limit: ShellOverviewLimit | null) => void) =>
              pollJson<{ limits: ClaudePlanLimits | null }>(
                limitUrl,
                (body) => listener(tightestPlanLimit(body.limits) ?? null),
                () => LIMITS_POLL_MS,
              ),
          }
        : undefined,
      commands: {
        ids: available,
        run: (id: string) => {
          modAppStore.host()?.runCommand(id)
        },
        // Plugin and mod commands, then the palette's own actions (its plugin entries are the same commands).
        list: () => [
          ...app.commands.filter((command) => command.available).map(({ id, label }) => ({ id, label })),
          ...readPublishedPaletteActions().filter((action) => !action.id.startsWith('plugin:')),
        ],
      },
    }
  }, [app, activity, run, openSession, openWaiting, pullRequest, usage, barItems, actions.spaces, actions.insertText])
}
