/** @jsxImportSource @opentui/react */
// Walking down the session list with every plugin's composer strip on: each session mounts them again, and
// none may ask the plugin process at every step (lib/plugins/backgroundRead.ts). A new strip is covered by being in the catalog.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { useState } from 'react'
import { act, testRender } from './testRender'

const repo = mkdtempSync(path.join(tmpdir(), 'plugin-browse-'))
process.chdir(repo)

// The worker every plugin service runs in, answering as one for a repository that uses no plugin.
const calls: string[] = []
const NOTHING = {
  root: repo,
  docs: 'docs',
  configured: false,
  initialized: false,
  version: '',
  plans: [],
  solutions: [],
  documents: [],
  skills: [],
  features: [],
  active: null,
  constitution: null,
  pipeline: null,
}
class PluginProcess {
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror = null
  postMessage({ id, service, method }: { id: number; service?: string; method?: string }) {
    if (!service) return
    calls.push(`${service}.${method}`)
    setTimeout(() => this.onmessage?.({ data: { id, value: NOTHING } }), 5)
  }
  terminate() {}
  ref() {}
  unref() {}
}
globalThis.Worker = PluginProcess as never

const { DARK_THEME } = await import('../theme')
const { PLUGIN_MANIFESTS } = await import('../../lib/plugins/catalog')
const { listComposerAccessories } = await import('../../lib/plugins/composerHost')
const { tuiComposerPlugins } = await import('./shell/composerPlugins')
const { tuiCompound } = await import('./shell/compoundService')
const { tuiSpecKit } = await import('./shell/specKitService')

const specs = listComposerAccessories('tui', PLUGIN_MANIFESTS)
assert.ok(specs.length >= 5, 'the composer strips were not listed')
const views = await Promise.all(specs.map(async (spec) => ({ spec, View: (await tuiComposerPlugins.load(spec.pluginId)).accessories[spec.id] as any })))
// Anything else a strip asks for answers with nothing.
const quiet: any = new Proxy(() => {}, { get: (_, name) => (name === 'then' ? undefined : quiet), apply: () => new Promise(() => {}) })
const services = Object.fromEntries(specs.flatMap((spec) => spec.services).map((id) => [id, quiet]))
Object.assign(services, { compound: tuiCompound, 'spec-kit': tuiSpecKit, commands: { run() {} }, composer: { sendDraft() {}, stageDraft() {} } })

let show: (next: { session: number; draft: string }) => void = () => {}
const signal = new AbortController().signal
function Composer() {
  const [{ session, draft }, set] = useState({ session: 0, draft: '' })
  show = set
  return (
    <box key={session} flexDirection="column">
      {views.map(({ spec, View }) => (
        <View
          key={spec.id}
          pluginId={spec.pluginId}
          accessoryId={spec.id}
          session={{ provider: 'claude', sessionId: `session-${session}` }}
          cwd={repo}
          draft={draft}
          disabled={false}
          visible
          signal={signal}
          openRequest={0}
          services={services}
          report={() => {}}
          registerKeys={() => {}}
          theme={DARK_THEME}
          width={100}
          viewportWidth={110}
          height={20}
          marginLeft={0}
          modalZIndex={1}
        />
      ))}
    </box>
  )
}
const t = await testRender(<Composer />, { width: 110, height: 40 })
const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
const most = (list: string[]) => Math.max(0, ...[...new Set(list)].map((name) => list.filter((call) => call === name).length))
const walk = async (from: number) => {
  for (let session = from; session < from + 15; session++) {
    act(() => show({ session, draft: '' }))
    await wait(100)
  }
}
try {
  await walk(1)
  assert.equal(calls.length, 0, 'a strip asked at a step nobody stopped at')
  await wait(600)
  assert.ok(calls.includes('compound.readCompound') && calls.includes('specKit.readSpecKit'), 'a strip reads once the selection stays')
  assert.equal(most(calls), 1, `one read each: ${calls}`)

  // This repository uses neither: the next walk may pause a little without waking the process.
  calls.length = 0
  await walk(20)
  await wait(700)
  assert.equal(calls.length, 0, 'a repository without the plugin was asked at a short stop')
  await wait(1200)
  assert.equal(most(calls), 1, 'but it is asked in the end')

  // Typing the plugin's command is asking for it.
  calls.length = 0
  act(() => show({ session: 34, draft: '/ce ' }))
  await wait(100)
  assert.ok(calls.includes('compound.readCompound'), 'a command typed reads at once')
} finally {
  t.renderer.destroy()
  rmSync(repo, { recursive: true, force: true })
}
console.log(`plugin browse smoke passed (${specs.length} strips, 30 steps)`)
process.exit(0)
