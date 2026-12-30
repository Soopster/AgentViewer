// When to consult without being asked. Pure: the triggers are read from the settled turn's messages, so a smoke can pin
// each one. A gate only ever advises; it never blocks the turn it observes.
import type { SessionMessage } from '../types'

export type GateTrigger = 'plan' | 'failure' | 'completion'
export const FAILURE_STREAK = 3
const PLAN_TOOLS = new Set(['ExitPlanMode', 'exit_plan_mode'])
// No leading \b: an MCP tool is named `mcp__brumby__advisor_ask`, where `_` is a word character.
const CONSULT_CALL = /advisor[_ ]ask\b/
const DONE_CLAIM =
  /\b(?:all done|i(?:'ve| have) (?:finished|completed|implemented|fixed)|(?:is|are|now) (?:complete|done|fixed|implemented|ready)|implementation (?:is )?complete|ready (?:for|to) (?:review|merge)|that should (?:do it|fix it|be it))\b/i

type Part = { type?: string; [key: string]: unknown }
const parts = (message: SessionMessage): Part[] => (Array.isArray(message.message.content) ? (message.message.content as Part[]) : [])
const textOf = (message: SessionMessage): string => {
  const content = message.message.content
  if (typeof content === 'string') return content
  return parts(message)
    .filter((part) => part.type === 'text')
    .map((part) => String(part.text ?? ''))
    .join('\n')
}
const isToolResultOnly = (message: SessionMessage) => parts(message).length > 0 && parts(message).every((part) => part.type === 'tool_result')

/** The messages since the person last spoke: this turn and its tool traffic. */
export function currentTurn(messages: readonly SessionMessage[]): SessionMessage[] {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!
    if (message.type === 'user' && !message.ephemeral && !isToolResultOnly(message) && textOf(message).trim())
      return messages.slice(index + 1) as SessionMessage[]
  }
  return [...messages]
}

/** Whether this turn already asked the advisor, by tool or by shell. */
export function turnConsultedAdvisor(turn: readonly SessionMessage[]): boolean {
  return turn.some(
    (message) =>
      message.type === 'assistant' &&
      parts(message).some(
        (part) => part.type === 'tool_use' && (CONSULT_CALL.test(String(part.name ?? '')) || CONSULT_CALL.test(JSON.stringify(part.input ?? {}))),
      ),
  )
}

/** Consecutive failed tool results at the end of the turn. */
export function trailingFailures(turn: readonly SessionMessage[]): number {
  let count = 0
  for (let index = turn.length - 1; index >= 0; index--) {
    const results = parts(turn[index]!).filter((part) => part.type === 'tool_result')
    for (let at = results.length - 1; at >= 0; at--) {
      if (results[at]!.is_error === true) count++
      else return count
    }
  }
  return count
}

const lastAssistantText = (turn: readonly SessionMessage[]): string => {
  for (let index = turn.length - 1; index >= 0; index--)
    if (turn[index]!.type === 'assistant') {
      const text = textOf(turn[index]!).trim()
      if (text) return text
    }
  return ''
}
const proposedPlan = (turn: readonly SessionMessage[]) =>
  turn.some((message) => message.type === 'assistant' && parts(message).some((part) => part.type === 'tool_use' && PLAN_TOOLS.has(String(part.name ?? ''))))
/** A reply that ends in a question is asking the person something, not claiming to be finished. */
export const claimsDone = (text: string): boolean => {
  const tail = text.slice(-500).trim()
  return tail !== '' && !tail.endsWith('?') && DONE_CLAIM.test(tail)
}

export type GateSettings = { planGate: boolean; failureGate: boolean; completionGate: boolean }
export type GateHit = { trigger: GateTrigger; key: string; draft: string; question: string }

/** The one trigger worth a consultation after this turn, or null. Plan outranks failure outranks completion. */
export function detectGate(messages: readonly SessionMessage[], settings: GateSettings): GateHit | null {
  const turn = currentTurn(messages)
  if (!turn.length || turnConsultedAdvisor(turn)) return null
  const last = turn.at(-1)!
  const key = (trigger: GateTrigger) => `${trigger}:${last.uuid}`
  const reply = lastAssistantText(turn)
  if (settings.planGate && proposedPlan(turn))
    return {
      trigger: 'plan',
      key: key('plan'),
      draft: reply,
      question: 'Review this plan before it is approved: what is wrong, missing or risky, and what would you change?',
    }
  const failures = trailingFailures(turn)
  if (settings.failureGate && failures >= FAILURE_STREAK)
    return {
      trigger: 'failure',
      key: key('failure'),
      draft: reply,
      question: `The last ${failures} tool calls in a row failed. Why might that be, and what should be tried instead of repeating them?`,
    }
  if (settings.completionGate && claimsDone(reply))
    return {
      trigger: 'completion',
      key: key('completion'),
      draft: reply,
      question: 'The agent says it is finished. Is it? What was missed, what is unverified, and what would you check before accepting it?',
    }
  return null
}

export const loopReason = (toolName: string, count: number, blocking: boolean): string =>
  `This exact ${toolName} call has now been made ${count} times in a row. Repeating it is unlikely to change the result: ask the advisor for a different approach (advisor_ask, or \`brumby advisor ask\`) or change what you are doing.${blocking ? '' : ' If you are certain, retry the same call and it will go through.'}`
