import React, { useReducer, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Session } from '../lib/types'
import { initialBrumbyNavigation, brumbyNavigationReducer, brumbySessionKey } from '../components/brumby-navigation/model'
import { useSpaces } from '../components/spaces/useSpaces'
import { useWorkspaceNavigation } from '../components/spaces/useWorkspaceNavigation'
import { SidebarSpaces, SpacesManager, WorkspaceBar, useSpacesShortcuts, type SpacesManagerRequest } from '../components/spaces/SpacesUi'
import { WorkspaceOverview } from '../components/spaces/WorkspaceOverview'
import type { WebWorkspaceTab } from '../lib/spaces/web'
import { WebViewStudio } from '../components/message-view/WebViewStudio'
import { useWebViews } from '../components/message-view/useWebViews'
import { publishWebViewStyle, webViewStyleOf } from '../components/message-view/webViewStyle'
import { useWebShellOverview } from '../components/shell/shellOverviewService'
import { widgets } from '../plugins/omni-bar/web'
import { omniLayoutStore } from '../plugins/omni-bar/web/storage'

// Space switching is opt-in on the Web's merged header.
omniLayoutStore.set(omniLayoutStore.get().map((item) => (item.id === 'spaces' ? { ...item, enabled: true } : item)))

// The Web's Spaces surfaces over the real /api/spaces route, with the navigation reducer
// standing in for the page: each workspace keeps its own tabs.
const session = (id: string): Session => ({ sessionId: id, provider: 'claude', summary: `Session ${id}` })
function Fixture() {
  const spaces = useSpaces(true)
  const [navigation, dispatch] = useReducer(brumbyNavigationReducer, undefined, initialBrumbyNavigation)
  const [scope, setScope] = useState<'all' | 'project'>('all')
  const reveal = useWorkspaceNavigation({
    spaces,
    navigation,
    restore: (tabs, pinned, location) => dispatch({ type: 'restore', tabs, pinned, location }),
    scope,
    setScope,
  })
  const [manager, setManager] = useState<SpacesManagerRequest | null>(null)
  const open = (tab: WebWorkspaceTab, workspaceId: string) => {
    const show = () => dispatch({ type: 'session', session: tab as Session, target: null })
    if (!reveal(tab, show, workspaceId)) show()
  }
  const [studio, setStudio] = useState(false)
  const library = useWebViews()
  useSpacesShortcuts(spaces, setManager)
  const overview = useWebShellOverview({
    openPalette: () => {},
    newSession: () => {},
    openSpaces: () => setManager({ quickSwitch: true }),
    spaces: spaces.loaded ? { name: spaces.activeSpace?.name, workspace: spaces.activeWorkspace?.name } : undefined,
  })
  const OmniBar = widgets.widgets.overview
  const badges = new Map<string, string>()
  return (
    <div style={{ display: 'flex' }}>
      <aside style={{ width: 260 }}>
        <SidebarSpaces spaces={spaces} badges={badges} onManage={setManager} />
      </aside>
      <main style={{ flex: 1 }}>
        <OmniBar slot="top-bar" services={{ 'shell-overview': overview }} />
        <WorkspaceBar spaces={spaces} badges={badges} onManage={setManager} />
        <button onClick={() => setStudio(true)}>Open View Studio</button>
        <div aria-label="Session tabs">
          {navigation.tabs.map((tab) => (
            <span key={brumbySessionKey(tab)} data-testid="session-tab">
              {tab.sessionId}
            </span>
          ))}
        </div>
        <div data-testid="selected">{navigation.location.kind === 'session' ? navigation.location.key : 'none'}</div>
        {['s1', 's2', 's3'].map((id) => (
          <button key={id} onClick={() => dispatch({ type: 'session', session: session(id), target: null })}>
            Open {id}
          </button>
        ))}
        {['s1', 's2', 's4'].map((id) => (
          <button
            key={id}
            onClick={() => {
              const show = () => dispatch({ type: 'session', session: session(id), target: null })
              if (!reveal(session(id), show)) show()
            }}
          >
            Go to {id}
          </button>
        ))}
        {manager?.overview ? (
          <WorkspaceOverview
            spaces={spaces}
            activeTabs={navigation.tabs}
            activeKey={navigation.location.kind === 'session' ? navigation.location.key : null}
            onOpenSession={open}
            onManage={setManager}
            onClose={() => setManager(null)}
          />
        ) : manager ? (
          <SpacesManager
            spaces={spaces}
            request={manager}
            projectDirs={[]}
            badges={badges}
            activeTabs={navigation.tabs}
            onOpenSession={open}
            onClose={() => setManager(null)}
          />
        ) : null}
        {studio ? (
          <WebViewStudio library={library} apply={(spec, base) => publishWebViewStyle(webViewStyleOf(spec, base))} onClose={() => setStudio(false)} />
        ) : null}
      </main>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Fixture />)
