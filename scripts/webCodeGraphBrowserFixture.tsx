import React from 'react'
import { createRoot } from 'react-dom/client'
import { module } from '../plugins/code-graph/web'
import { webCodeGraph } from '../components/shell/codeGraphService'

// The real Web view and the real fetch shim; the page is served by the smoke, which answers /api/code-graph from the route.
const CodeGraph = module.views['code-graph']!
const cwd = new URLSearchParams(location.search).get('cwd') ?? ''
createRoot(document.getElementById('root')!).render(
  <CodeGraph
    pluginId="code-graph"
    surfaceId="code-graph"
    instanceId="x"
    placement="window"
    target={{ sessionKey: null, cwd }}
    services={{ 'code-graph': webCodeGraph, repository: { cwd, sessionId: null } } as never}
    useState={((_name: string, initial: unknown) => React.useState(initial)) as never}
    onDispose={() => () => {}}
    close={() => {}}
  />,
)
