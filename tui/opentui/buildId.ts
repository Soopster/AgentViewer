declare const BRUMBY_TUI_BUILD: string | undefined
/**
 * Which build of the TUI this is (scripts/buildTuiBundle.ts). Empty when it runs from source, where
 * nothing says whether the code is what it was a moment ago.
 */
export const TUI_BUILD: string = process.env.BRUMBY_TUI_BUILD_ID || (typeof BRUMBY_TUI_BUILD === 'string' ? BRUMBY_TUI_BUILD : '')
/** Whether an unchanged transcript opens from disk (preparedDelivery.ts) rather than being read again. */
export const PREPARED_TRANSCRIPTS = Boolean(TUI_BUILD) && process.env.BRUMBY_PREPARED_TRANSCRIPTS !== '0'
