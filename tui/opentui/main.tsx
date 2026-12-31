// TUI entry. React's production build is installed before anything imports
// React (see reactProduction.ts), so the app itself loads dynamically.
import './reactProduction'
import { compileLessEagerly } from './isolateMemory'
import { runTranscriptProcess, startTranscriptWorkerEarly, TRANSCRIPT_PROCESS } from './transcriptWorkerProcess'
import { runWorkerProcess, WORKER_PROCESS } from './workerProcess'
import { scrubInheritedAgentIdentity } from '../../lib/inheritedIdentityEnv.mjs'
import { dropTuiAllocatorEnv } from '../../lib/tuiAllocatorEnv.mjs'
import { applyPluginSettings } from '../../lib/plugins/enablement'
import { readPluginSettingsFile } from '../../lib/plugins/settingsFile'

// `bun run tui:dev` bypasses bin/brumby.mjs, so this entry scrubs too.
scrubInheritedAgentIdentity()
dropTuiAllocatorEnv()
applyPluginSettings(readPluginSettingsFile())
compileLessEagerly()
if (process.env.BRUMBY_TUI_BULK_READ_HELPER === '1') {
  // This program again, started by bulkReadClient.ts for one job. It ends when its parent lets go of it.
  await import('./bulkReadProcess')
  await new Promise(() => {})
}
if (process.env[TRANSCRIPT_PROCESS] === '1') {
  await runTranscriptProcess()
  await new Promise(() => {})
}
if (process.env[WORKER_PROCESS] === '1') {
  runWorkerProcess()
  await new Promise(() => {})
}
if (process.env.BRUMBY_TUI_SELF_TEST !== undefined) {
  const { selfTest } = await import('./selfTest')
  await selfTest(process.env.BRUMBY_TUI_SELF_TEST.split(',').filter(Boolean)).then(
    () => process.exit(0),
    (error) => {
      console.error(error)
      process.exit(1)
    },
  )
}
if (process.argv[2] === 'chat') {
  try {
    const { runNativeChat } = await import('./nativeChat')
    await runNativeChat(process.argv.slice(3))
    process.exit(0)
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exit(1)
  }
}
startTranscriptWorkerEarly()

// The user's mods join the plugin catalog before anything builds a table from it.
const { installTuiLocalPlugins } = await import('./shell/localPlugins')
installTuiLocalPlugins()

await import('./start')
