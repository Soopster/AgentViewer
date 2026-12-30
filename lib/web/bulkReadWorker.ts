import { serveBulkReads } from '../bulkReadServer'
import { CLAUDE_BULK_READS, type BulkReadName } from '../claudeBulkReads'
import { sayEntryName } from './processEntry'

// Started twice, as lib/plugins/services/nodeWorker.ts is.
if (!sayEntryName(import.meta.url)) {
  serveBulkReads(
    ({ name, input }: { name: BulkReadName; input: unknown }) => CLAUDE_BULK_READS[name](input as never),
    () => {
      globalThis.gc?.()
    },
  )
}
