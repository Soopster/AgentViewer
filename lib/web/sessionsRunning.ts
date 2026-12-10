import { sharedJson } from './poll'

/** The live-turn registry. The sidebar, spaces, plugin host and desk all ask for it. */
export const readSessionsRunning = () => sharedJson('/api/sessions/running', 4000)
