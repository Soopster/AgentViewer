// The AHP sidecar starts with its first client (lib/ahpSidecar.ts) and leaves with the web server.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createServer, type AddressInfo } from 'node:net'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
if (process.argv[2] === 'serve') {
  const { startAhpSidecarOnDemand, AHP_ON_DEMAND } = await import('../lib/ahpSidecar')
  startAhpSidecarOnDemand()
  assert.equal(process.env[AHP_ON_DEMAND], undefined, 'the agents this server starts would inherit the command')
  process.on('SIGTERM', () => process.exit(0))
  console.log('ready')
  setInterval(() => {}, 1000)
} else {
  const port = await new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo
      s.close(() => resolve(port))
    })
  })
  const scratch = mkdtempSync(path.join(tmpdir(), 'ahp-sidecar-'))
  const server = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      ...process.env,
      BRUMBY_COORD_HOME: scratch,
      BRUMBY_AHP_ON_DEMAND: JSON.stringify({ command: process.execPath, args: ['run', path.resolve('bin/brumby-ahp.ts')], cwd: scratch, port }),
    },
  })
  const children = () => {
    try {
      return execFileSync('pgrep', ['-P', String(server.pid)], { encoding: 'utf8' })
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(Number)
    } catch {
      return []
    }
  }
  try {
    await new Promise((resolve) => server.stdout.once('data', resolve))
    await pause(300)
    assert.deepEqual(children(), [], 'the sidecar runs with nobody connected')
    const ask = () =>
      new Promise<string>((resolve, reject) => {
        const socket = new WebSocket(`ws://127.0.0.1:${port}`)
        socket.onopen = () => socket.send('not json')
        socket.onmessage = (event) => {
          resolve(String(event.data))
          socket.close()
        }
        socket.onerror = () => reject(new Error('the sidecar port refused a client'))
      })
    // Clients that arrive while it starts share one.
    const replies = await Promise.all([ask(), ask(), ask()])
    for (const reply of replies) assert.match(reply, /-32700/)
    assert.equal(children().length, 1, 'more than one sidecar was started')
    const [first] = children()
    process.kill(first!, 'SIGKILL')
    await pause(300)
    assert.match(await ask(), /-32700/, 'a sidecar that died was not started again')
    const [second] = children()
    assert.notEqual(second, first)
    server.kill('SIGTERM')
    await pause(1500)
    assert.throws(() => process.kill(second!, 0), 'the sidecar outlived the web server')
  } finally {
    server.kill('SIGKILL')
  }
  console.log('ahp sidecar smoke passed')
  process.exit(0)
}
