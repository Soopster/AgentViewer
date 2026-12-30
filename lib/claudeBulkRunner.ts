// Where the reads of lib/claudeBulkReads.ts run, when not where they are asked for. On its own, so that
// installing one does not load the Claude SDK.

/** Undefined when the read could not be run there at all; a read that failed throws. */
export type ClaudeBulkRunner = (name: string, input: unknown, bytes: number) => Promise<{ value: unknown } | undefined>

declare global {
  // One for the process: the web server has a copy of this module for each of its bundles.
  // eslint-disable-next-line no-var
  var __brumbyClaudeBulkRunner: { run: ClaudeBulkRunner; from: number } | undefined
}

/** Below this a transcript is read sooner than it is handed over. */
export const WORTH_HANDING_OVER = 1_000_000
export function installClaudeBulkRunner(run: ClaudeBulkRunner, from = WORTH_HANDING_OVER): void {
  globalThis.__brumbyClaudeBulkRunner = { run, from }
}
export const claudeBulkReadsHandedOver = (bytes: number) =>
  bytes >= (globalThis.__brumbyClaudeBulkRunner?.from ?? Infinity) && globalThis.__brumbyClaudeBulkRunner !== undefined
export const runClaudeBulkRead: ClaudeBulkRunner = async (name, input, bytes) => globalThis.__brumbyClaudeBulkRunner?.run(name, input, bytes)
