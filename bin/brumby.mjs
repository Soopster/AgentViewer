#!/usr/bin/env node

import { killProcessTree } from '../lib/processTree.mjs'
import { spawn, spawnSync } from 'node:child_process'
import { accessSync, constants as fsConstants, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CALLER_PROVIDER_ENV, callerAgentProvider, scrubInheritedAgentIdentity } from '../lib/inheritedIdentityEnv.mjs'
import { withTuiAllocatorEnv } from '../lib/tuiAllocatorEnv.mjs'
import { noteBundleUse, tuiCommand, tuiEngineEnv, tuiEntrypoint, workingEngineEnv } from './tui-bundle.mjs'
import { webProgram } from './web-program.mjs'

// Mirrors COORD_CLI_VERBS in brumby-coord-cli.mjs (coordCliSmoke pins it):
// importing that module here would load the tool contract on every launch.
const COORD_CLI_VERBS = ['run', 'join', 'runs', 'whoami', 'status', 'delegate', 'send', 'inbox', 'wait', 'tools', 'call']
// Mirrors SESSION_CLI_VERBS in brumby-session-cli.mjs (sessionCliSmoke pins it).
// Mirrors TERMINAL_CLI_VERBS in brumby-terminal-cli.mjs (terminalControlSmoke pins it).
const TERMINAL_CLI_VERBS = ['list', 'read', 'send', 'keys', 'run', 'wait', 'windows', 'window']
const SESSION_CLI_VERBS = [
  'list',
  'get',
  'read',
  'prompt',
  'wait',
  'interrupt',
  'report',
  'explain',
  'search',
  'tool-calls',
  'usage',
  'compactions',
  'commits',
  'watch',
  'label',
  'parent',
]
// Mirrors SCHEDULE_CLI_VERBS in brumby-schedule-cli.mjs (scheduleCliSmoke pins it).
const SCHEDULE_CLI_VERBS = ['list', 'add', 'rm', 'run', 'pause', 'resume']

// Brumby is not the agent session it was launched from, and nothing it
// spawns is either — see lib/inheritedIdentityEnv.mjs.
// Recorded first: scrubbing removes the markers `coord run`/`join` would read.
const callerProvider = callerAgentProvider()
// The MCP bridge needs Claude Code's project directory; it decides for itself
// whether to trust it (see bridgeCwd there).
const inheritedProjectDir = process.env.CLAUDE_PROJECT_DIR
scrubInheritedAgentIdentity()

// A coordinated agent is told to read the coordinate-agents skill, and the
// checkout it works in is almost never this repository. Every mode launched
// from here inherits where the shipped copy lives.
process.env.BRUMBY_PSTACK_DIR ||= fileURLToPath(new URL('../plugins/pstack', import.meta.url))
process.env.BRUMBY_MATT_SKILLS_DIR ||= fileURLToPath(new URL('../plugins/matt-skills', import.meta.url))
process.env.BRUMBY_SPEC_KIT_DIR ||= fileURLToPath(new URL('../plugins/spec-kit', import.meta.url))
process.env.BRUMBY_CE_DIR ||= fileURLToPath(new URL('../plugins/compound-engineering', import.meta.url))
// How an agent's shell reaches this copy's CLI (Beads priming names it).
process.env.BRUMBY_BIN ||= fileURLToPath(import.meta.url)
process.env.BRUMBY_COORD_SKILL_PATH ||= fileURLToPath(new URL('../.agents/skills/coordinate-agents/SKILL.md', import.meta.url))

const args = process.argv.slice(2)
const command = args[0]

function parseArgs(rawArgs) {
  const forwarded = []
  let port
  let legacy = false
  let attach
  let identity
  let ahpPort
  let noAhp = false
  let production = false
  let host
  let scope
  let app = false

  for (let i = 0; i < rawArgs.length; i += 1) {
    const arg = rawArgs[i]

    if (arg === '--legacy' || arg === '-l') {
      legacy = true
      continue
    }

    if (arg === '--no-ahp') {
      noAhp = true
      continue
    }

    if (arg === '--production') {
      production = true
      continue
    }

    if (arg === '--ahp-port') {
      const next = rawArgs[i + 1]
      if (next && !next.startsWith('-')) {
        ahpPort = next
        i += 1
        continue
      }
    }

    if (arg.startsWith('--ahp-port=')) {
      ahpPort = arg.slice('--ahp-port='.length)
      continue
    }

    if (arg === '--port' || arg === '-p') {
      const next = rawArgs[i + 1]
      if (next && !next.startsWith('-')) {
        port = next
        i += 1
        continue
      }
    }

    if (arg.startsWith('--port=')) {
      port = arg.slice('--port='.length)
      continue
    }

    if (arg.startsWith('-p=')) {
      port = arg.slice('-p='.length)
      continue
    }

    if (arg === '--attach' || arg === '-a') {
      const next = rawArgs[i + 1]
      if (next && !next.startsWith('-')) {
        attach = next
        i += 1
        continue
      }
    }

    if (arg.startsWith('--attach=')) {
      attach = arg.slice('--attach='.length)
      continue
    }

    if (arg === '--identity') {
      const next = rawArgs[i + 1]
      if (next && !next.startsWith('-')) {
        identity = next
        i += 1
        continue
      }
    }

    if (arg.startsWith('--identity=')) {
      identity = arg.slice('--identity='.length)
      continue
    }

    if (arg === '--host') {
      const next = rawArgs[i + 1]
      if (next && !next.startsWith('-')) {
        host = next
        i += 1
        continue
      }
    }

    if (arg.startsWith('--host=')) {
      host = arg.slice('--host='.length)
      continue
    }

    if (arg === '--app') {
      app = true
      continue
    }
    if (arg === '--scope') {
      const next = rawArgs[i + 1]
      if (next && !next.startsWith('-')) {
        scope = next
        i += 1
        continue
      }
    }

    if (arg.startsWith('--scope=')) {
      scope = arg.slice('--scope='.length)
      continue
    }

    forwarded.push(arg)
  }

  return { forwarded, port, legacy, attach, identity, ahpPort, noAhp, production, host, scope, app }
}

