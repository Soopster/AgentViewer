// The AHP sidecar (bin/brumby-ahp.ts), started by the first client that connects.
//
// It is a second runtime with the Coordinator loaded, and most web servers never have an AHP client.
// So the web server holds its port, and a connection starts it and is joined to it.
import { spawn, type ChildProcess } from 'node:child_process'
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net'
import { killProcessTree } from './processTree.mjs'

/** How bin/brumby.mjs says what to run. Removed once read: it is not for the agents this server starts. */
export const AHP_ON_DEMAND = 'BRUMBY_AHP_ON_DEMAND'
export type AhpSidecarCommand = { command: string; args: string[]; cwd: string; port: number }

const HOST = '127.0.0.1'
const START_TIMEOUT_MS = 15_000
type Running = { port: number; ready: Promise<void> }

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer().once('error', reject)
    probe.listen(0, HOST, () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => resolve(port))
    })
  })
}

function open(port: number): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, HOST, () => {
      socket.off('error', reject)
      resolve(socket)
    }).once('error', reject)
  })
}

export function serveAhpSidecar({ command, args, cwd, port }: AhpSidecarCommand): Server {
  let running: Promise<Running> | null = null
  let latest: ChildProcess | null = null

  const start = async (): Promise<Running> => {
    const own = await freePort()
    const child = spawn(command, [...args, '--ws', `${HOST}:${own}`], {
      cwd,
      stdio: ['ignore', 'inherit', 'inherit'],
      windowsHide: true,
      // The web server fires schedules; and should it be killed outright, the sidecar notices and leaves.
      env: { ...process.env, BRUMBY_SCHEDULES: '0', BRUMBY_PARENT_PID: String(process.pid) },
    })
    latest = child
    let gone = false
    const left = () => {
      gone = true
      running = null
      latest = null
    }
    child.once('error', left).once('exit', left)
    const ready = (async () => {
      for (const until = Date.now() + START_TIMEOUT_MS; !gone && Date.now() < until; await pause(50)) {
        const probe = await open(own).catch(() => null)
        if (probe) {
          probe.destroy()
          return
        }
      }
      if (!gone) killProcessTree(child, 'SIGTERM')
      throw new Error('the AHP sidecar did not start')
    })()
    return { port: own, ready }
  }

  const server = createServer({ pauseOnConnect: true }, async (client) => {
    client.on('error', () => client.destroy())
    try {
      running ??= start()
      const sidecar = await running
      await sidecar.ready
      const upstream = await open(sidecar.port)
      upstream.on('error', () => client.destroy())
      client.once('close', () => upstream.destroy())
      upstream.once('close', () => client.destroy())
      if (client.destroyed) {
        upstream.destroy()
        return
      }
      client.pipe(upstream).pipe(client)
    } catch (error) {
      running = null
      console.warn('[ahp]', error instanceof Error ? error.message : error)
      client.destroy()
    }
  })
  server.on('error', (error) => console.warn(`[ahp] port ${port} is not available:`, error.message))
  server.listen(port, HOST)
  // The web server decides how long the process lives.
  server.unref()
  process.once('exit', () => {
    if (latest) killProcessTree(latest, 'SIGTERM')
  })
  return server
}

export function startAhpSidecarOnDemand(): void {
  const wanted = process.env[AHP_ON_DEMAND]
  delete process.env[AHP_ON_DEMAND]
  if (wanted) serveAhpSidecar(JSON.parse(wanted) as AhpSidecarCommand)
}
