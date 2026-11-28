import React, { useReducer, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Session } from '../lib/types'
import { initialViewerNavigation, viewerNavigationReducer, viewerSessionKey } from '../components/viewer-navigation/model'
import { useSpaces } from '../components/spaces/useSpaces'
import { useWorkspaceNavigation } from '../components/spaces/useWorkspaceNavigation'
import { SidebarSpaces, SpacesManager, WorkspaceBar, useSpacesShortcuts, type SpacesManagerRequest } from '../components/spaces/SpacesUi'

// The Web's Spaces surfaces over the real /api/spaces route, with the navigation reducer
// standing in for the page: each workspace keeps its own tabs.
const session = (id: string): Session => ({ sessionId: id, provider: 'claude', summary: `Session ${id}` })
function Fixture() {
  const spaces = useSpaces(true)
  const [navigation, dispatch] = useReducer(viewerNavigationReducer, undefined, initialViewerNavigation)
  const [scope, setScope] = useState<'all' | 'project'>('all')
  useWorkspaceNavigation({ spaces, navigation, restore: (tabs, pinned, location) => dispatch({ type: 'restore', tabs, pinned, location }), scope, setScope })
  const [manager, setManager] = useState<SpacesManagerRequest | null>(null)
  useSpacesShortcuts(spaces, setManager)
  const badges = new Map<string, string>()
  return <div style={{ display: 'flex' }}>
    <aside style={{ width: 260 }}><SidebarSpaces spaces={spaces} badges={badges} onManage={setManager} /></aside>
    <main style={{ flex: 1 }}>
      <WorkspaceBar spaces={spaces} badges={badges} onManage={setManager} />
      <div aria-label="Session tabs">{navigation.tabs.map(tab => <span key={viewerSessionKey(tab)} data-testid="session-tab">{tab.sessionId}</span>)}</div>
      <div data-testid="selected">{navigation.location.kind === 'session' ? navigation.location.key : 'none'}</div>
      {['s1', 's2', 's3'].map(id => <button key={id} onClick={() => dispatch({ type: 'session', session: session(id), target: null })}>Open {id}</button>)}
      {manager ? <SpacesManager spaces={spaces} request={manager} projectDirs={[]} onClose={() => setManager(null)} /> : null}
    </main>
  </div>
}
createRoot(document.getElementById('root')!).render(<Fixture />)
