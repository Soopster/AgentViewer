/** @jsxImportSource @opentui/react */
// What each plugin surface costs while it is left open: commits, renders and CPU a second.
// Usage: surfacePerf.tsx <shard> <shards> [seconds]   SURFACES=a,b limits it. Run it in a scratch checkout.
process.env.INPUT_COUNT_RENDERS = '1'
import { installRenderCounts } from './renderCounts'
const counts = installRenderCounts()!
const [shard = 0, shards = 1, seconds = 5] = process.argv.slice(2).map(Number)
const { testRender, act } = await import('./testRender')
const { PLUGIN_MANIFESTS } = await import('../../lib/plugins/catalog')
const { modAppStore } = await import('../../lib/plugins/modApp')
const { default: App, readRootRenderCount } = await import('./App')
const only = process.env.SURFACES?.split(',')
type Command = { id: string; opens?: string; handler?: unknown }
const commands = PLUGIN_MANIFESTS.flatMap((plugin) => (plugin.commands ?? []) as readonly Command[])
const seen = new Set<string>()
const targets = commands
  .filter((command) => command.opens && !command.handler && !seen.has(command.opens) && seen.add(command.opens) && (!only || only.includes(command.opens)))
  .filter((_, index) => index % shards === shard)
const setup = await testRender(<App />, { width: 160, height: 48, kittyKeyboard: true })
const settle = async (ms: number) => {
  const until = Date.now() + ms
  while (Date.now() < until)
    await act(async () => {
      await setup.flush()
      await new Promise((resolve) => setTimeout(resolve, 16))
    })
}
await settle(5000)
const measure = async (label: string) => {
  counts.reset()
  counts.start()
  const cpu = process.cpuUsage(),
    root = readRootRenderCount(),
    from = performance.now()
  await settle(seconds * 1000)
  counts.stop()
  const used = process.cpuUsage(cpu),
    took = (performance.now() - from) / 1000
  const { commits, renders, self, wasted } = counts.totals()
  const top = renders
    .sort((a, b) => (self.get(b[0]) ?? 0) - (self.get(a[0]) ?? 0))
    .slice(0, 5)
    .map(([name, n]) => `${name}×${n}${wasted.has(name) ? `(${wasted.get(name)!.renders} idle)` : ''}`)
    .join(' ')
  console.log(
    `${label.padEnd(24)} ${(commits / took).toFixed(1).padStart(5)} commits/s  root ${readRootRenderCount() - root}  cpu ${Math.round((used.user + used.system) / 1000 / took)}ms/s  ${top}`,
  )
}
await measure('(nothing open)')
if (process.env.SURFACE_REPORT) {
  counts.report(1, 'run')
  process.exit(0)
}
for (const command of targets) {
  await act(async () => {
    modAppStore.host()?.runCommand(command.id)
  })
  await settle(2500)
  await measure(command.opens!)
  if (process.env.SURFACE_FRAME) console.log(setup.captureCharFrame())
  for (let i = 0; i < 3; i++) {
    await act(async () => {
      setup.mockInput.pressEscape()
    })
    await settle(120)
  }
  if (/quit|exit/i.test(setup.captureCharFrame())) {
    await act(async () => {
      setup.mockInput.pressKey('n')
    })
    await settle(200)
  }
}
process.exit(0)
