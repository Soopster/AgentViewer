// Where the reads of lib/claudeBulkReads.ts run, when not where they are asked for. On its own, so that
// installing one does not load the Claude SDK.

/** Undefined when the read could not be run there at all; a read that failed throws. */
export type ClaudeBulkRunner = (name: string, input: unknown) => Promise<{ value: unknown } | undefined>

let runner: ClaudeBulkRunner | null = null
export function installClaudeBulkRunner(next: ClaudeBulkRunner | null): void { runner = next }

/** Below this a transcript is read sooner than it is handed over. */
export const WORTH_HANDING_OVER = 1_000_000
export const claudeBulkReadsHandedOver = (bytes: number) => runner !== null && bytes >= WORTH_HANDING_OVER
export const runClaudeBulkRead: ClaudeBulkRunner = async (name, input) => runner?.(name, input)
