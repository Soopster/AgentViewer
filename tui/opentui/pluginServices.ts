// Plugin services in the terminal: in the worker process, so no plugin's data counts as the app's.
import { createPluginServices } from '../../lib/plugins/services/client'
import { startWorker } from './workerProcess'

export const pluginService = createPluginServices(() => startWorker('tui/opentui/pluginServiceWorker'))
