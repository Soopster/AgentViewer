'use client'

// The Web's half of local plugins: register the manifests the daemon found,
// and run their commands there (their code is the daemon's, never the page's).
import { setRemoteModDiagnostics } from '@/lib/plugins/modDiagnostics'
import { modAppStore, MOD_HTTP_SESSION_LIMIT, MOD_HTTP_TITLE_LIMIT } from '@/lib/plugins/modApp'
import { setModInspectionPublisher } from '@/lib/plugins/useModAppHost'
import { registerLocalPluginManifests } from '@/lib/plugins/catalog'
import {
  decodeLocalCommandEffects,
  decodeLocalWidgetContent,
  parseLocalPluginManifest,
  setLocalCommandRunner,
  setLocalWidgetReader,
  type LocalPluginManifest,
  type LocalWidgetContent,
} from '@/lib/plugins/localManifest'
import { PLUGIN_MANIFESTS, listLocalPluginManifests } from '@/lib/plugins/catalog'
import * as React from 'react'
import { decodeModView, readModComponentViews, setModViewService } from '@/lib/plugins/modViews'
import { isPluginEnabled } from '@/lib/plugins/enablement'
import { installPluginThemes } from '@/lib/plugins/themeContributions'
import { installPluginBlocks } from '@/lib/plugins/blockContributionsHost'

export type WebLocalPluginReport = { dir: string; refused: { id: string | null; dir: string; problems: string[] }[] }
let modRevision: string | null = null
// The store preserves the frozen array through focus and selection changes.
const receipts = new WeakMap<object, string>()
function httpApp(app: ReturnType<typeof modAppStore.getSnapshot>) {
  const sessions = app.sessions
    .slice(0, MOD_HTTP_SESSION_LIMIT)
    .map((row) => (row.title.length > MOD_HTTP_TITLE_LIMIT ? { ...row, title: row.title.slice(0, MOD_HTTP_TITLE_LIMIT) } : row))
  return { ...app, sessions }
}
setModInspectionPublisher(async ({ revision, diagnostics, app }) => {
  const sessionsToken = receipts.get(app.sessions)
  const send = (token?: string) =>
    fetch('/api/plugins/inspection', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        revision,
        diagnostics,
        modRevision,
        ...(token ? { fields: { ...app, sessions: undefined }, sessionsToken: token } : { app: httpApp(app) }),
      }),
    })
  let response = await send(sessionsToken)
  if (sessionsToken && (response.status === 409 || response.status === 400)) {
    receipts.delete(app.sessions)
    response = await send()
  }
  if (!response.ok) throw new Error(`Inspection answered ${response.status}`)
  const result = await response.json()
  if (typeof result.sessionsToken === 'string') receipts.set(app.sessions, result.sessionsToken)
  if (result.local) applyWebLocalPlugins(result)
  if (Array.isArray(result.diagnostics)) setRemoteModDiagnostics(result.diagnostics)
})
let report: WebLocalPluginReport | null = null
export function webLocalPluginReport(): WebLocalPluginReport | null {
  return report
}

setLocalCommandRunner(async (request, signal) => {
  const response = await fetch('/api/plugins/local', {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request.app ? { ...request, app: httpApp(request.app) } : request),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || body?.error) throw new Error(body?.error || `Plugin command failed (${response.status})`)
  return decodeLocalCommandEffects(body)
})

setLocalWidgetReader(async (signal, readsApp = true) => {
  const response = await fetch('/api/plugins/local', {
    signal,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ operation: 'widgets', app: readsApp ? httpApp(modAppStore.getSnapshot()) : undefined }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok || !Array.isArray(body?.widgets)) return []
  return (body.widgets as Array<Record<string, unknown>>).flatMap((entry): LocalWidgetContent[] => {
    if (typeof entry.pluginId !== 'string' || typeof entry.id !== 'string') return []
    const decoded = decodeLocalWidgetContent(entry.pluginId, entry.id, entry.pluginId, {
      ...entry,
      text: Array.isArray(entry.lines) ? (entry.lines as unknown[]).join('\n') : '',
    })
    return decoded ? [decoded] : []
  })
})

