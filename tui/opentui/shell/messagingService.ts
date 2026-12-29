import { listTuiAddressableSessions } from '../../../lib/tui/service'
import { pluginService } from '../pluginServices'

/** Listing every account's sessions brings each provider's reader; which of them have a turn running is known here. */
export const listAddressable = (exclude?: string) => listTuiAddressableSessions(exclude, () => pluginService('messaging').listRecentSessions())
