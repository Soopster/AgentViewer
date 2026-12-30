// Which parts of a code block are what, asked of its computer. No Nitro imports: the smoke runs it under Bun.
import { MAX_CODE_BLOCKS, MAX_CODE_CHARS, type CodeRuns } from '../../../lib/codeRuns'
import { ApiError, type Client } from './client'

const KEEP = 300
type Answer = { language: string; text: string; runs: CodeRuns | null }
type Waiting = Pick<Answer, 'language' | 'text'> & { tell: Set<() => void> }
type Held = {
  answers: Map<string, Answer>
  waiting: Map<string, Waiting>
  asking: Set<string>
  timer: ReturnType<typeof setTimeout> | null
  /** An older Brumby, without this. */ none: boolean
}

const computers = new WeakMap<Client, Held>()
const keyOf = (language: string, text: string) => `${language}\n${text}`
function heldFor(client: Client): Held {
  let held = computers.get(client)
  if (!held) {
    held = { answers: new Map(), waiting: new Map(), asking: new Set(), timer: null, none: false }
    computers.set(client, held)
  }
  return held
}

/** What is known now. For a block still being written, the colours of what it was: its beginning has not changed. */
export function knownRuns(client: Client, language: string, text: string): { runs: CodeRuns | null; settled: boolean } {
  const { answers } = heldFor(client)
  const exact = answers.get(keyOf(language, text))
  if (exact) return { runs: exact.runs, settled: true }
  let longest: Answer | null = null
  for (const answer of answers.values()) {
    if (answer.runs && answer.language === language && answer.text.length > (longest?.text.length ?? 0) && text.startsWith(answer.text)) longest = answer
  }
  return { runs: longest?.runs ?? null, settled: false }
}

/** Asks once for a block, together with others wanted at the same moment. `tell` is called when it is known. Returns a way to stop waiting. */
export function askForRuns(client: Client, language: string, text: string, tell: () => void): () => void {
  const held = heldFor(client)
  const key = keyOf(language, text)
  if (held.none || !language || !text.trim() || text.length > MAX_CODE_CHARS || held.answers.has(key)) return () => {}
  let waiting = held.waiting.get(key)
  if (!waiting) held.waiting.set(key, (waiting = { language, text, tell: new Set() }))
  waiting.tell.add(tell)
  held.timer ??= setTimeout(() => {
    held.timer = null
    void send(client, held)
  }, 20)
  return () => {
    waiting.tell.delete(tell)
    if (!waiting.tell.size && !held.asking.has(key)) held.waiting.delete(key)
  }
}

async function send(client: Client, held: Held): Promise<void> {
  const batch = [...held.waiting].filter(([key]) => !held.asking.has(key)).slice(0, MAX_CODE_BLOCKS)
  if (!batch.length) return
  for (const [key] of batch) held.asking.add(key)
  try {
    const { blocks } = await client.json<{ blocks: Array<CodeRuns | null> }>('/api/highlight', {
      method: 'POST',
      body: { blocks: batch.map(([, { language, text }]) => ({ language, text })) },
    })
    batch.forEach(([key, { language, text }], at) => {
      if (held.answers.size >= KEEP) held.answers.delete(held.answers.keys().next().value!)
      held.answers.set(key, { language, text, runs: Array.isArray(blocks[at]) ? blocks[at] : null })
    })
  } catch (error) {
    // Colour is not worth a message: the code stays plain, and is asked for again when it is next drawn.
    if (error instanceof ApiError && error.status === 404) held.none = true
  }
  for (const [key, { tell }] of batch) {
    held.asking.delete(key)
    held.waiting.delete(key)
    for (const listener of [...tell]) listener()
  }
  if (held.waiting.size && !held.none) await send(client, held)
}
