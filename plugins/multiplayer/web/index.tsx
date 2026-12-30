'use client'

// Web entry for Pair on this session: who else has it open, and its comments.
import { startPoll } from '@/lib/web/poll'
import { useEffect, useRef, useState } from 'react'
import { livePresence, presenceLabel, type Presence, type SessionComment } from '@/lib/multiplayer/model'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import { PLUGIN_API_VERSION, type PluginViewModule } from '@/lib/plugins/types'
import type { WebPluginView, WebPluginViewProps } from '@/components/shell/pluginTypes'

const REFRESH_MS = 4_000

function MultiplayerView({ services, placement, close }: WebPluginViewProps) {
  const service = services.multiplayer!
  const session = services.session?.session ?? null
  const key = session && !session.isPending ? sessionIdentityKey(session) : null
  const docked = placement !== 'overlay'
  const [presence, setPresence] = useState<Presence[]>([])
  const [comments, setComments] = useState<SessionComment[]>([])
  const [draft, setDraft] = useState('')
  const [name, setName] = useState(() => service.self().name)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const threadRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    const load = async () => {
      try {
        const observed = await service.observe?.(key)
        const next = observed?.presence ?? (await service.heartbeat(key))
        const thread = observed?.comments ?? (key ? await service.comments(key) : [])
        if (live) {
          setPresence(next)
          setComments(thread)
          setError(null)
        }
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : String(cause))
      }
    }
    const stop = startPoll(load, REFRESH_MS)
    return () => {
      live = false
      stop()
    }
  }, [service, key, tick])

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight })
  }, [comments.length])
  useEffect(() => {
    if (docked) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [docked, close])

  const self = service.self()
  const here = livePresence(presence).filter((entry) => key && entry.sessionKey === key && entry.clientId !== self.clientId)
  const elsewhere = livePresence(presence).filter((entry) => entry.sessionKey !== key && entry.clientId !== self.clientId)
  const send = async () => {
    if (!key || !draft.trim()) return
    try {
      await service.comment(key, draft)
      setDraft('')
      setTick((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }
  const title = session ? session.customTitle || session.summary || session.firstPrompt || session.sessionId : null

  const body = (
    <div
      data-plugin-view="multiplayer"
      style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, background: 'var(--surface)', color: 'var(--text)' }}
    >
      <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {title ? `Pair · ${title}` : 'Pair on a session'}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 2 }}>
            {key ? (
              here.length ? (
                <>
                  Here now: <strong style={{ color: 'var(--text)' }}>{here.map(presenceLabel).join(', ')}</strong>
                </>
              ) : (
                'Nobody else has this session open.'
              )
            ) : (
              'Select a session to pair on it.'
            )}
            {elsewhere.length ? ` · Elsewhere: ${elsewhere.map(presenceLabel).join(', ')}` : ''}
          </div>
        </div>
        <label style={{ fontSize: 12, color: 'var(--text-2)', display: 'flex', alignItems: 'center', gap: 6 }}>
          You are
          <input
            aria-label="Your name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onBlur={() => {
              service.setName(name)
              setTick((value) => value + 1)
            }}
            style={{ width: 120, fontSize: 12 }}
          />
        </label>
        {!docked ? (
          <button type="button" aria-label="Close" onClick={close} style={{ fontSize: 12 }}>
            ✕
          </button>
        ) : null}
      </div>
      <div ref={threadRef} style={{ flex: 1, overflow: 'auto', padding: '10px 16px', fontSize: 13 }}>
        {error ? (
          <div role="alert" style={{ color: 'var(--red, #f85149)', marginBottom: 8 }}>
            {error}
          </div>
        ) : null}
        {key && comments.length === 0 ? <div style={{ color: 'var(--text-2)' }}>No comments on this session yet.</div> : null}
        {comments.map((comment) => (
          <div key={comment.id} style={{ marginBottom: 10 }}>
            <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
              <strong style={{ color: comment.clientId === self.clientId ? 'var(--accent)' : 'var(--text)' }}>{comment.author}</strong>
              {comment.device ? ` · ${comment.device}` : ''} · {new Date(comment.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </div>
            <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{comment.text}</div>
          </div>
        ))}
      </div>
      {key ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void send()
          }}
          style={{ display: 'flex', gap: 8, padding: '10px 16px', borderTop: '1px solid var(--border)' }}
        >
          <input
            aria-label="Comment"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Comment on this session…"
            style={{ flex: 1, fontSize: 13 }}
          />
          <button type="submit" disabled={!draft.trim()} style={{ fontSize: 12 }}>
            Send
          </button>
        </form>
      ) : null}
    </div>
  )
  if (docked) return body
  return (
    <div
      role="dialog"
      aria-label="Pair on this session"
      onClick={close}
      style={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.4)' }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        style={{
          width: 'min(760px, calc(100vw - 32px))',
          height: 'min(640px, calc(100vh - 48px))',
          border: '1px solid var(--border-2)',
          borderRadius: 12,
          overflow: 'hidden',
          boxShadow: '0 16px 48px var(--shadow, rgba(0,0,0,0.3))',
        }}
      >
        {body}
      </div>
    </div>
  )
}

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'multiplayer',
  views: { multiplayer: MultiplayerView },
}
