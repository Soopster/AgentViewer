/** What a sub-agent is called on screen: the last part of its path. */
export function subagentName(path: string): string {
  return path.split('/').filter(Boolean).at(-1) ?? path
}

/** A sub-agent at work right now, as its session's own live events describe it. */
export type LiveSubagent = {
  id: string
  /** The agent's type, such as `general-purpose`. */
  type: string
  /** What it is doing: its latest progress summary, or the task it was given. */
  activity: string
}

export type LiveSubagentSession = {
  sessionId: string
  provider: 'claude'
  providerInstanceId?: string
  agents: LiveSubagent[]
  /** Another program runs this chat, so only its transcript says whether its own turn is over. */
  external?: true
}

const NO_AGENTS: LiveSubagent[] = []

/** The agents of one session. A daemon from before this reading reports none. */
export function subagentsOfSession(...args: Parameters<typeof subagentSessionOf>): LiveSubagent[] {
  return subagentSessionOf(...args)?.agents ?? NO_AGENTS
}

export function subagentSessionOf(
  sessions: readonly LiveSubagentSession[] | undefined,
  session: { sessionId: string; provider?: string | null; providerInstanceId?: string } | null | undefined,
): LiveSubagentSession | undefined {
  if (!session) return undefined
  const provider = session.provider ?? 'claude'
  return sessions?.find(
    (entry) =>
      entry.sessionId === session.sessionId &&
      entry.provider === provider &&
      (entry.providerInstanceId ?? provider) === (session.providerInstanceId ?? provider),
  )
}

/** `Waiting for 4 background agents to finish`, in parts so the count can be emphasised. */
export function waitingForAgentsParts(count: number): [before: string, count: string, after: string] {
  return ['Waiting for ', String(count), ` background agent${count === 1 ? '' : 's'} to finish`]
}

export type SubagentGlyphSet = 'default' | 'circles' | 'plain' | 'letters'

/** The marks of a sub-agent list, shared by the terminal and the Web. `main` is the conversation itself. */
export const SUBAGENT_GLYPHS = {
  default: { main: '●', running: '●', completed: '✓', failed: '×', unknown: '·' },
  circles: { main: '●', running: '○', completed: '✓', failed: '×', unknown: '·' },
  plain: { main: '>', running: '*', completed: '+', failed: 'x', unknown: '.' },
  letters: { main: 'M', running: 'R', completed: 'D', failed: 'F', unknown: '?' },
} as const satisfies Record<SubagentGlyphSet, Record<string, string>>

/** A sub-agent read off its saved transcript, for a chat another program runs. */
export type StoredSubagent = LiveSubagent & {
  /** When it last wrote anything (epoch ms). */
  lastAt: number
}

const fileOf = (value: unknown) => (typeof value === 'string' ? (value.split(/[\\/]/).at(-1) ?? '') : '')
const oneLine = (value: unknown) =>
  typeof value === 'string'
    ? value
        .replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ')
        .trim()
        .slice(0, 200)
    : ''

/** What a tool call is doing, in the words of Claude's own progress line. */
export function subagentActivityOfTool(name: string, input: Record<string, unknown>): string {
  const file = oneLine(fileOf(input.file_path ?? input.notebook_path))
  switch (name) {
    case 'Bash':
    case 'PowerShell': {
      if (oneLine(input.description)) return oneLine(input.description)
      // A whole script says less than the agent's task, which the caller falls back to.
      const command = oneLine(input.command).replace(/^cd \S+ *(?:;|&&) */, '')
      return command && command.length <= 60 ? `Running ${command}` : ''
    }
    case 'Read':
      return `Reading ${file}`
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return `Editing ${file}`
    case 'Write':
      return `Writing ${file}`
    case 'Grep':
    case 'Glob':
      return `Searching for ${oneLine(input.pattern)}`
    case 'WebSearch':
      return `Searching the web for ${oneLine(input.query)}`
    case 'WebFetch':
      return `Reading ${oneLine(input.url)}`
    case 'Agent':
    case 'Task':
      return `Starting an agent: ${oneLine(input.description)}`
    default:
      return oneLine(input.description) || `Using ${oneLine(name.replace(/^mcp__(.+?)__/, '$1 '))}`
  }
}
