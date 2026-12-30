import React from 'react'
import { createRoot } from 'react-dom/client'
import { ApplicationPluginHost } from '../components/shell/ApplicationPluginHost'
import { dispatchPluginCommand } from '../lib/plugins/commandBus'

// The real application host with no session selected: What's new in Brumby
// and whatever its Try it opens.
function Fixture() {
  return (
    <>
      <ApplicationPluginHost sessions={[]} selectedSession={null} />
      <button onClick={() => dispatchPluginCommand('feature-guide')}>Open guide</button>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Fixture />)
