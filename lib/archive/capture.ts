// Exact usage of one non-interactive agent run, for CI. The child's streams and
// exit code are left as they are; only `codex exec --json` output is also read.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { knownPriceForModel, usageCost } from '../analytics'

export type CaptureUsage = { input: number; output: number; cacheRead: number; cacheWrite: number }
export type CaptureResult = {
  provider: 'claude' | 'codex'
  sessionId: string | null
  exitCode: number
  durationMs: number
  usage: CaptureUsage | null
  models: string[]
  costUsd: number | null
  error?: string
}

const zero = (): CaptureUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })

/** The run's own `--session-id` is how its transcript is found without guessing. */
export function claudeArguments(command: string[], id: string): string[] {
  if (!command.some((arg) => arg === '-p' || arg === '--print')) throw new Error('Capture needs a non-interactive run: claude -p …')
  if (command.some((arg) => /^(--resume|--continue|-r|-c|--fork-session|--session-id)(=|$)/.test(arg)))
    throw new Error('Capture needs a fresh session: remove --resume, --continue or --session-id.')
  return [command[0], '--session-id', id, ...command.slice(1)]
}

export function readCodexEvents(lines: string[]): { sessionId: string | null; usage: CaptureUsage | null } {
  let sessionId: string | null = null
  let usage: CaptureUsage | null = null
  for (const line of lines) {
    let event: { type?: string; thread_id?: string; usage?: Record<string, number> }
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    if (event.type === 'thread.started') sessionId = event.thread_id ?? null
    if (event.type === 'turn.completed' && event.usage) {
      usage ??= zero()
      const cached = event.usage.cached_input_tokens ?? 0
      usage.input += (event.usage.input_tokens ?? 0) - cached
      usage.cacheRead += cached
      usage.output += event.usage.output_tokens ?? 0
    }
  }
  return { sessionId, usage }
}

function price(model: string | null, usage: CaptureUsage, cacheWrite1h = 0): number | null {
  const rates = model ? knownPriceForModel(model) : null
  return rates ? usageCost(rates, { ...usage, cacheWrite1h }).total : null
}

async function claudeUsage(sessionId: string) {
  const { listViewSessionMessages } = await import('../sessionReads')
  const messages = await listViewSessionMessages(sessionId, { offset: 0, limit: 100_000 }, 'claude')
  const usage = zero()
  const models = new Set<string>()
  const seen = new Set<string>()
  let cost = 0
  let priced = true
  for (const row of messages) {
    const message = row.message as { id?: string; model?: string; usage?: Record<string, number> }
    if (!message?.usage || (message.id && seen.has(message.id))) continue
    if (message.id) seen.add(message.id)
    const own = {
      input: message.usage.input_tokens ?? 0,
      output: message.usage.output_tokens ?? 0,
      cacheRead: message.usage.cache_read_input_tokens ?? 0,
      cacheWrite: message.usage.cache_creation_input_tokens ?? 0,
    }
    for (const key of Object.keys(usage) as (keyof CaptureUsage)[]) usage[key] += own[key]
    if (message.model) models.add(message.model)
    const amount = price(message.model ?? null, own, message.usage.cache_creation_1h_input_tokens)
    if (amount === null) priced = false
    else cost += amount
  }
  return { usage: seen.size ? usage : null, models: [...models], costUsd: seen.size && priced ? cost : null }
}

export async function captureRun(
  provider: 'claude' | 'codex',
  command: string[],
  options: { model?: string; usageOf?: typeof claudeUsage } = {},
): Promise<CaptureResult> {
  if (!command.length) throw new Error('Give the command after --.')
  if (provider === 'codex' && !(command.includes('exec') && command.includes('--json'))) throw new Error('Capture needs: codex exec --json …')
  if (provider === 'codex' && command.includes('resume')) throw new Error('Capture needs a fresh session, not exec resume.')
  const id = randomUUID()
  const argv = provider === 'claude' ? claudeArguments(command, id) : command
  const started = Date.now()
  let output = ''
  const exitCode = await new Promise<number>((resolve, reject) => {
    const child = spawn(argv[0], argv.slice(1), { stdio: ['inherit', provider === 'codex' ? 'pipe' : 'inherit', 'inherit'] })
    child.stdout?.on('data', (chunk) => {
      process.stdout.write(chunk)
      output += chunk
    })
    child.on('error', reject)
    child.on('close', (code) => resolve(code ?? 1))
  })
  const base = { provider, exitCode, durationMs: Date.now() - started }
  try {
    if (provider === 'codex') {
      const { sessionId, usage } = readCodexEvents(output.split('\n'))
      const model = options.model ?? command[command.findIndex((arg) => arg === '-m' || arg === '--model') + 1]
      const known = command.some((arg) => arg === '-m' || arg === '--model') || options.model ? model : null
      return {
        ...base,
        sessionId,
        usage,
        models: known ? [known] : [],
        costUsd: usage ? price(known, usage) : null,
        ...(usage ? {} : { error: 'The run reported no usage.' }),
      }
    }
    const read = await (options.usageOf ?? claudeUsage)(id)
    return { ...base, sessionId: id, ...read, ...(read.usage ? {} : { error: 'The session recorded no usage.' }) }
  } catch (error) {
    return { ...base, sessionId: id, usage: null, models: [], costUsd: null, error: error instanceof Error ? error.message : String(error) }
  }
}