setModViewService({
  list: () =>
    listLocalPluginManifests()
      .filter((manifest) => isPluginEnabled(manifest.id))
      .flatMap((manifest) =>
        (manifest.localViews ?? []).map((view) => ({
          pluginId: manifest.id,
          viewId: view.id,
          title: view.title,
          ...(view.component ? { component: true } : {}),
        })),
      ),
  render: async (view, signal) => {
    const response = await fetch('/api/plugins/local/views', {
      signal,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ operation: 'render', plugin: view.pluginId, view: view.viewId, app: httpApp(modAppStore.getSnapshot()) }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || body?.error) throw new Error(body?.error || `View failed (${response.status})`)
    return decodeModView(body.view, view.title)
  },
  act: async (view, action, item, signal) => {
    const response = await fetch('/api/plugins/local/views', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        app: httpApp(modAppStore.getSnapshot()),
        plugin: view.pluginId,
        view: view.viewId,
        action,
        ...(item !== undefined ? { item } : {}),
      }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok || body?.error) throw new Error(body?.error || `Action failed (${response.status})`)
    return decodeLocalCommandEffects(body)
  },
  // web.mjs: a plain ES module the daemon serves; imported from a blob URL
  // (outside the bundler) and handed the page's own React.
  loadComponent: async (view) => {
    const response = await fetch(`/api/plugins/local/component?plugin=${encodeURIComponent(view.pluginId)}`)
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`Could not load ${view.pluginId}'s component (${response.status})`)
    const url = URL.createObjectURL(new Blob([await response.text()], { type: 'text/javascript' }))
    try {
      const exported = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)
      return readModComponentViews(exported, React)[view.viewId] ?? null
    } finally {
      URL.revokeObjectURL(url)
    }
  },
})

/** Apply the daemon's `local` section of GET /api/plugins. Manifests are re-validated, never trusted. */
export function applyWebLocalPlugins(value: unknown): void {
  const local = (value as { local?: { dir?: unknown; plugins?: unknown; refused?: unknown } } | null)?.local
  if (!local) return
  const revision = (local as { revision?: unknown }).revision
  if (typeof revision === 'string') modRevision = revision
  const reserved = new Set<string>(PLUGIN_MANIFESTS.map((manifest) => manifest.id))
  const manifests: LocalPluginManifest[] = []
  for (const raw of Array.isArray(local.plugins) ? local.plugins : []) {
    // The daemon sends normalized manifests; re-parse their source shape conservatively.
    const entry = raw as LocalPluginManifest
    if (entry?.source !== 'local' || typeof entry.id !== 'string' || reserved.has(entry.id)) continue
    const reparsed = parseLocalPluginManifest(
      {
        id: entry.id,
        title: entry.title,
        description: entry.description,
        behavior: entry.behavior,
        widgets: entry.localWidgets?.filter((widget) => widget.slot !== 'bar'),
        // Back to the source shape: the refresh lives with the item, and its command is named within the mod.
        barItems: entry.barItems?.map((item) => ({
          ...item,
          command: item.command?.slice(entry.id.length + 1),
          refreshMs: entry.localWidgets?.find((widget) => widget.slot === 'bar' && widget.id === item.id)?.refreshMs,
        })),
        // Themes are namespaced by the parse, and their terminal colours wrapped; both are undone.
        themes: entry.themes?.map((theme) => ({
          ...theme,
          id: theme.id.slice(entry.id.length + 1),
          tui: (theme.tui as { swatch?: unknown } | undefined)?.swatch,
        })),
        transcriptViews: entry.transcriptViews,
        blocks: entry.blocks,
        hints: entry.hints,
        mentions: entry.mentions,
        views: entry.localViews?.filter((view) => !(entry.config && view.id === 'mod-config')),
        provider: entry.localProvider,
        appServices: entry.appServices,
        config: entry.config,
        version: entry.version,
        hostApi: entry.hostApi,
        // Only the mod's own commands: a view's command is derived from the view by the parse.
        commands: (entry.commands ?? []).filter((command) => command.handler).map((command) => ({ ...command, id: command.handler })),
      },
      reserved,
    )
    if (reparsed.manifest) manifests.push(reparsed.manifest)
  }
  registerLocalPluginManifests(manifests)
  report = {
    dir: typeof local.dir === 'string' ? local.dir : '',
    refused: (Array.isArray(local.refused) ? local.refused : []).flatMap((item: { id?: unknown; dir?: unknown; problems?: unknown }) =>
      typeof item?.dir === 'string'
        ? [
            {
              id: typeof item.id === 'string' ? item.id : null,
              dir: item.dir,
              problems: Array.isArray(item.problems) ? item.problems.filter((p): p is string => typeof p === 'string') : [],
            },
          ]
        : [],
    ),
  }
}

installPluginThemes()
installPluginBlocks()