// HTTPS terminators such as Tailscale Serve connect over loopback.
function resolveWebHostname(override) {
  return override || '127.0.0.1'
}

function normalizeAttachUrl(attach) {
  if (!attach) return undefined
  // Bare host:port or port-only shorthands are common; default the scheme.
  if (/^\d+$/.test(attach)) return `http://127.0.0.1:${attach}`
  if (!/^https?:\/\//.test(attach)) return `http://${attach}`
  return attach
}

function printUsage() {
  console.log(`Usage: npx @soopster/brumby [web] [options]

Modes:
  (default)  Launch the OpenTUI terminal app via Bun
  web        Launch the Next.js web app
  pair       Mint a pairing code for a phone against a running web daemon
  machines   List, add or remove other machines whose teams the TUI shows
  review     Inspect and annotate live code reviews (read/apply)
  project    Coordinator conversations and the threads they hand work to
  beads      Dependency-aware issues for this repository: ready, claim, close, graph
  why        The sessions and prompts behind a file's lines or a commit
  import     Import a Claude.ai or ChatGPT data export
  friction   Recurring friction, and filing it as GitHub issues
  semantic   Search sessions by meaning (your embeddings endpoint)
  trash      Trashed sessions: list, restore, empty
  prune      Move sessions matching filters to the trash
  projects   Report folders under one project name
  usage-import  Billed usage from Cursor or an xAI export
  recall     Lessons extracted from past sessions
  images     Search the text inside session images
  sync       One archive across machines, through a shared folder
  replica    Push session rows to PostgreSQL or ClickHouse
  find       Filter sessions (min:3 status:unclean label:k=v -single)
  raw        Export or upload a Claude session's own entries
  db         Database sizes, integrity check and compaction
  capture    Exact usage of one non-interactive agent run
  agent      Set Claude Code and Codex up to search past conversations (agent setup)
  pricing    Your own per-million-token prices for models the built-in list lacks
  automated  Your own first-prompt patterns for automated sessions
  git-hook   Tag commits made by an agent with an Agent-Session trailer
  report     Usage & costs, dashboard, activity, quality, session health, edits, secrets, export, data (everything), refresh
  graph      Code Graph of this repository: sync, explore, search, callers, callees, impact
  ce         Compound Engineering helpers its skills call (ce help)
  advisor    Ask the Advisor model for a second opinion from a shell: ask, config, stats
  mcp        Run the Claude/Codex stdio MCP bridge
  ahp        Run the published AHP JSON-RPC host over stdio, TCP, or WebSocket
  acp        Run an ACP (agentclientprotocol.com) Agent over stdio
  terminal   Drive the running TUI's terminals and windows: list, read, send, keys, run, wait, windows, window
  mods       Create, configure, reload, check, test, install, update, rollback or inspect mods
  app status Inspect running Web and OpenTUI instances
  session    Script ordinary chats: list, get, read, prompt --wait, wait --until, interrupt, report, explain
  coord worker  Run an autonomous bounded multi-provider Coordinator worker
  coord doctor  Diagnose daemon, CLI, identity, protocol, and worker health
  coord workers List persistent Coordinator worker registrations
  coord restart Restart a registered worker by name, id, or identity file
  coord logs    Read or follow a registered worker log

Options:
  -l, --legacy         Launch the legacy Ink terminal app
  -p, --port <port>    Use a custom port in web mode
  --ahp-port <port>    AHP WebSocket port in web mode (default: web port + 1)
  --no-ahp             Disable the default AHP Coordinator sidecar
  --production         Run a built Next.js app with \`next start\`
  --host <address>     Bind address in web mode (default: 127.0.0.1)
  --scope <scope>      Pairing scope for \`pair\`: full (default) or read-only
  --app                Make \`pair\`'s code open the phone app instead of a browser
  --daemon             Host the work in a background daemon (started if needed) and
                       attach to it, so turns and teammates outlive this window.
                       \`brumby daemon [status|start|stop]\` manages it.
  -a, --attach <url>   Connect the TUI or MCP bridge to an \`brumby web\` daemon
                       (e.g. --attach 3000 or --attach http://127.0.0.1:3000).
                       Turns run in the daemon and survive TUI restarts.
  --no-mouse           Leave the mouse to the terminal, so its native selection
                       works (tmux, SSH). Keyboard scrolling still works.
                       Env: BRUMBY_DISABLE_MOUSE=1
  Rendering pace:      60 FPS on Windows, 120 elsewhere; tune with
                       BRUMBY_TUI_MAX_FPS=10..240 (default is on-demand).
  --full-repaint       Repaint every cell each frame instead of only changed ones,
                       for terminals that leave stale fragments (Windows
                       Terminal / ConPTY). Increases output volume.
                       Env: BRUMBY_FULL_REPAINT=1

Pairing a phone:
  brumby pair                       # against a daemon on port 3000
  brumby lsp [--url <url|port>]     # agent blame as a language server for any editor
  brumby lsp install <code|cursor|windsurf>  # the Agent blame extension for a VS Code-family editor
  brumby pair --attach 4000 --scope read-only
  brumby chrome setup               # sync Claude.ai and ChatGPT conversations from Chrome

Watching another machine's teams (the Coordinator rail lists them):
  brumby pair --scope read-only     # on the other machine; copy the URL
  brumby machines add build-box '<pairing url>'
  brumby machines                   # list
  brumby machines remove build-box

CLI MCP:
  claude mcp add brumby -- npx -y @soopster/brumby mcp --attach 3000
  codex mcp add brumby --env BRUMBY_ATTACH=http://127.0.0.1:3000 -- npx -y @soopster/brumby mcp

AHP host:
  brumby ahp
  brumby ahp --listen 127.0.0.1:8765
  brumby ahp --ws 127.0.0.1:8765

ACP agent (for Zed and other ACP clients — one process per provider):
  brumby acp
  brumby acp --provider codex

Autonomous Coordinator:
  brumby coord worker --start "goal" --playbook <name> --name lead --provider codex --max-agents 4 --attach 3000
  brumby coord worker --join <run-id> --name claude-1 --provider claude --attach 3000 --detach
  brumby coord doctor --json --attach 3000
  brumby coord workers --json
`)
}

function forwardSignals(child) {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      killProcessTree(child, signal)
    })
  }
}

