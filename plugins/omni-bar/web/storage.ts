import { createLayoutStore, DEFAULT_OMNI_LAYOUT } from '../layout'

// A new key with the merged header: the old layout is left where it was.
const KEY = 'brumby:omniBarLayout:v2'

// On the Web the bar is the header. The branch is in the composer, the session
// in its tab and New in the sidebar, so those start off; each can be turned on.
const ON = new Set(['history', 'search-box', 'files', 'linked-pr', 'usage', 'stop', 'attention'])
export const WEB_DEFAULT_LAYOUT = DEFAULT_OMNI_LAYOUT.map((item) => ({ id: item.id, enabled: ON.has(item.id) }))

/** The Web keeps its own layout in the browser; reads and writes tolerate storage being unavailable. */
export const omniLayoutStore = createLayoutStore(
  {
    read: () => {
      try {
        return JSON.parse(window.localStorage.getItem(KEY) ?? 'null') ?? WEB_DEFAULT_LAYOUT
      } catch {
        return WEB_DEFAULT_LAYOUT
      }
    },
    write: (layout) => {
      try {
        window.localStorage.setItem(KEY, JSON.stringify(layout))
      } catch {
        /* private window */
      }
    },
  },
  WEB_DEFAULT_LAYOUT,
)
