// What `/speckit ...` means, and the context block that follows the user's words. Pure.
import { SPEC_STAGES, type PipelineGate, type SpecStage } from './types'

export const SPEC_CONTEXT_TAG = 'spec_kit_context'
export const SPEC_USAGE = `Usage: /speckit <feature description> to write a spec, /speckit /<stage> [notes] (${SPEC_STAGES.join(', ')}), /speckit /run <feature description> for the gated pipeline, /speckit /next to approve and move on. The Spec Kit panel shows where each feature is.`

export type SpecCommand =
  | { kind: 'stage'; stage: SpecStage; args: string }
  | { kind: 'run'; args: string; gates: PipelineGate[]; clarify: boolean; analyze: boolean }
  | { kind: 'next' | 'continue' | 'revise'; args: string }
  | { error: string }

export const isSpecKitMessage = (message: string) => /^\s*\/speckit(\s|$)/.test(message)

/** null when the message is not a /speckit command. */
export function parseSpecCommand(message: string): SpecCommand | null {
  const match = message.match(/^\s*\/speckit(?:\s+([\s\S]*))?$/)
  if (!match) return null
  const rest = (match[1] ?? '').trim()
  if (!rest) return { error: SPEC_USAGE }
  // `/speckit plan` alone means the stage; with more words and no slash it describes a feature.
  const bare = SPEC_STAGES.find((stage) => stage === rest)
  if (bare) return { kind: 'stage', stage: bare, args: '' }
  const named = rest.match(/^\/([a-z-]+)(?:\s+([\s\S]*))?$/)
  if (!named) return { kind: 'stage', stage: 'specify', args: rest }
  const verb = named[1]!
  let args = named[2]?.trim() ?? ''
  if (verb === 'run') {
    const flags = new Set<string>()
    for (let flag = args.match(/^--(no-gates|clarify|analyze)(?:\s+|$)/); flag; flag = args.match(/^--(no-gates|clarify|analyze)(?:\s+|$)/)) {
      flags.add(flag[1]!)
      args = args.slice(flag[0].length)
    }
    return { kind: 'run', args, gates: flags.has('no-gates') ? [] : ['specify', 'plan', 'tasks'], clarify: flags.has('clarify'), analyze: flags.has('analyze') }
  }
  if (verb === 'next' || verb === 'continue' || verb === 'revise') return { kind: verb, args }
  const stage = SPEC_STAGES.find((item) => item === verb)
  return stage ? { kind: 'stage', stage, args } : { error: `Spec Kit has no stage "${verb.slice(0, 60)}". ${SPEC_USAGE}` }
}

/** The user's words stay first, so a session is titled after what they asked. */
export function specKitMessage(params: {
  head: string
  stage: SpecStage
  args: string
  library: string
  adapter: string
  script: Record<string, unknown>
  feature: string | null
  pipeline: string | null
  note?: string
}): string {
  return `${params.head}

<${SPEC_CONTEXT_TAG} stage="${params.stage}" feature="${(params.feature ?? '').replace(/["<>]/g, '')}"${params.pipeline ? ` pipeline="${params.pipeline}"` : ''}>
The user started the Spec Kit ${params.stage} stage. Before anything else read, in full:
1. ${params.adapter}
2. ${params.library}/commands/${params.stage}.md
<spec-kit> is ${params.library}. If you cannot read these files, say so and stop.

ARGUMENTS: ${params.args || '(none)'}
SCRIPT: ${JSON.stringify(params.script)}${params.note ? `\n${params.note}` : ''}
</${SPEC_CONTEXT_TAG}>`
}

export function contextPipelineId(text: string): string | null {
  return [...text.matchAll(/<spec_kit_context stage="[a-z]+" feature="[^"]*" pipeline="([\w-]{1,64})">/g)].at(-1)?.[1] ?? null
}
