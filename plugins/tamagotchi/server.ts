import { PLUGIN_API_VERSION } from '../../lib/plugins/types'
import type { PluginBehaviorModule } from '../../lib/plugins/behavior'
import { observeTurn } from './signals'
import { petStore } from '../../lib/tamagotchi/store'

export const behavior: PluginBehaviorModule = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'tamagotchi',
  async afterTurn({ target, startedAt, readMessages, signal }) {
    if (startedAt === undefined) return
    const store = petStore()
    const pet = await store.read()
    if (!pet || startedAt < pet.hatchedAt) return
    signal.throwIfAborted()
    const turn = observeTurn(await readMessages(250), startedAt, target.provider)
    if (turn) await store.turn(target, turn, signal)
  },
  async runtimeEvent({ event, signal }) {
    if (event.type !== 'ui.interaction' || !event.interaction) return
    await petStore().interaction(event.at, signal)
  },
}
