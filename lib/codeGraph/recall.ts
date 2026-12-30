// The note a turn gets when it looks like a question about code structure: that an index exists, and to use it.
import { peekCodeGraphSummary } from './index'

export const CODE_GRAPH_TAG = 'brumby_code_graph'
const NAVIGATIONAL =
  /\b(where|who|what)\b.{0,40}\b(defined|declared|used|calls?|called|implemented|imports?|extends?|references?)\b|\b(callers?|callees?|usages?|call (graph|sites?|chain|path)|definition|dependents?|dependenc(y|ies)|blast radius|impact|affected|refactor|rename|find (the )?(class|function|method|type|interface|file|symbol)|which (files?|classes|functions|methods)|how does .{1,60} work|trace)\b/i

export const looksStructural = (message: string) => NAVIGATIONAL.test(message.slice(0, 4000))

const told = new Set<string>()
const TOLD_LIMIT = 500

/** Once per session, and only when the repository is indexed: a second note would be a copy of the first. */
export async function codeGraphNote(message: string, sessionKey: string, cwd: string | undefined): Promise<string | null> {
  if (
    !cwd ||
    !message.trim() ||
    message.trimStart().startsWith('/') ||
    message.includes(`<${CODE_GRAPH_TAG}>`) ||
    !looksStructural(message) ||
    told.has(sessionKey)
  )
    return null
  const summary = await peekCodeGraphSummary(cwd)
  if (!summary || !summary.symbols) return null
  if (told.size >= TOLD_LIMIT) told.clear()
  told.add(sessionKey)
  const languages = Object.entries(summary.languages)
    .map(([name, count]) => `${name} ${count}`)
    .join(', ')
  return `${message}\n\n<${CODE_GRAPH_TAG}>\nThis checkout has a code graph (${summary.files} files: ${languages}; ${summary.symbols} symbols). For questions about where code lives, what calls it or what a change affects, call code_graph_explore before grep or Read; code_graph_callers, code_graph_callees and code_graph_impact answer one symbol. A link marked ~ was matched by name only. Files reported as not indexed are unknown, not empty.\n</${CODE_GRAPH_TAG}>`
}
