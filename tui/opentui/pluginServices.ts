// Plugin services in the terminal: in the worker process, so no plugin's data counts as the app's.
import { createPluginServices } from '../../lib/plugins/services/client'
import { startWorker } from './workerProcess'

/** The process it runs in is 20MB and starts in 60ms, so it is not kept for a poll 15s from now. */
const IDLE_MS = 3_000

export const pluginService = createPluginServices(() => startWorker('tui/opentui/pluginServiceWorker'), IDLE_MS)
