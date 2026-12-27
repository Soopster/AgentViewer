declare const AGENT_VIEWER_TUI_BUILD: string | undefined
/**
 * Which build of the TUI this is (scripts/buildTuiBundle.ts). Empty when it runs from source, where
 * nothing says whether the code is what it was a moment ago.
 */
export const TUI_BUILD: string = process.env.AGENT_VIEWER_TUI_BUILD_ID || (typeof AGENT_VIEWER_TUI_BUILD === 'string' ? AGENT_VIEWER_TUI_BUILD : '')
/** Whether an unchanged transcript opens from disk (preparedDelivery.ts) rather than being read again. */
export const PREPARED_TRANSCRIPTS = Boolean(TUI_BUILD) && process.env.AGENT_VIEWER_PREPARED_TRANSCRIPTS !== '0'
