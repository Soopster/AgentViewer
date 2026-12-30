import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const providers = {
  claude: ['@anthropic-ai/claude-agent-sdk'],
  codex: [],
  opencode: ['@opencode-ai/sdk'],
  copilot: ['@microsoft/copilot-sdk'],
  pi: ['@earendil-works/pi-coding-agent'],
  acp: ['@agentclientprotocol/sdk'],
  'claude-acp': ['@agentclientprotocol/sdk'],
  'codex-acp': ['@agentclientprotocol/sdk'],
  lmstudio: [],
}
// What a warm-up loads after the runtime: the Claude pool, and the Coordinator every provider's tools reach.
const warmModules = { claude: ['./lib/claudePool', './lib/agentCoordination'] }
// Packages an SDK brings with it. Every other package is refused, not only the other SDKs: TypeBox,
// two OpenCode clients and @pierre/diffs once loaded with every Claude turn (~27MB of footprint).
const support = {
  claude: ['zod'],
  opencode: ['@opencode/client', 'cross-spawn', 'which', 'isexe', 'path-key', 'shebang-command', 'shebang-regex'],
  copilot: ['vscode-jsonrpc', 'zod'],
  acp: ['zod'],
  'claude-acp': ['zod'],
  'codex-acp': ['zod'],
}
for (const [provider, allowed] of Object.entries(providers)) {
  // A fresh isolate is essential: another provider's preceding import must
  // never hide an eager SDK dependency in this provider's module graph.
  const script = `
    import assert from 'node:assert/strict'
    const loaded = () => [...new Set(Object.keys(require.cache).map(file => file.replaceAll('\\\\', '/').split('/node_modules/')).filter(parts => parts.length > 1).map(parts => parts.at(-1).match(/^(@[^/]+\\/)?[^/]+/)[0]))]
    await import('./lib/sessionBackend')
    assert.deepEqual(loaded(), [], 'the core facade must load no package')
    const { getProviderRuntime } = await import('./lib/extensions/providers/registry')
    const runtime = await getProviderRuntime(${JSON.stringify(provider)})
    assert.equal(typeof runtime.createSession, 'function')
    assert.equal(typeof runtime.streamTurn, 'function')
    for (const file of ${JSON.stringify(warmModules[provider] ?? ['./lib/agentCoordination'])}) await import(file)
    for (const pkg of loaded()) assert.ok(${JSON.stringify([...allowed, ...(support[provider] ?? [])])}.includes(pkg), 'unexpected package in ${provider}: ' + pkg)
    console.log(JSON.stringify({ provider: ${JSON.stringify(provider)}, loadedSdkPackages: loaded() }))
    process.exit(0)
  `
  const result = spawnSync('bun', ['-e', script], {
    cwd: root,
    env: { ...process.env, BRUMBY_PLUGIN_SETTINGS: path.join(root, 'node_modules', '.no-plugin-settings.json') },
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 1024 * 1024,
  })
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.error) throw result.error
  assert.equal(result.status, 0, `${provider} runtime boundary failed`)
}
console.log('Provider runtime SDK boundaries passed in nine cold isolates')
