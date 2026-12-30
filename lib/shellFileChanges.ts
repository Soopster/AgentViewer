// What a shell command did to files, as the provider recorded it. Claude Code
// diffs the checkout around each Bash call and reports it beside the result
// (`tool_use_result.bashEditDiff`), so a heredoc or a script that rewrites a
// file has a diff even though no edit tool was called. No Node imports: both
// renderers read this.
import type { ToolResultBlock } from './types'

export type ShellFileChange = { path: string; kind: 'create' | 'update' | 'delete'; diff: string; added: number; removed: number }
/** `more` counts files that changed too but whose diffs the provider left out. */
export type ShellFileChanges = { files: ShellFileChange[]; more?: number }

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const count = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null)

function readFile(value: unknown): ShellFileChange | null {
  const file = record(value)
  const path = file.filePath
  // A line break in the name would end the header early and turn the rest into diff.
  if (typeof path !== 'string' || !path || /[\r\n]/.test(path) || !Array.isArray(file.hunks)) return null
  const kind = file.created === true ? 'create' : file.deleted === true ? 'delete' : 'update'
  const body: string[] = []
  let added = 0
  let removed = 0
  for (const entry of file.hunks) {
    const hunk = record(entry)
    const starts = [hunk.oldStart, hunk.newStart].map(count)
    if (starts.includes(null) || !Array.isArray(hunk.lines) || !hunk.lines.every((line) => typeof line === 'string')) return null
    // Counted here, not copied: a header that disagrees with its body does not parse.
    let before = 0
    let after = 0
    for (const line of hunk.lines as string[]) {
      if (line.startsWith('+')) {
        after += 1
        added += 1
      } else if (line.startsWith('-')) {
        before += 1
        removed += 1
      } else if (!line.startsWith('\\')) {
        before += 1
        after += 1
      }
    }
    body.push(`@@ -${before ? starts[0] : 0},${before} +${after ? starts[1] : 0},${after} @@`, ...(hunk.lines as string[]))
  }
  if (!body.length) return null
  const diff = [
    `diff --git a/${path} b/${path}`,
    ...(kind === 'create' ? ['new file mode 100644'] : kind === 'delete' ? ['deleted file mode 100644'] : []),
    kind === 'create' ? '--- /dev/null' : `--- a/${path}`,
    kind === 'delete' ? '+++ /dev/null' : `+++ b/${path}`,
    ...body,
  ].join('\n')
  return { path, kind, diff, added, removed }
}

export function readShellFileChanges(toolUseResult: unknown): ShellFileChanges | undefined {
  const report = record(record(toolUseResult).bashEditDiff)
  if (!Array.isArray(report.files)) return undefined
  const files = report.files.map(readFile).filter((file): file is ShellFileChange => file !== null)
  if (!files.length) return undefined
  const more = (count(report.moreFiles) ?? 0) + report.files.length - files.length
  return more ? { files, more } : { files }
}

/** The sidecar names no call, so it belongs to a message's result only when there is exactly one. */
export function attachShellFileChanges(results: ToolResultBlock[], toolUseResult: unknown): ToolResultBlock[] {
  if (results.length !== 1) return results
  const fileChanges = readShellFileChanges(toolUseResult)
  return fileChanges ? [{ ...results[0]!, fileChanges }] : results
}