function trackExit(child) {
  child.on('exit', (code, signal) => {
    process.exitCode = code ?? (signal ? 1 : 0)
  })
}

function getCaseInsensitiveEnvValue(name) {
  const target = name.toLowerCase()
  for (const key of Object.keys(process.env)) {
    if (key.toLowerCase() === target) {
      const value = process.env[key]
      if (value) return value
    }
  }
  return undefined
}

function getPathEntries() {
  const rawPaths = []
  const seen = new Set()

  for (const key of Object.keys(process.env)) {
    if (key.toLowerCase() === 'path') {
      const value = process.env[key]
      if (value) {
        for (const entry of value.split(path.delimiter)) {
          if (entry && !seen.has(entry)) {
            seen.add(entry)
            rawPaths.push(entry)
          }
        }
      }
    }
  }

  return rawPaths
}

function candidateExecutables(name) {
  if (process.platform !== 'win32') return [name]

  const pathext = (getCaseInsensitiveEnvValue('PATHEXT') ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)

  const candidates = [name]
  for (const ext of pathext) {
    candidates.push(`${name}${ext.toLowerCase()}`)
    candidates.push(`${name}${ext.toUpperCase()}`)
  }

  return candidates
}

function resolveExecutable(name, extraCandidates = []) {
  const directPath = getCaseInsensitiveEnvValue(`${name.toUpperCase()}_PATH`)
  if (directPath) {
    try {
      accessSync(directPath, fsConstants.F_OK)
      if (statSync(directPath).isFile()) {
        return directPath
      }
    } catch {
      // Fall through to PATH lookup.
    }
  }

  const searchPaths = getPathEntries()
  const candidates = [...candidateExecutables(name), ...extraCandidates]

  for (const basePath of searchPaths) {
    for (const candidate of candidates) {
      const resolvedPath = path.isAbsolute(candidate) ? candidate : path.join(basePath, candidate)
      try {
        accessSync(resolvedPath, fsConstants.F_OK)
        if (statSync(resolvedPath).isFile()) {
          return resolvedPath
        }
      } catch {
        // Keep searching.
      }
    }
  }

  return undefined
}

