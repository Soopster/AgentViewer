// TUI entry. React's production build is installed before anything imports
// React (see reactProduction.ts), so the app itself loads dynamically.
import './reactProduction'
import { scrubInheritedAgentIdentity } from '../../lib/inheritedIdentityEnv.mjs'
import { dropTuiAllocatorEnv } from '../../lib/tuiAllocatorEnv.mjs'
import { applyPluginSettings } from '../../lib/plugins/enablement'
import { readPluginSettingsFile } from '../../lib/plugins/settingsFile'

// `npm run tui:dev` bypasses bin/agent-viewer.mjs, so this entry scrubs too.
scrubInheritedAgentIdentity()
dropTuiAllocatorEnv()
applyPluginSettings(readPluginSettingsFile())

// The user's mods join the plugin catalog before anything builds a table from it.
const { installTuiLocalPlugins } = await import('./shell/localPlugins')
installTuiLocalPlugins()

await import('./start')
