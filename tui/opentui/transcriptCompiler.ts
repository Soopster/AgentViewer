// Only the attached daemon owns provider clients. Read and compile its
// display snapshot here so the parent never receives the raw transcript.
import { readTuiSessionDetailSource, wantTuiEarlierHistory } from '../../lib/tui/reads'
import { isRemoteAttached } from '../../lib/tui/remote'
import { installLocalPluginBlocks } from '../../lib/plugins/blockContributionsLocal'
import { localPluginDiscovery } from '../../lib/plugins/localPlugins'
import { applyPluginSettings } from '../../lib/plugins/enablement'
import { registerBlockParser, patternBlockParser } from '../../lib/blockRegistry'
import { SPEC_KIT_BLOCK } from '../../lib/specKit/block'
import { COMPOUND_BLOCK } from '../../lib/compound/block'
import { buildDisplayRows } from './transcriptDisplay'
import { TranscriptPages } from './transcriptPages'
import type { CompileRequest } from './transcriptCompilerClient'

installLocalPluginBlocks()
registerBlockParser(patternBlockParser('spec-kit.context', SPEC_KIT_BLOCK, 'spec-kit')!)
registerBlockParser(patternBlockParser('compound-engineering.context', COMPOUND_BLOCK, 'compound-engineering')!)
process.on('disconnect', () => process.exit(0))
process.on('message', async (request: CompileRequest) => {
  try {
    applyPluginSettings(request.settings)
    localPluginDiscovery()
    if (!isRemoteAttached()) throw new Error('No daemon attached')
    wantTuiEarlierHistory(request.query.session, request.earlier)
    const { rawMessages } = await readTuiSessionDetailSource(request.query.session)
    const rows = await buildDisplayRows(rawMessages, request.query)
    const document = await new TranscriptPages().compile(rows, request.query)
    process.send!({ document })
    setImmediate(() => (globalThis as unknown as { Bun: { shrink(): void } }).Bun.shrink())
  } catch {
    process.send!({})
  }
})