function resolveBunLauncher() {
  if (process.platform !== 'win32') {
    return { command: resolveExecutable('bun') ?? 'bun', args: [] }
  }

  const bunExecutable = resolveExecutable('bun')
  if (bunExecutable) {
    return { command: bunExecutable, args: [] }
  }

  const bunScript = resolveExecutable('bun', ['bun.ps1'])
  if (bunScript && bunScript.toLowerCase().endsWith('.ps1')) {
    const shell = resolveExecutable('pwsh', ['pwsh.exe']) ?? resolveExecutable('powershell', ['powershell.exe'])
    if (shell) {
      return {
        command: shell,
        args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', bunScript],
      }
    }
  }

  return { command: undefined, args: [] }
}

/**
 * Turns this process into another program. Waiting on it as a child kept a second runtime in memory
 * for as long as it ran. Returns where that is not possible, and the caller spawns instead.
 */
function become(command, commandArgs, env) {
  if (process.platform === 'win32' || typeof process.execve !== 'function' || !path.isAbsolute(command)) return
  // Node says execve is experimental, on the terminal the TUI is about to draw on.
  process.removeAllListeners('warning')
  try {
    process.execve(command, [command, ...commandArgs], Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined)))
  } catch {
    /* Spawned instead. */
  }
}

/** What to say when this Bun cannot run the web server, which reads its databases through `node:sqlite`. */
function oldWebBun({ command, args }) {
  const { stdout } = spawnSync(command, [...args, '--version'], { encoding: 'utf8', timeout: 10_000 })
  const [major, minor] = (stdout ?? '').trim().split('.').map(Number)
  return major > 1 || (major === 1 && minor >= 5)
    ? undefined
    : `The web app needs Bun 1.5 or later, and this is ${stdout?.trim() || 'not one that runs'}. Run: bun upgrade`
}

function failMissingBun() {
  console.error('Brumby runs on Bun, which is not on PATH. Install it from https://bun.sh, then try again.')
  if (process.platform === 'win32') {
    console.error(
      'If Bun is already installed, make sure the terminal session inherited the updated PATH and that either `bun.exe` or a PowerShell shim like `bun.ps1` is reachable.',
    )
  }
  process.exitCode = 1
}

// `brumby pair` — the headless path to adding a device. A daemon started
// with `brumby web` has no window to open the settings popover in, so
// this mints a pairing code over its own HTTP API and prints the URL plus a
// scannable QR right in the terminal.
// The credential a machine hands back is never printed: it is a device
// session, and the other machine is where it can be revoked.
async function runMachinesCommand(rawArgs) {
  const { addMachine, readMachines, removeMachine } = await import('../lib/machines.mjs')
  const [action = 'list', name, pairingUrl] = rawArgs
  try {
    if (action === 'list') {
      const machines = readMachines()
      if (machines.length === 0)
        console.log('No machines added. On the other machine run `brumby pair --scope read-only`, then `brumby machines add <name> <url>`.')
      for (const machine of machines) console.log(`${machine.name}  ${machine.baseUrl}  ${machine.scope}  added ${machine.addedAt}`)
    } else if (action === 'add') {
      if (!name || !pairingUrl) throw new Error('Usage: brumby machines add <name> <pairing url>')
      const added = await addMachine({ name, pairingUrl })
      console.log(`Added ${added.name} (${added.baseUrl}, ${added.scope}). Its teams appear in the TUI's Coordinator rail.`)
      if (added.scope === 'full') console.log('Note: this pairing is full scope; the rail only reads, so `--scope read-only` would have been enough.')
    } else if (action === 'remove') {
      if (!name) throw new Error('Usage: brumby machines remove <name>')
      console.log(removeMachine(name) ? `Removed ${name}. Revoke its device on that machine to invalidate the credential.` : `No machine named ${name}.`)
    } else {
      throw new Error('Usage: brumby machines [list | add <name> <pairing url> | remove <name>]')
    }
  } catch (error) {
    console.error(error?.message ?? String(error))
    process.exitCode = 1
  }
}

