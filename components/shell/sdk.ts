// What a Web plugin view may import from the host besides components/ui and the
// heavier toolkits (sdkDiff, sdkCode). Light: no renderer or highlighter here.
// Read on a timer with `usePolledRead`, never a bare interval: it renders only when the answer differs.
export { steady, usePolledRead, useSteadyState } from '../../lib/plugins/steady'
export { isDocked, shouldIgnoreDockedKey, type SurfaceVariant } from '../surfaceVariant'
/** The Web's selection key for a session: rows, tabs and dashboards compare by it. */
export { sessionSelectionKey } from '../session-catalog/selectionKey'

// The reader's code theme, so a plugin that draws code matches the transcript's.
export { useCodeTheme } from '../CodeThemeContext'
export { codeStyleToHighlightsTheme, getCodeThemeStyle } from '../../lib/codeThemeStyles'

// Draw a tool call with a card of the plugin's own (the host's native cards register the same way).
export { registerToolCard, type ToolCardComponent } from '../message-view/toolCardRegistry'
