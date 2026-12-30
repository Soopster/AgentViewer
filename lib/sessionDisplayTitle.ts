import { stripAnsi } from './ansiOutput'

/** Where the notes Brumby adds to a prompt begin. Any app prefix: saved prompts keep the tag they were written with. */
const ADDED_CONTEXT = /<\/?(?:brumby|[a-z]+_[a-z]+)_(?:project|corrections|beads|code_graph|context)/i

/** A prompt as the person wrote it, without the notes Brumby added below it. */
export function promptAsWritten(prompt: string): string {
  const [written] = prompt.split(ADDED_CONTEXT, 1)
  return written.length === prompt.length ? prompt : written.trimEnd()
}

/** A provider summary can include a flattened or truncated prompt envelope. */
export function sessionDisplayTitle(...candidates: (string | null | undefined)[]): string | undefined {
  for (const candidate of candidates) {
    if (!candidate) continue
    const prompt = promptAsWritten(stripAnsi(candidate))
    const line = prompt
      .split(/\r\n?|[\n\u2028\u2029]/u)
      .map((value) => value.replace(/[\p{Cc}]/gu, ' ').trim())
      .find(Boolean)
    if (line) return line
  }
}