async function runPairCommand(rawArgs) {
  const { attach, scope, port, app } = parseArgs(rawArgs)
  const base = normalizeAttachUrl(attach || port || process.env.BRUMBY_ATTACH || '3000')
  const { allowsCredentials } = await import('../lib/secureTransport.mjs')
  if (!allowsCredentials(base)) {
    console.error('Remote pairing requires HTTPS')
    process.exitCode = 1
    return
  }
  const requestedScope = scope === 'read-only' || scope === 'full' ? scope : 'full'

  let state
  try {
    const response = await fetch(new URL('/api/remote-access', base), {
      redirect: 'error',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'pair', scope: requestedScope }),
    })
    if (!response.ok) {
      console.error(`Pairing failed: ${response.status} ${response.statusText}`)
      console.error(`Is an \`brumby web\` daemon running at ${base}?`)
      process.exitCode = 1
      return
    }
    state = await response.json()
  } catch (error) {
    console.error(`Could not reach Brumby at ${base}: ${error?.message ?? error}`)
    console.error('Start one with `brumby web`, or point at it with --attach <url|port>.')
    process.exitCode = 1
    return
  }

  if (!state?.pairing?.token) {
    console.error('The daemon did not return a pairing code.')
    process.exitCode = 1
    return
  }

  const endpoints = Array.isArray(state.endpoints) ? state.endpoints.filter((entry) => entry.https) : []
  const chosen = endpoints.find((entry) => entry.id === state.defaultId) ?? endpoints[0]
  if (!chosen) {
    console.error('Remote pairing requires HTTPS. Enable Tailscale Serve or configure BRUMBY_REMOTE_ORIGIN.')
    process.exitCode = 1
    return
  }

  const origin = `https://${chosen.host}`
  // The code rides in the fragment so it never reaches the server; see
  // app/pair/page.tsx.
  const pageUrl = `${origin}/pair#token=${encodeURIComponent(state.pairing.token)}`
  const url = app ? `brumby://pair?url=${encodeURIComponent(pageUrl)}` : pageUrl
  const expiresIn = Math.max(0, Math.round((Date.parse(state.pairing.expiresAt) - Date.now()) / 1000))

  try {
    const { default: qrcode } = await import('qrcode')
    console.log(await qrcode.toString(url, { type: 'terminal', small: true }))
  } catch {
    // No qrcode module (a pruned install) — the URL alone is still usable.
  }

  console.log(url)
  console.log('')
  console.log(`Scope:   ${state.pairing.scope}`)
  console.log(`Expires: in ${Math.floor(expiresIn / 60)}m ${expiresIn % 60}s, single use`)
  if (endpoints.length > 1) {
    console.log('')
    console.log('Other addresses this machine answers on:')
    for (const entry of endpoints) {
      if (entry.id === chosen.id) continue
      const other = `https://${entry.host}`
      console.log(`  ${other}  (${entry.label})`)
    }
  }
}

