'use client'

import { useWebStartup } from '@/components/shell/WebStartupProvider'
import { invalidateSharedJson, sharedJson, startPoll } from '@/lib/web/poll'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SpacesAction, WebSpace, WebSpacesSnapshot, WebWorkspace, WebWorkspaceState } from '@/lib/spaces/web'

/** Which space and workspace the Web shows. Per browser: the file's active ids are the terminal app's. */
const ACTIVE_KEY = 'brumby:activeSpace'
const POLL_MS = 10_000

type Active = { spaceId: string | null; workspaces: Record<string, string> }
function readActive(): Active {
  try {
    const parsed = JSON.parse(localStorage.getItem(ACTIVE_KEY) ?? 'null')
    if (parsed && typeof parsed === 'object')
      return {
        spaceId: typeof parsed.spaceId === 'string' ? parsed.spaceId : null,
        workspaces: parsed.workspaces && typeof parsed.workspaces === 'object' ? parsed.workspaces : {},
      }
  } catch {
    /* fresh */
  }
  return { spaceId: null, workspaces: {} }
}

export type SpacesModel = ReturnType<typeof useSpaces>

/**
 * The shared Spaces list (`/api/spaces`), polled like the sidebar, with this browser's
 * active space and workspace. Mutations are sent one at a time and replace the list
 * with the server's answer; a failure is kept in `error` until the next success.
 */
export function useSpaces(visible: boolean) {
  const startup = useWebStartup()
  const bootstrapped = useRef(false)
  const [snapshot, setSnapshot] = useState<WebSpacesSnapshot | null>(null)
  const [active, setActive] = useState<Active>({ spaceId: null, workspaces: {} })
  const [error, setError] = useState<string | null>(null)
  const generation = useRef(0)
  const writes = useRef(0)
  const lastRead = useRef<string | null>(null)
  useEffect(() => {
    setActive(readActive())
  }, [])
  const remember = useCallback((next: Active) => {
    setActive(next)
    try {
      localStorage.setItem(ACTIVE_KEY, JSON.stringify(next))
    } catch {
      /* private mode */
    }
  }, [])

  const load = useCallback(async () => {
    if (writes.current) return
    const mine = ++generation.current
    try {
      const read = bootstrapped.current ? sharedJson : startup.read
      const response = await read('/api/spaces', 1000)
      const body = response.body as (WebSpacesSnapshot & { error?: string }) | null
      if (mine !== generation.current) return
      bootstrapped.current = true
      if (!response.ok || !body) throw new Error(body?.error ?? `Spaces could not be read (${response.status})`)
      const signature = JSON.stringify(body)
      const changed = signature !== lastRead.current
      if (changed) setSnapshot(body)
      lastRead.current = signature
      return changed
    } catch (cause) {
      if (mine === generation.current) setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [startup])
  useEffect(() => {
    if (!visible) return
    const stop = startPoll(load, POLL_MS, { maxMs: 30_000 })
    const focus = () => {
      void load()
    }
    window.addEventListener('focus', focus)
    return () => {
      stop()
      window.removeEventListener('focus', focus)
    }
  }, [visible, load])

  const send = useCallback(async (action: SpacesAction): Promise<{ spaceId?: string; workspaceId?: string } | null> => {
    const mine = ++generation.current
    writes.current++
    bootstrapped.current = true
    invalidateSharedJson('/api/spaces')
    lastRead.current = null
    try {
      const response = await fetch('/api/spaces', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action) })
      const body = (await response.json().catch(() => ({}))) as WebSpacesSnapshot & {
        error?: string
        result?: { spaceId?: string; workspaceId?: string } | null
      }
      if (!response.ok) {
        const message = body.error ?? `Spaces could not be saved (${response.status})`
        setError(message)
        throw new Error(message)
      }
      if (mine === generation.current) setSnapshot(body)
      setError(null)
      return body.result ?? null
    } finally {
      writes.current--
    }
  }, [])

  const spaces = useMemo(() => snapshot?.spaces ?? [], [snapshot])
  const activeSpace: WebSpace | null = spaces.find((space) => space.id === active.spaceId) ?? spaces[0] ?? null
  const activeWorkspace: WebWorkspace | null = activeSpace
    ? (activeSpace.workspaces.find((workspace) => workspace.id === active.workspaces[activeSpace.id]) ?? activeSpace.workspaces[0] ?? null)
    : null

  const activate = useCallback(
    (spaceId: string, workspaceId?: string) => {
      const current = readActive()
      remember({ spaceId, workspaces: workspaceId ? { ...current.workspaces, [spaceId]: workspaceId } : current.workspaces })
    },
    [remember],
  )

  const actions = useMemo(
    () => ({
      activate,
      addSpace: async (cwd: string, name?: string) => {
        const result = await send({ action: 'add-space', cwd, name })
        if (result?.spaceId) activate(result.spaceId, result.workspaceId)
      },
      addWorkspace: async (spaceId: string, name?: string) => {
        const result = await send({ action: 'add-workspace', spaceId, name })
        if (result?.workspaceId) activate(spaceId, result.workspaceId)
      },
      rename: (id: string, name: string) => send({ action: 'rename', id, name }),
      move: (id: string, delta: -1 | 1) => send({ action: 'move', id, delta }),
      close: (id: string) => send({ action: 'close', id }),
      saveWeb: (workspaceId: string, web: Partial<WebWorkspaceState>) => send({ action: 'set-web', workspaceId, web }),
      reload: () => {
        bootstrapped.current = true
        invalidateSharedJson('/api/spaces')
        return load()
      },
    }),
    [activate, send, load],
  )

  return {
    loaded: snapshot !== null,
    spaces,
    workspacesEnabled: snapshot?.workspacesEnabled ?? true,
    warning: snapshot?.warning ?? null,
    error,
    activeSpace,
    activeWorkspace,
    ...actions,
  }
}
