import { serveBulkReads } from '../bulkReadServer'
import { CLAUDE_BULK_READS, type BulkReadName } from '../claudeBulkReads'
import { dropTuiAllocatorEnv } from '../tuiAllocatorEnv.mjs'
import { sayEntryName } from './processEntry'

// Started twice, as lib/plugins/services/nodeWorker.ts is.
if (!sayEntryName()) {
  dropTuiAllocatorEnv()
  serveBulkReads(
    ({ name, input }: { name: BulkReadName; input: unknown }) => CLAUDE_BULK_READS[name](input as never),
    () => {
      ;(globalThis as { Bun?: { gc(sync: boolean): void } }).Bun?.gc(true)
    },
  )
}
