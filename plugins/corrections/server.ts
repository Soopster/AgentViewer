import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBehaviorModule } from '../../lib/plugins/behavior'
import { nativeCorrections } from '../../lib/corrections/service'

// Detection never blocks or rewrites the person's message: a failure here is swallowed rather than failing a turn.
const quietly = async (work: () => Promise<unknown>, signal: AbortSignal) => {
  try {
    await work()
  } catch (error) {
    if (signal.aborted) throw error
  }
}

export const behavior: PluginBehaviorModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'corrections',
  async beforeTurn(context) {
    try {
      const message = await nativeCorrections.recall(context)
      if (message) return { action: 'patch', body: { message } }
    } catch (error) {
      if (context.signal.aborted) throw error
    }
  },
  async afterTurn(context) {
    await quietly(() => nativeCorrections.noteTurn(context), context.signal)
  },
  async beforeSteer(context) {
    await quietly(() => nativeCorrections.noteSteer(context), context.signal)
  },
}
