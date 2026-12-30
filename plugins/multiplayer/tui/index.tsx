/** @jsxImportSource @opentui/react */
// TUI entry for Pair on this session: who else has it open, and its comments.
// `c` writes a comment (⏎ sends, esc cancels), `n` sets the name others see.
import { useEffect, useState } from 'react'
import { livePresence, presenceLabel } from '../../../lib/multiplayer/model'
import { sessionIdentityKey } from '../../../lib/sessionIdentity'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import {
  fitText,
  KeyHints,
  MODAL_CONTENT_Z_INDEX,
  popoverFrameCells,
  popoverRootProps,
  usePolledRead,
  useWindowVisible,
  type TuiPluginView,
  type TuiPluginViewProps,
} from '../../../tui/opentui/shell/sdk'

const REFRESH_MS = 4_000

function time(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function Multiplayer({ services, theme, accent, width, height, placement, registerKeys, close }: TuiPluginViewProps) {
  const service = services.multiplayer
  const session = services.session?.session ?? null
  const key = session && !session.isPending ? sessionIdentityKey(session) : null
  const [draft, setDraft] = useState<{ kind: 'comment' | 'name'; text: string } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  const visible = useWindowVisible()
  const read = usePolledRead(
    async () => ({
      // Who is here, without the beat's own time, which differs on every read.
      presence: livePresence(await service!.heartbeat(key)).map((entry) => ({ ...entry, at: 0 })),
      comments: key ? await service!.comments(key) : [],
    }),
    { every: REFRESH_MS, enabled: visible && Boolean(service), key: key ?? '' },
  )
  const presence = read.value?.presence ?? [],
    comments = read.value?.comments ?? []
  const error = failed ?? read.error

  const self = service?.self()
  const here = presence.filter((entry) => key && entry.sessionKey === key && entry.clientId !== self?.clientId)
  const elsewhere = presence.filter((entry) => entry.sessionKey !== key && entry.clientId !== self?.clientId)

  const submit = async () => {
    if (!draft || !service) return
    const text = draft.text.trim()
    if (draft.kind === 'name') {
      if (text) service.setName(text)
      setDraft(null)
      void read.refresh()
      return
    }
    if (!text || !key) {
      setDraft(null)
      return
    }
    try {
      await service.comment(key, text)
      setFailed(null)
      setDraft(null)
      void read.refresh()
    } catch (cause) {
      setFailed(cause instanceof Error ? cause.message : String(cause))
    }
  }

  useEffect(() => {
    registerKeys((event) => {
      if (draft) {
        if (event.name === 'escape') {
          setDraft(null)
          return true
        }
        if (event.name === 'return') {
          void submit()
          return true
        }
        if (event.name === 'backspace') {
          setDraft((current) => current && { ...current, text: current.text.slice(0, -1) })
          return true
        }
        const typed = event.sequence ?? ''
        if (typed.length >= 1 && !event.ctrl && !event.meta && !/[\u0000-\u001f\u007f]/.test(typed)) {
          setDraft((current) => current && { ...current, text: current.text + typed })
          return true
        }
        return true
      }
      if (event.name === 'escape' || event.sequence === 'q') {
        close()
        return true
      }
      if (event.sequence === 'c' && key) {
        setDraft({ kind: 'comment', text: '' })
        return true
      }
      if (event.sequence === 'n') {
        setDraft({ kind: 'name', text: self?.name ?? '' })
        return true
      }
      if (event.sequence === 'r') {
        void read.refresh()
        return true
      }
      return placement === 'overlay'
    })
    return () => registerKeys(null)
  })

  const docked = placement !== 'overlay'
  const frame = popoverFrameCells(docked)
  const popW = docked ? width : Math.min(width - 4, 100)
  const popH = docked ? height : Math.min(height - 2, 30)
  const innerW = popW - frame - 2
  const title = session ? session.customTitle || session.summary || session.firstPrompt || session.sessionId : null
  const lines: { text: string; tone: 'head' | 'text' | 'muted' }[] = []
  lines.push({ text: `You are ${self?.name ?? '—'} (n to change)`, tone: 'muted' })
  lines.push({
    text: key ? (here.length ? `Here now: ${here.map(presenceLabel).join(', ')}` : 'Nobody else has this session open.') : 'Select a session to pair on it.',
    tone: here.length ? 'head' : 'muted',
  })
  if (elsewhere.length) lines.push({ text: `Elsewhere: ${elsewhere.map(presenceLabel).join(', ')}`, tone: 'muted' })
  lines.push({ text: '', tone: 'muted' })
  if (key) {
    lines.push({ text: comments.length ? `Comments (${comments.length})` : 'No comments on this session yet.', tone: 'head' })
    for (const comment of comments) {
      const prefix = `${time(comment.at)} ${comment.author}${comment.device ? ` (${comment.device})` : ''}: `
      lines.push({ text: `${prefix}${comment.text.replace(/\s+/g, ' ')}`, tone: 'text' })
    }
  }
  const bodyRows = Math.max(popH - frame - 4, 4)
  const shown = lines.slice(Math.max(0, lines.length - bodyRows))
  const footer = draft ? `${draft.kind === 'name' ? 'Name' : 'Comment'} › ${draft.text}█` : null
  return (
    <box
      id="multiplayer"
      {...popoverRootProps(
        docked,
        { top: Math.max(Math.floor((height - popH) / 2), 0), left: Math.max(Math.floor((width - popW) / 2), 0), width: popW, height: popH },
        MODAL_CONTENT_Z_INDEX,
      )}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2 })}
      backgroundColor={theme.surface}
      flexDirection="column"
      title={docked ? undefined : ' Pair on this session '}
      titleColor={accent}
    >
      <box paddingX={1} backgroundColor={theme.surface2}>
        <text fg={accent} wrapMode="none">
          {fitText(title ? `Pair · ${title}` : 'Pair', innerW)}
        </text>
      </box>
      <box paddingX={1} flexDirection="column" height={bodyRows}>
        {error ? (
          <text fg={theme.red} wrapMode="word" width={innerW}>
            {error}
          </text>
        ) : null}
        {!service ? (
          <text fg={theme.dim}>This host offers no multiplayer service.</text>
        ) : (
          shown.map((line, index) => (
            <text key={index} fg={line.tone === 'head' ? theme.text : line.tone === 'muted' ? theme.muted : theme.text} wrapMode="none">
              {fitText(line.text || ' ', innerW)}
            </text>
          ))
        )}
      </box>
      <box paddingX={1} backgroundColor={theme.surface2}>
        {footer ? (
          <text fg={theme.cyan} wrapMode="none">
            {fitText(footer, innerW)}
          </text>
        ) : (
          <KeyHints hint={`${key ? 'c comment · ' : ''}n your name · r refresh · esc close`} theme={theme} fg={theme.dim} width={innerW} />
        )}
      </box>
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'multiplayer',
  views: { multiplayer: Multiplayer },
}
