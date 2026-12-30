/** @jsxImportSource @opentui/react */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  normalizeBrowserUrl,
  openExternalUrl,
  terminalBrowserCommand,
  terminalBrowserEnabled,
  useWorkspaceState,
  type TuiThemePalette,
} from '../../../tui/opentui/shell/sdk'
import type { Action } from '../../../lib/browser/preview'

import { connectPreview } from './previewClient'

type Tab = Awaited<ReturnType<typeof connectPreview>>

function clip(text: string, width: number): string {
  if (width <= 0) return ''
  if (text.length <= width) return text
  return width === 1 ? '…' : `${text.slice(0, width - 1)}…`
}

// ─── Browser ──────────────────────────────────────────────────────────────────

export function BrowserSurfaceView({
  theme,
  width,
  height,
  focused,
  recent,
  onOpened,
  insert,
}: {
  theme: TuiThemePalette
  width: number
  height: number
  focused: boolean
  recent: readonly string[]
  onOpened: (url: string) => void
  insert?: (message: string) => void
}) {
  const [draft, setDraft] = useWorkspaceState('browser:draft', '')
  const [status, setStatus] = useWorkspaceState<string | null>('browser:status', null)

  const [tab, setTab] = useState<Tab>()
  const [shared, setShared] = useState(false)
  const [tree, setTree] = useState('')
  const [note, setNote] = useState('')
  const opening = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (!tab) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    async function refresh(current: Tab) {
      try {
        const result = await current.run({ op: 'inspect' })
        if (!stopped) setTree(result.url + '\n' + (result.tree || ''))
      } catch (e) {
        if (!stopped) setStatus(String(e))
      }
      if (!stopped) timer = setTimeout(() => void refresh(current), 1200)
    }
    void refresh(tab)
    return () => {
      stopped = true
      clearTimeout(timer)
      tab.close()
    }
  }, [tab])

  const submit = useCallback(
    async (value: string) => {
      if (opening.current) return
      if (tab || value.startsWith('preview ')) {
        setDraft('')
        setStatus(null)
        try {
          if (!tab) {
            const target = normalizeBrowserUrl(value.slice(8))
            if (!target) return
            opening.current = true
            setStatus('Starting Chrome…')
            const next = await connectPreview(target, () => {
              if (mounted.current) {
                setTab(undefined)
                setShared(false)
                setTree('')
                setNote('')
              }
            })
            if (!mounted.current) {
              next.close()
              return
            }
            setTab(next)
            onOpened(target)
            setStatus(null)
            return
          }
          if (value === 'exit') {
            tab.close()
            return
          }
          if (value === 'take') {
            await tab.take()
            setShared(false)
            return
          }
          if (value === 'share' || value.startsWith('note ')) {
            if (!insert) throw new Error('Open a session to attach context')
            if (value === 'share') {
              const prompt = await tab.share()
              setShared(true)
              insert(prompt)
            } else insert([value.slice(5), note, tree.slice(0, 4000)].join('\n'))
            return
          }
          const [op, ...args] = value.split(' ')
          const action: Action = { op }
          if (op === 'click' && !/^\d+ \d+$/.test(args.join(' '))) action.selector = args.join(' ')
          else if (op === 'pick' || op === 'click') {
            action.x = Number(args[0])
            action.y = Number(args[1])
          } else if (op === 'scroll') action.y = Number(args[0])
          else if (op === 'goto') action.url = args.join(' ')
          else if (op === 'type' || op === 'key') action.text = args.join(' ')
          else if (!['reload', 'back', 'forward'].includes(op)) throw new Error('Use click, pick, type, key, scroll, goto, reload, back or forward')
          const result = await tab.run(action)
          setNote(result.element ? JSON.stringify(result.element) : '')
        } catch (e) {
          setStatus(String(e))
        } finally {
          opening.current = false
        }
        return
      }
      const url = normalizeBrowserUrl(value)
      if (!url) return
      setDraft('')
      setStatus(`opening ${url}…`)
      openExternalUrl(url)
        .then(() => {
          onOpened(url)
          setStatus(terminalBrowserEnabled() ? `${url} — opened in a terminal split` : `${url} — opened in your desktop browser`)
        })
        .catch((error: unknown) => {
          setStatus(error instanceof Error ? error.message : `Could not open ${url}`)
        })
    },
    [onOpened, tab, insert, note, tree],
  )

  return (
    <box height={height} flexDirection="column" paddingX={1} paddingTop={1}>
      <text fg={theme.dim} wrapMode="none">
        {clip(tab ? (shared ? 'Agent control · take · exit' : 'You control · share · exit') : 'URL, port, or preview 5173', width - 2)}
      </text>
      <box paddingX={1} backgroundColor={theme.surface3} height={1}>
        <input focused={focused} value={draft} maxLength={2000} onInput={setDraft} onSubmit={() => submit(draft)} />
      </box>
      <box height={1} />
      {status ? (
        <text fg={theme.cyan} wrapMode="none">
          {clip(status, width - 2)}
        </text>
      ) : null}
      <box height={1} />
      {tab ? (
        <>
          <text fg={theme.dim} wrapMode="none">
            {clip('click #id · type text · key Enter · goto /', width - 2)}
          </text>
          <text fg={theme.dim} wrapMode="none">
            {clip('pick X Y · note message · scroll Y', width - 2)}
          </text>
          {note ? (
            <text fg={theme.cyan} wrapMode="none">
              {clip(note, width - 2)}
            </text>
          ) : null}
          {tree
            .split('\n')
            .slice(0, Math.max(1, height - 10))
            .map((line, i) => (
              <text key={i} fg={theme.muted} wrapMode="none">
                {clip(line, width - 2)}
              </text>
            ))}
        </>
      ) : (
        <>
          <text fg={theme.dim} wrapMode="none">
            {clip('recent', width - 2)}
          </text>
          {recent.length === 0 ? (
            <text fg={theme.dim} wrapMode="none">
              {clip('  nothing opened yet', width - 2)}
            </text>
          ) : (
            recent.slice(0, Math.max(1, height - 10)).map((url) => (
              <text key={url} fg={theme.muted} wrapMode="none">
                {clip(`  ${url}`, width - 2)}
              </text>
            ))
          )}
          <box height={1} />
          <text fg={theme.dim} wrapMode="none">
            {clip(
              terminalBrowserEnabled() ? `opens beside the TUI via ${terminalBrowserCommand()}` : 'terminal-browser disabled — using the desktop opener',
              width - 2,
            )}
          </text>
        </>
      )}
    </box>
  )
}