if (command === '-h' || command === '--help' || command === 'help') {
  printUsage()
  process.exitCode = 0
} else if (command === 'pair') {
  await runPairCommand(args.slice(1))
} else if (command === 'daemon') {
  const { port } = parseArgs(args.slice(2))
  const daemonPort = Number(port || process.env.PORT || 3000)
  const action = args[1] && !args[1].startsWith('-') ? args[1] : 'status'
  const daemon = await import('./brumby-daemon.mjs')
  try {
    if (action === 'start') {
      const result = await daemon.ensureDaemon({ port: daemonPort, onWait: () => console.error(`Starting the brumby daemon on port ${daemonPort}…`) })
      console.log(`${result.started ? 'Started' : 'Already running'}: ${result.url}${result.version ? ` (v${result.version})` : ''}`)
    } else if (action === 'stop') {
      const result = await daemon.stopDaemon(daemonPort)
      console.log(
        result.stopped
          ? `Stopped the daemon on port ${daemonPort} (pid ${result.pid}).`
          : result.reason === 'not-managed'
            ? `A daemon is answering on port ${daemonPort}, but \`brumby daemon start\` did not start it; stop it where it was started.`
            : `No daemon is running on port ${daemonPort}.`,
      )
      if (!result.stopped && result.reason === 'not-managed') process.exitCode = 1
    } else if (action === 'status') {
      const status = await daemon.daemonStatus(daemonPort)
      if (args.includes('--json')) console.log(JSON.stringify(status))
      else
        console.log(
          status.state === 'running'
            ? `Running on port ${daemonPort}${status.version ? ` (v${status.version})` : ''}${status.managed ? `, pid ${status.pid}, log ${status.log}` : ', started by hand'}`
            : status.state === 'absent'
              ? `No daemon on port ${daemonPort}. Start one with \`brumby daemon start\`.`
              : `Port ${daemonPort} is in use by something that is not a brumby daemon.`,
        )
      if (status.state !== 'running') process.exitCode = 1
    } else {
      throw new Error('Usage: brumby daemon [status | start | stop] [--port <n>] [--json]')
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
} else if (command === 'machines') {
  await runMachinesCommand(args.slice(1))
} else if (command === 'review') {
  const entrypoint = fileURLToPath(new URL('./brumby-review.ts', import.meta.url))
  const child = spawn(process.execPath, ['--import', 'tsx', entrypoint, ...args.slice(1)], { stdio: 'inherit', env: process.env })
  child.on('error', (error) => {
    throw error
  })
  forwardSignals(child)
  trackExit(child)
} else if (command === 'mcp') {
  const { attach, identity } = parseArgs(args.slice(1))
  const entrypoint = fileURLToPath(new URL('./brumby-mcp.mjs', import.meta.url))
  const attachUrl = normalizeAttachUrl(attach)
  const child = spawn(process.execPath, [entrypoint], {
    stdio: 'inherit',
    env: {
      ...process.env,
      ...(attachUrl ? { BRUMBY_ATTACH: attachUrl } : {}),
      ...(identity ? { BRUMBY_COORD_IDENTITY_FILE: path.resolve(identity) } : {}),
      ...(inheritedProjectDir ? { CLAUDE_PROJECT_DIR: inheritedProjectDir } : {}),
    },
  })

  child.on('error', (error) => {
    throw error
  })

  forwardSignals(child)
  trackExit(child)
} else if (command === 'ahp') {
  const entrypoint = fileURLToPath(new URL('./brumby-ahp.ts', import.meta.url))
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) {
    failMissingBun()
  } else {
    const child = spawn(bunLauncher.command, [...bunLauncher.args, 'run', entrypoint, ...args.slice(1)], {
      stdio: 'inherit',
    })
    child.on('error', (error) => {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        failMissingBun()
        return
      }
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'acp') {
  const entrypoint = fileURLToPath(new URL('./brumby-acp.ts', import.meta.url))
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) {
    failMissingBun()
  } else {
    const child = spawn(bunLauncher.command, [...bunLauncher.args, 'run', entrypoint, ...args.slice(1)], {
      stdio: 'inherit',
    })
    child.on('error', (error) => {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        failMissingBun()
        return
      }
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'coord' && args[1] === 'worker') {
  const entrypoint = fileURLToPath(new URL('./brumby-coord-worker.mjs', import.meta.url))
  const child = spawn(process.execPath, [entrypoint, ...args.slice(2)], { stdio: 'inherit' })
  child.on('error', (error) => {
    throw error
  })
  forwardSignals(child)
  trackExit(child)
} else if (command === 'coord' && ['doctor', 'workers', 'restart', 'logs'].includes(args[1])) {
  const entrypoint = fileURLToPath(new URL('./brumby-coord-admin.mjs', import.meta.url))
  const child = spawn(process.execPath, [entrypoint, ...args.slice(1)], { stdio: 'inherit' })
  child.on('error', (error) => {
    throw error
  })
  forwardSignals(child)
  trackExit(child)
} else if (command === 'coord' && COORD_CLI_VERBS.includes(args[1])) {
  const entrypoint = fileURLToPath(new URL('./brumby-coord-cli.mjs', import.meta.url))
  const child = spawn(process.execPath, [entrypoint, ...args.slice(1)], {
    stdio: 'inherit',
    env: callerProvider ? { ...process.env, [CALLER_PROVIDER_ENV]: callerProvider } : process.env,
  })
  child.on('error', (error) => {
    throw error
  })
  forwardSignals(child)
  trackExit(child)
} else if (command === 'mods' && ['inspect', 'install', 'update', 'remove', 'rollback', 'list'].includes(args[1])) {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const child = spawn(
      bunLauncher.command,
      [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-mod-packages.ts', import.meta.url)), ...args.slice(1)],
      { stdio: 'inherit' },
    )
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'ce') {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const child = spawn(bunLauncher.command, [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-ce.ts', import.meta.url)), ...args.slice(1)], {
      stdio: 'inherit',
    })
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'advisor') {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const child = spawn(bunLauncher.command, [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-advisor.ts', import.meta.url)), ...args.slice(1)], {
      stdio: 'inherit',
    })
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'beads') {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const child = spawn(bunLauncher.command, [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-beads.ts', import.meta.url)), ...args.slice(1)], {
      stdio: 'inherit',
    })
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'project') {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const child = spawn(bunLauncher.command, [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-project.ts', import.meta.url)), ...args.slice(1)], {
      stdio: 'inherit',
    })
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'chrome') {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const child = spawn(bunLauncher.command, [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-chrome.ts', import.meta.url)), ...args.slice(1)], {
      stdio: 'inherit',
    })
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'report') {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const reportArgs = [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-report.ts', import.meta.url)), ...args.slice(1)]
    become(bunLauncher.command, reportArgs, process.env)
    const child = spawn(bunLauncher.command, reportArgs, { stdio: 'inherit' })
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (
  [
    'import',
    'friction',
    'semantic',
    'trash',
    'prune',
    'projects',
    'usage-import',
    'raw',
    'find',
    'recall',
    'images',
    'sync',
    'replica',
    'db',
    'capture',
    'automated',
    'agent',
    'pricing',
  ].includes(command)
) {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const child = spawn(bunLauncher.command, [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-tools.ts', import.meta.url)), ...args], {
      stdio: 'inherit',
    })
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'why') {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const child = spawn(bunLauncher.command, [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-why.ts', import.meta.url)), ...args.slice(1)], {
      stdio: 'inherit',
      env: { ...process.env, BRUMBY_CALLER_CWD: process.env.BRUMBY_CALLER_CWD || process.cwd() },
    })
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'git-hook') {
  const { runGitHookCli } = await import('./brumby-git-hook.mjs')
  process.exitCode = runGitHookCli(args.slice(1))
} else if (command === 'graph') {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const child = spawn(bunLauncher.command, [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-graph-cli.ts', import.meta.url)), ...args.slice(1)], {
      stdio: 'inherit',
    })
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'cards') {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const child = spawn(bunLauncher.command, [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-cards.ts', import.meta.url)), ...args.slice(1)], {
      stdio: 'inherit',
    })
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'mods' && ['create', 'configure', 'test', 'check', 'reload'].includes(args[1])) {
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) failMissingBun()
  else {
    const child = spawn(
      bunLauncher.command,
      [
        ...bunLauncher.args,
        'run',
        fileURLToPath(new URL(args[1] === 'check' ? './brumby-mod-check.ts' : './brumby-mod-tools.ts', import.meta.url)),
        ...args.slice(args[1] === 'check' ? 2 : 1),
      ],
      { stdio: 'inherit' },
    )
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (command === 'mods' || command === 'app') {
  const entrypoint = fileURLToPath(new URL('./brumby-inspect.mjs', import.meta.url))
  const child = spawn(process.execPath, [entrypoint, ...args], { stdio: 'inherit' })
  child.on('error', (error) => {
    throw error
  })
  forwardSignals(child)
  trackExit(child)
} else if (command === 'lsp') {
  // Agent blame for any editor: a stdio language server over a running daemon;
  // `lsp install <editor>` puts the VS Code-family extension that runs it in place.
  const entrypoint = fileURLToPath(new URL(args[1] === 'install' ? './brumby-lsp-install.mjs' : './brumby-lsp.mjs', import.meta.url))
  const child = spawn(process.execPath, [entrypoint, ...args.slice(args[1] === 'install' ? 2 : 1)], { stdio: 'inherit' })
  child.on('error', (error) => {
    throw error
  })
  forwardSignals(child)
  trackExit(child)
} else if (command === 'session' && (args[1] === undefined || args[1] === '--help' || SESSION_CLI_VERBS.includes(args[1]))) {
  const entrypoint = fileURLToPath(new URL('./brumby-session-cli.mjs', import.meta.url))
  const child = spawn(process.execPath, [entrypoint, ...args.slice(1)], { stdio: 'inherit' })
  child.on('error', (error) => {
    throw error
  })
  forwardSignals(child)
  trackExit(child)
} else if (command === 'schedule' && (args[1] === undefined || args[1] === '--help' || SCHEDULE_CLI_VERBS.includes(args[1]))) {
  const entrypoint = fileURLToPath(new URL('./brumby-schedule-cli.mjs', import.meta.url))
  const child = spawn(process.execPath, [entrypoint, ...args.slice(1)], { stdio: 'inherit' })
  child.on('error', (error) => {
    throw error
  })
  forwardSignals(child)
  trackExit(child)
} else if (command === 'terminal' && (args[1] === undefined || args[1] === '--help' || TERMINAL_CLI_VERBS.includes(args[1]))) {
  const entrypoint = fileURLToPath(new URL('./brumby-terminal-cli.mjs', import.meta.url))
  const child = spawn(process.execPath, [entrypoint, ...args.slice(1)], { stdio: 'inherit' })
  child.on('error', (error) => {
    throw error
  })
  forwardSignals(child)
  trackExit(child)
} else if (command === 'coord') {
  const sub = args[1]
  if (sub && sub !== '-h' && sub !== '--help') {
    console.error(`Unknown coord subcommand: ${sub}`)
    process.exitCode = 1
  } else {
    process.exitCode = 0
  }
  console.log(`Usage:
  brumby coord worker  Run an autonomous bounded multi-provider Coordinator worker
  brumby coord doctor  Diagnose daemon, CLI, identity, protocol, and worker health
  brumby coord workers List persistent Coordinator worker registrations
  brumby coord restart Restart a registered worker by name, id, or identity file
  brumby coord logs    Read or follow a registered worker log

Script a run from a shell (JSON out; \`brumby coord run --help\` for all verbs):
  brumby coord run "<goal>"        Start a run and bind this directory as its lead
  brumby coord delegate "<title>"  Hand a task to a teammate
  brumby coord wait --timeout <ms> Block until the board changes
  brumby coord status | inbox | send | runs | call <tool>

Run \`brumby coord <subcommand> --help\` for subcommand-specific options.`)
} else if (command === 'web') {
  const { forwarded, port, legacy, ahpPort, noAhp, production, host } = parseArgs(args.slice(1))
  if (legacy) {
    const entrypoint = fileURLToPath(new URL('../tui/main.tsx', import.meta.url))
    const child = spawn(process.execPath, ['--import', 'tsx', entrypoint, ...forwarded], {
      stdio: 'inherit',
    })

    child.on('error', (error) => {
      throw error
    })

    forwardSignals(child)
    trackExit(child)
  } else {
    // A packaged app (e.g. the Tauri desktop shell) ships `next build`'s
    // pruned `output: 'standalone'` tree instead of a full node_modules/next
    // install — run its self-contained server.js directly rather than
    // through the `next` CLI, which standalone builds don't include.
    const standaloneServer = fileURLToPath(new URL('../.next/standalone/server.js', import.meta.url))
    const webPort = String(port || process.env.PORT || 3000)
    const hostname = resolveWebHostname(host)
    const bunLauncher = resolveBunLauncher()
    const outdated = bunLauncher.command ? oldWebBun(bunLauncher) : undefined
    if (!bunLauncher.command || outdated) {
      if (outdated) console.error(outdated)
      else failMissingBun()
      process.exit(1)
    }
    const program = production ? webProgram(path.dirname(standaloneServer)) : null
    // Compiling pages is what the development server does, and the engine settings are for doing little of that.
    const env = withTuiAllocatorEnv(process.env, program ? program.engine : production ? workingEngineEnv(bunLauncher) : {})
    let serverArgs

    if (production && existsSync(standaloneServer)) {
      serverArgs = [standaloneServer, ...forwarded]
      Object.assign(env, { PORT: webPort, HOSTNAME: hostname })
    } else {
      const nextBin = fileURLToPath(new URL('../node_modules/next/dist/bin/next', import.meta.url))
      serverArgs = [nextBin, production ? 'start' : 'dev', '--hostname', hostname, '--port', webPort, ...forwarded]
    }

    if (!noAhp && process.env.BRUMBY_COORD_TRANSPORT?.trim().toLowerCase() !== 'http') {
      const resolvedAhpPort = Number(ahpPort || process.env.BRUMBY_AHP_PORT || Number(webPort) + 1)
      if (!Number.isSafeInteger(resolvedAhpPort) || resolvedAhpPort < 1 || resolvedAhpPort > 65535) {
        throw new Error(`Invalid AHP port: ${ahpPort || process.env.BRUMBY_AHP_PORT}`)
      }
      // The server opens this port and starts the sidecar for its first client (lib/ahpSidecar.ts).
      env.BRUMBY_AHP_ON_DEMAND = JSON.stringify({
        command: bunLauncher.command,
        args: [...bunLauncher.args, 'run', fileURLToPath(new URL('./brumby-ahp.ts', import.meta.url))],
        cwd: process.cwd(),
        port: resolvedAhpPort,
      })
    }

    // The program finds Bun by itself where it takes a shell to run it.
    if (program && !bunLauncher.args.length) env.BRUMBY_BUN = bunLauncher.command
    const [webCommand, webArgs] = program ? [program.command, forwarded] : [bunLauncher.command, [...bunLauncher.args, ...serverArgs]]
    become(webCommand, webArgs, env)
    const child = spawn(webCommand, webArgs, { stdio: 'inherit', env })
    child.on('error', (error) => {
      throw error
    })
    forwardSignals(child)
    trackExit(child)
  }
} else if (args.includes('--legacy') || args.includes('-l')) {
  const { forwarded } = parseArgs(args)
  const entrypoint = fileURLToPath(new URL('../tui/main.tsx', import.meta.url))
  const child = spawn(process.execPath, ['--import', 'tsx', entrypoint, ...forwarded], {
    stdio: 'inherit',
  })

  child.on('error', (error) => {
    throw error
  })

  forwardSignals(child)
  trackExit(child)
} else {
  const parsed = parseArgs(args)
  const forwarded = parsed.forwarded.filter((arg) => arg !== '--daemon')
  let attach = parsed.attach
  // `--daemon`: the work is hosted by a background daemon this window only
  // attaches to, so closing the window leaves turns and teammates running.
  if (!attach && !process.env.BRUMBY_ATTACH?.trim() && (args.includes('--daemon') || process.env.BRUMBY_DAEMON === '1')) {
    const { ensureDaemon } = await import('./brumby-daemon.mjs')
    try {
      const daemonPort = Number(parsed.port || process.env.PORT || 3000)
      attach = (await ensureDaemon({ port: daemonPort, onWait: () => console.error(`Starting the brumby daemon on port ${daemonPort}…`) })).url
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      process.exit(1)
    }
  }
  const bunLauncher = resolveBunLauncher()
  if (!bunLauncher.command) {
    failMissingBun()
  } else {
    const attachUrl = normalizeAttachUrl(attach)
    // NODE_ENV is deliberately left as the caller set it. Defaulting it to
    // 'production' here bought React's production build (its development build
    // allocates an Error per JSX element for owner stacks — ~6,000 per session
    // opened) but broke running the TUI, because NODE_ENV reaches far more than
    // React: everything else the app and its dependencies load reads it too.
    const entrypoint = tuiEntrypoint(bunLauncher)
    const tuiEnv = withTuiAllocatorEnv(process.env, tuiEngineEnv(entrypoint, bunLauncher))
    if (attachUrl) tuiEnv.BRUMBY_ATTACH = attachUrl
    if (args.includes('--no-mouse')) tuiEnv.BRUMBY_DISABLE_MOUSE = '1'
    if (args.includes('--full-repaint')) tuiEnv.BRUMBY_FULL_REPAINT = '1'
    const tui = tuiCommand(entrypoint, bunLauncher, forwarded)
    noteBundleUse(entrypoint, process.pid)
    become(tui.command, tui.args, tuiEnv)
    const child = spawn(tui.command, tui.args, {
      stdio: 'inherit',
      env: tuiEnv,
    })
    noteBundleUse(entrypoint, child.pid)

    child.on('error', (error) => {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        failMissingBun()
        return
      }

      throw error
    })

    forwardSignals(child)
    trackExit(child)
  }
}
