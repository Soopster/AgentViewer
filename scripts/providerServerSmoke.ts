// Pins lib/providerServer.ts: a server started for a provider ends with whatever started it, however
// that ended, and one that was only read from is stopped when nobody has asked for a while.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { killProcessTree } from '../lib/processTree.mjs'
import { createServerIdle, spawnOwnedServer, watchedFetch } from '../lib/providerServer'

const dir = mkdtempSync(path.join(tmpdir(), 'brumby-provider-server-'))
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const until = async (check: () => boolean, what: string) => {
  for (let i = 0; i < 100; i++) {
    if (check()) return
    await wait(50)
  }
  assert.fail(what)
}
const pidIn = async (file: string) => {
  await until(() => existsSync(file) && readFileSync(file, 'utf8').trim() !== '', `${path.basename(file)} did not start`)
  return Number(readFileSync(file, 'utf8'))
}
const pids: number[] = []
try {
  if (process.platform !== 'win32') {
    // Its output and exit code reach the owner, and stopping it stops the server.
    const talk = spawnOwnedServer('/bin/sh', ['-c', 'echo "listening on $1"; echo oops >&2; exit 7', 'x', 'a b'], process.env)
    let said = ''
    talk.stdout!.on('data', (chunk) => {
      said += chunk
    })
    talk.stderr!.on('data', (chunk) => {
      said += chunk
    })
    assert.equal(await new Promise((resolve) => talk.once('close', resolve)), 7)
    assert.match(said, /listening on a b/)
    assert.match(said, /oops/)

    const file = path.join(dir, 'stopped')
    const child = spawnOwnedServer('/bin/sh', ['-c', `echo $$ > ${file}; exec sleep 60`], process.env)
    const server = await pidIn(file)
    pids.push(server)
    killProcessTree(child, 'SIGTERM')
    await until(() => !alive(server), 'a stopped server kept running')

    // The owner is killed, or is a Worker that is terminated: neither runs an exit handler.
    for (const how of ['killed', 'terminated']) {
      const pidFile = path.join(dir, how)
      const owner = path.join(dir, `${how}.ts`)
      const start =
        `import { spawnOwnedServer } from ${JSON.stringify(path.resolve('lib/providerServer.ts'))}\n` +
        `spawnOwnedServer('/bin/sh', ['-c', ${JSON.stringify(`echo $$ > ${pidFile}; exec sleep 60`)}], process.env)\nsetInterval(() => {}, 1000)\n`
      writeFileSync(owner, start)
      const main = path.join(dir, `${how}-main.ts`)
      writeFileSync(main, `const w = new Worker(${JSON.stringify(owner)})\nprocess.stdin.once('data', () => w.terminate())\nsetInterval(() => {}, 1000)\n`)
      const host = spawn(process.execPath, [how === 'killed' ? owner : main], { stdio: ['pipe', 'ignore', 'inherit'] })
      pids.push(host.pid!)
      const pid = await pidIn(pidFile)
      pids.push(pid)
      await wait(200)
      assert(alive(pid), 'the server ended before its owner did')
      if (how === 'killed') host.kill('SIGKILL')
      else host.stdin!.write('x')
      await until(() => !alive(pid), `a server outlived an owner that was ${how}`)
      host.kill('SIGKILL')
    }
  }

  const web = createServer((request, response) => {
    if (request.url === '/events') {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write('data: 1\n\n')
      return
    }
    response.end('ok')
  }).listen(0, '127.0.0.1')
  await new Promise((resolve) => web.once('listening', resolve))
  const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}`
  let stops = 0
  const reads = createServerIdle(() => {
    stops++
  }, 120)
  const read = watchedFetch(reads)
  assert.equal(await (await read(url)).text(), 'ok')
  await wait(60)
  await read(url)
  await wait(80)
  assert.equal(stops, 0, 'a request did not start the wait again')
  await wait(100)
  assert.equal(stops, 1, 'a server nobody asks was kept')
  const events = await read(`${url}/events`)
  const reader = events.body!.getReader()
  assert.match(new TextDecoder().decode((await reader.read()).value), /data: 1/)
  await wait(200)
  assert.equal(stops, 1, 'a server was stopped under a reader of its events')
  await reader.cancel()
  await wait(200)
  assert.equal(stops, 2, 'a closed event stream still counted as open')
  await read(url, { method: 'POST' })
  await wait(200)
  assert.equal(stops, 2, 'a server that was given work was stopped')
  web.closeAllConnections()
  web.close()
  console.log('provider servers end with their owner, and when nobody asks')
} finally {
  for (const pid of pids) if (alive(pid)) process.kill(pid, 'SIGKILL')
  rmSync(dir, { recursive: true, force: true })
}
process.exit(0)
