import type { AgentProvider, ApiMessage, SessionMessage, TextBlock, ToolResultBlock, ToolUseBlock } from '../../lib/types'
import type { CheckKind } from '../../lib/tamagotchi/model'
import type { ObservedCheck, ObservedTurn } from '../../lib/tamagotchi/store'

const SHELL_TOOLS = new Set(['bash', 'shell', 'local_shell', 'powershell', 'run_in_terminal', 'command', 'command_execution', 'exec_command'])
const SCRIPT_KINDS: Record<string, CheckKind> = { test: 'test', lint: 'lint', typecheck: 'typecheck', 'type-check': 'typecheck', build: 'build' }

export function classifyCheck(command: string): CheckKind | undefined {
  // Restrict attribution to one simple invocation. A compound command's exit
  // status can belong to an unrelated step or mask a failing check.
  if (!/^[\w./:@%+=, -]{1,1024}$/.test(command)) return
  const words = command.trim().split(/ +/)
  const [program, verb, argument] = words
  if (words.some((word) => /^--(?:watch|list|ui|help|version|dry-run)(?:=|$)/.test(word) || word === '-h')) return
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(program)) {
    if (verb === 'exec' || (verb === 'x' && program === 'bun')) return classifyCheck(words.slice(2).join(' '))
    if (verb === 'run' || (verb === 'test' && program !== 'bun') || program !== 'npm') {
      const script = verb === 'run' ? argument?.split(':', 1)[0] : verb
      if (script && Object.hasOwn(SCRIPT_KINDS, script)) return SCRIPT_KINDS[script]
    }
    if (program === 'bun' && verb === 'test') return 'test'
  }
  if (program === 'npx' || program === 'bunx') return classifyCheck(words.slice(1).join(' '))
  if (['pytest', 'vitest', 'jest', 'playwright'].includes(program)) {
    if (program === 'playwright' && verb !== 'test') return
    return 'test'
  }
  if (program === 'go' || program === 'cargo' || program === 'dotnet' || (program === 'make' && words.length === 2)) {
    if (verb === 'test' || verb === 'build') return verb
    if (program === 'cargo' && verb === 'check') return 'typecheck'
    if ((program === 'cargo' && verb === 'clippy') || (program === 'make' && verb === 'lint')) return 'lint'
  }
  if (program === 'tsc' && words.includes('--noEmit')) return 'typecheck'
  if (program === 'eslint' || (program === 'ruff' && verb === 'check')) return 'lint'
}

function outcome(provider: AgentProvider, result: ToolResultBlock): boolean | undefined {
  const flags = result.tool_result_meta
  if (
    flags &&
    Object.entries(flags).some(
      ([key, value]) =>
        (/denied|interrupt|cancel|background|rewrite/i.test(key) && value === true) ||
        (typeof value === 'string' && /^(?:denied|interrupted|cancelled|canceled)$/i.test(value)),
    )
  )
    return
  if (typeof result.shellExitCode === 'number') {
    if (!Number.isInteger(result.shellExitCode) || result.shellExitCode < 0 || result.shellExitCode >= 128) return
    return result.shellExitCode === 0 && !result.is_error
  }
  const content =
    typeof result.content === 'string'
      ? result.content
      : result.content.find((block): block is TextBlock => block.type === 'text' && typeof block.text === 'string')?.text
  if (
    typeof content === 'string' &&
    /^\s*(?:<tool_use_error>|(?:error:\s*)?(?:tool use (?:was )?)?(?:cancelled|canceled|interrupted|permission denied|command timed out)\b)/i.test(content)
  )
    return
  // These providers' shell tool results report command failure through is_error.
  if (provider === 'claude' || provider === 'pi') return !result.is_error
}

function isPrompt(row: SessionMessage) {
  if (row.type !== 'user') return false
  const content = (row.message as ApiMessage).content
  if (typeof content === 'string') return !!content.trim() && !/^\s*<(?:bash-|local-command-)/.test(content)
  return content.some((block) => block.type === 'image' || (block.type === 'text' && typeof block.text === 'string' && !!block.text.trim()))
}

export function observeTurn(messages: readonly SessionMessage[], startedAt: number, provider: AgentProvider): ObservedTurn | undefined {
  const durable = messages.filter((row) => !row.ephemeral && row.type !== 'system')
  const anchorIndex = durable.findLastIndex(isPrompt)
  const anchor = durable[anchorIndex]
  if (!anchor) return
  const promptAt = Date.parse(anchor.timestamp ?? '')
  if (!Number.isFinite(promptAt) || promptAt < startedAt - 5_000) return
  // Steering can add another user message within a provider-native turn.
  const rows = anchor.turnId ? durable.filter((row) => row.turnId === anchor.turnId) : durable.slice(anchorIndex)
  const calls = new Map<string, Omit<ObservedCheck, 'passed'>>()
  const checks: ObservedCheck[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    const content = (row.message as ApiMessage).content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (block.type !== 'tool_use') continue
      const call = block as ToolUseBlock
      if (!SHELL_TOOLS.has(call.name.toLowerCase()) || call.mcp || typeof call.input.command !== 'string') continue
      const kind = classifyCheck(call.input.command)
      if (kind) calls.set(call.id, { kind, command: call.input.command.trim().replace(/ +/g, ' ') })
    }
  }
  for (const row of rows) {
    const content = (row.message as ApiMessage).content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (block.type !== 'tool_result') continue
      const result = block as ToolResultBlock
      const call = calls.get(result.tool_use_id)
      if (!call || seen.has(result.tool_use_id)) continue
      const passed = outcome(provider, result)
      if (passed === undefined) continue
      seen.add(result.tool_use_id)
      checks.push({ ...call, passed })
    }
  }
  return { id: anchor.turnId ?? anchor.uuid, startedAt, checks }
}
