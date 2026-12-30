'use client'
import { useSyncExternalStore, type MouseEvent } from 'react'
import { hasFileOpenRoute, routeFileOpen, subscribeFileOpenRoute } from '../../lib/plugins/openInIde'
import { isPluginEnabled, subscribePluginEnablement } from '../../lib/plugins/enablement'
import { dispatchPluginCommand } from '../../lib/plugins/commandBus'
import { requestEditorFile } from '../../lib/editorOpenRequests'

/** Is something installed to open files (the Open in IDE plugin)? */
export function useFileOpenAvailable(): boolean {
  return useSyncExternalStore(subscribeFileOpenRoute, hasFileOpenRoute, () => false)
}

const editorEnabled = () => isPluginEnabled('editor')

const BUTTON_STYLE = {
  fontFamily: "'IBM Plex Mono', monospace",
  fontSize: 12,
  lineHeight: 1,
  color: 'var(--text-3)',
  background: 'transparent',
  border: '1px solid var(--border)',
  borderRadius: 3,
  padding: '2px 5px',
  cursor: 'pointer',
  flexShrink: 0,
} as const

/**
 * Opens a file path: ✎ in the app's own editor (while the Editor plugin is on),
 * ↗ in the person's editor (while the Open in IDE plugin routes files).
 */
export function OpenFileButton({ path, line, cwd, title }: { path: string; line?: number | null; cwd?: string | null; title?: string }) {
  const available = useFileOpenAvailable()
  const inApp = useSyncExternalStore(subscribePluginEnablement, editorEnabled, () => false)
  if (!path || (!available && !inApp)) return null
  const stop = (event: MouseEvent) => {
    event.stopPropagation()
    event.preventDefault()
  }
  const openExternal = (event: MouseEvent) => {
    stop(event)
    routeFileOpen({ path, line: line ?? null, cwd: cwd ?? null })
  }
  const openInApp = (event: MouseEvent) => {
    stop(event)
    requestEditorFile(path, line ?? null)
    dispatchPluginCommand('editor')
  }
  const where = `${path}${line ? `:${line}` : ''}`
  return (
    <>
      {inApp ? (
        <button
          type="button"
          onClick={openInApp}
          title={`Open ${where} in the editor`}
          aria-label={`Open ${where} in the editor`}
          className="brumby-open-file"
          style={BUTTON_STYLE}
        >
          ✎
        </button>
      ) : null}
      {available ? (
        <button
          type="button"
          onClick={openExternal}
          title={title ?? `Open ${where} in your editor`}
          aria-label={title ?? `Open ${where} in your editor`}
          className="brumby-open-file"
          style={BUTTON_STYLE}
        >
          ↗
        </button>
      ) : null}
    </>
  )
}
