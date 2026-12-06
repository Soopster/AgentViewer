import { stripAnsi } from './ansiOutput'

/** A provider summary can include a flattened or truncated prompt envelope. */
export function sessionDisplayTitle(...candidates: (string | null | undefined)[]): string | undefined {
  for (const candidate of candidates) {
    if (!candidate) continue
    const prompt = stripAnsi(candidate).split(/<\/?agent_viewer_/i, 1)[0]
    const line = prompt.split(/\r\n?|[\n\u2028\u2029]/u)
      .map(value => value.replace(/[\p{Cc}]/gu, ' ').trim())
      .find(Boolean)
    if (line) return line
  }
}
