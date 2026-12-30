// What `/ce ...` means, and the context block that follows the user's words. Pure.
import type { CeGate } from './types'

export const CE_CONTEXT_TAG = 'compound_context'
export const CE_USAGE =
  'Usage: /ce <idea> to brainstorm it, /ce /<skill> [arguments] (e.g. /ce /plan, /ce /code-review, /ce /compound), /ce /run <idea> for the gated pipeline, /ce /next to approve and move on. The Compound Engineering panel lists every skill.'

export type CeCommand =
  | { kind: 'skill'; skill: string; args: string }
  | { kind: 'run'; args: string; gates: CeGate[] }
  | { kind: 'next' | 'continue' | 'revise'; args: string }
  | { error: string }

export const isCeMessage = (message: string) => /^\s*\/ce(\s|$)/.test(message)

/** null when the message is not a /ce command. `skills` are the bundled directory names (`ce-…`). */
export function parseCeCommand(message: string, skills: readonly string[]): CeCommand | null {
  const match = message.match(/^\s*\/ce(?:\s+([\s\S]*))?$/)
  if (!match) return null
  const rest = (match[1] ?? '').trim()
  if (!rest) return { error: CE_USAGE }
  const named = rest.match(/^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/)
  if (!named) return { kind: 'skill', skill: 'ce-brainstorm', args: rest }
  const verb = named[1]!
  let args = named[2]?.trim() ?? ''
  if (verb === 'run') {
    const noGates = /^--no-gates(\s+|$)/
    const gated = !noGates.test(args)
    args = args.replace(noGates, '')
    return { kind: 'run', args, gates: gated ? ['brainstorm', 'plan'] : [] }
  }
  if (verb === 'next' || verb === 'continue' || verb === 'revise') return { kind: verb, args }
  const skill = [verb, `ce-${verb}`].find((name) => skills.includes(name))
  return skill ? { kind: 'skill', skill, args } : { error: `Compound Engineering has no skill "${verb.slice(0, 60)}". ${CE_USAGE}` }
}

/** The user's words stay first, so a session is titled after what they asked. */
export function ceMessage(params: {
  head: string
  skill: string
  args: string
  library: string
  adapter: string
  docs: string
  pipeline: string | null
  note?: string
}): string {
  return `${params.head}

<${CE_CONTEXT_TAG} skill="${params.skill}"${params.pipeline ? ` pipeline="${params.pipeline}"` : ''}>
The user started the Compound Engineering ${params.skill} skill. Before anything else read, in full:
1. ${params.adapter}
2. ${params.library}/skills/${params.skill}/SKILL.md
<compound-skills> is ${params.library}/skills. If you cannot read these files, say so and stop.

ARGUMENTS: ${params.args || '(none)'}
ARTIFACT ROOT: ${params.docs} (already resolved from .compound-engineering/config.yaml)${params.note ? `\n${params.note}` : ''}
</${CE_CONTEXT_TAG}>`
}

export function contextPipelineId(text: string): string | null {
  return [...text.matchAll(/<compound_context skill="[a-z0-9-]+" pipeline="([\w-]{1,64})">/g)].at(-1)?.[1] ?? null
}
