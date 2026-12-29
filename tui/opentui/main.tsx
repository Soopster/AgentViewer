// TUI entry. React's production build is installed before anything imports
// React (see reactProduction.ts), so the app itself loads dynamically.
import './reactProduction'
import { compileLessEagerly } from './isolateMemory'
import { startTranscriptWorkerEarly } from './transcriptWorkerProcess'
import { scrubInheritedAgentIdentity } from '../../lib/inheritedIdentityEnv.mjs'
import { dropTuiAllocatorEnv } from '../../lib/tuiAllocatorEnv.mjs'
import { applyPluginSettings } from '../../lib/plugins/enablement'
import { readPluginSettingsFile } from '../../lib/plugins/settingsFile'

// `npm run tui:dev` bypasses bin/brumby.mjs, so this entry scrubs too.
scrubInheritedAgentIdentity()
dropTuiAllocatorEnv()
applyPluginSettings(readPluginSettingsFile())
compileLessEagerly()
if (process.env.BRUMBY_TUI_BULK_READ_HELPER === '1') {
  // This program again, started by bulkReadClient.ts for one job. It ends when its parent lets go of it.
  await import('./bulkReadProcess')
  await new Promise(() => {})
}
if (process.env.BRUMBY_TUI_SELF_TEST !== undefined) {
  const { selfTest } = await import('./selfTest')
  await selfTest(process.env.BRUMBY_TUI_SELF_TEST.split(',').filter(Boolean)).then(() => process.exit(0), (error) => { console.error(error); process.exit(1) })
}
startTranscriptWorkerEarly()

// The user's mods join the plugin catalog before anything builds a table from it.
const { installTuiLocalPlugins } = await import('./shell/localPlugins')
installTuiLocalPlugins()

await import('./start')
