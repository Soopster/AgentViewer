import React, { useMemo, useRef, useState } from 'react'
import FileViewer from '../plugins/files/web/FileViewer'
import { createRoot } from 'react-dom/client'
import { modViewSurfaces } from '../plugins/mod-views/web'
import { parseLocalPluginManifest } from '../lib/plugins/localManifest'
import { registerLocalPluginManifests } from '../lib/plugins/catalog'
import { setModViewService } from '../lib/plugins/modViews'
import { modAppStore, type ModApp } from '../lib/plugins/modApp'
import { useModAppHost } from '../lib/plugins/useModAppHost'
import type { WebPluginViewProps } from '../components/shell/pluginTypes'
import { useThreadedTranscript } from '../components/message-view/slices/ingestFileAttachments'
import { installPluginBlocks } from '../lib/plugins/blockContributionsHost'
import { applyPluginSettings, readPluginSettings, withPluginEnabled } from '../lib/plugins/enablement'
import type { IncrementalThreadingCache, ThreadedMessage } from '../lib/threading'
import type { SessionMessage } from '../lib/types'
import compactMemory from '../plugins/compact-memory-transcript/plugin.json'
const manifest = parseLocalPluginManifest(
  {
    id: 'browser-mod',
    appServices: ['data', 'navigation'],
    views: [
      { id: 'board', title: 'Board' },
      { id: 'meter', title: 'Meter', component: true },
    ],
  },
  new Set(),
).manifest!
const memoryManifest = parseLocalPluginManifest(compactMemory, new Set()).manifest!
registerLocalPluginManifests([manifest, memoryManifest])
installPluginBlocks()
const transcript: SessionMessage[] = [
  {
    type: 'user',
    uuid: 'memory-prompt',
    session_id: 'fixture',
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content:
        'Review the changes.\n\n<brumby_project_memory>\nProject memory notes.\n\n### Check the relevant smoke\nNote body.\n</brumby_project_memory>\n\n<brumby_corrections>\nPrior corrections.\n- Check both renderers.\n</brumby_corrections>',
    },
  },
]
function TranscriptFixture() {
  const previousThreading = useRef<IncrementalThreadingCache | null>(null)
  const threadedCache = useRef(new Map<string, ThreadedMessage>())
  const threaded = useThreadedTranscript(transcript, previousThreading, threadedCache)
  return (
    <section aria-label="Memory transcript">
      <label>
        <input
          type="checkbox"
          defaultChecked
          onChange={(event) => {
            applyPluginSettings(withPluginEnabled(readPluginSettings(), compactMemory.id, event.currentTarget.checked))
          }}
        />{' '}
        Compact memory cards
      </label>
      {threaded
        .flatMap((message) => message.blocks)
        .flatMap((block) =>
          block.type === 'plugin_block'
            ? [
                <div key={block.kind}>
                  <strong>{block.card.title}</strong>
                  {block.card.lines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                </div>,
              ]
            : [],
        )}
    </section>
  )
}
let release: (() => void) | undefined
function Meter({ app }: { app: ModApp }) {
  const snapshot = React.useSyncExternalStore(app.subscribe, app.getSnapshot, app.getSnapshot)
  const [count, setCount] = useState(0)
  ;(window as unknown as { savedApp: ModApp }).savedApp = app
  return (
    <div>
      <span>
        Meter {count} {snapshot.sessions[0]?.activity}
      </span>
      <button onClick={() => setCount((value) => value + 1)}>Increment</button>
      <button
        onClick={() => {
          void app.commands.run('git')
        }}
      >
        Git
      </button>
      <button
        onClick={() => {
          void app.openSession(snapshot.sessions[1].target)
        }}
      >
        Session
      </button>
    </div>
  )
}
setModViewService({
  list: () => manifest.localViews!.map((view) => ({ pluginId: manifest.id, viewId: view.id, title: view.title, component: view.component })),
  render: async () => ({
    title: 'Live board',
    blocks: [
      { type: 'text', text: modAppStore.getSnapshot().sessions[0]?.activity ?? 'unknown' },
      { type: 'button', label: 'Late action', action: 'late' },
    ],
  }),
  act: async () => {
    await new Promise<void>((resolve) => {
      release = resolve
    })
    return { appEffects: [{ type: 'command', id: 'git' }] }
  },
  loadComponent: async () => Meter,
})
const views = modViewSurfaces(manifest).views
const Board = views['browser-mod.board']!
const MeterView = views['browser-mod.meter']!
function Fixture() {
  const [filePath, setFilePath] = useState<string | undefined>()
  const [activity, setActivity] = useState<'running' | 'needs-input'>('running')
  const [selected, setSelected] = useState('claude@one:same')
  const [visible, setVisible] = useState(true)
  const [events, setEvents] = useState<string[]>([])
  const actions = useMemo(
    () => ({
      runCommand: (id: string) => {
        setEvents((current) => [...current, id])
        return true
      },
      openSession: (target: { providerInstanceId?: string }) => {
        setEvents((current) => [...current, target.providerInstanceId ?? 'missing'])
      },
    }),
    [],
  )
  const value = useMemo(
    () => ({
      renderer: 'web' as const,
      cwd: '/fixture',
      theme: 'dark',
      focused: true,
      focusedSurface: 'browser-mod.board',
      surfaces: [{ id: 'browser-mod.board', placement: 'window' }],
      selectedKey: selected,
      sessions: ['one', 'two'].map((providerInstanceId) => ({
        key: `claude@${providerInstanceId}:same`,
        title: providerInstanceId,
        cwd: '/fixture',
        activity,
        target: { provider: 'claude' as const, providerInstanceId, sessionId: 'same' },
      })),
    }),
    [activity, selected],
  )
  useModAppHost(value, actions)
  const props = {
    pluginId: manifest.id,
    surfaceId: 'browser-mod.board',
    instanceId: 'fixture',
    placement: 'window',
    target: { sessionKey: null, cwd: '/fixture' },
    services: {},
    useState: <T,>(_name: string, initial: T) => useState(initial),
    onDispose: () => () => {},
    close: () => setVisible(false),
  } as WebPluginViewProps
  return (
    <>
      <button onClick={() => setActivity('needs-input')}>Change activity</button>
      <button onClick={() => setSelected('claude@two:same')}>Retarget</button>
      <button onClick={() => release?.()}>Release</button>
      <button onClick={() => setVisible(false)}>Close views</button>
      <output>{events.join(',')}</output>
      <button onClick={() => setFilePath('/fixture/a.md')}>Show first file</button>
      <button onClick={() => setFilePath('/fixture/z.md')}>Show second file</button>
      {filePath ? (
        <div style={{ height: 500 }}>
          <FileViewer open cwd="/fixture" initialPath={filePath} variant="docked" canInsert={false} onOpenChange={() => {}} />
        </div>
      ) : null}
      {visible ? (
        <>
          <Board {...props} />
          <MeterView {...props} surfaceId="browser-mod.meter" />
        </>
      ) : null}
    </>
  )
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Fixture />
    <TranscriptFixture />
  </React.StrictMode>,
)
