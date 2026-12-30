import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { useLiveSlashCommands } from '../components/message-view/useLiveSlashCommands'
import type { SlashCommandSuggestion } from '../lib/slashCommands'
import type { Session } from '../lib/types'

const requests: Array<{ url: string; resolve: (body: unknown, status?: number) => void }> = []
const warming: Array<() => void> = []
Object.assign(window, {
  __requests: requests,
  __warmed: () => warming.forEach((done) => done()),
  fetch: (url: string) =>
    new Promise<Response>((resolve) => {
      requests.push({
        url,
        resolve: (body, status = 200) => resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })),
      })
    }),
})
function Fixture() {
  const [session, setSession] = useState<Session | null>(null)
  const [commands, setCommands] = useState<SlashCommandSuggestion[]>([])
  const load = useLiveSlashCommands(session, setCommands)
  return (
    <>
      <button onClick={() => setSession({ sessionId: 'a', provider: 'claude' })}>A</button>
      <button onClick={() => setSession({ sessionId: 'b', provider: 'claude' })}>B</button>
      <button
        onClick={() =>
          load(
            new Promise<void>((resolve) => {
              warming.push(resolve)
            }),
          )
        }
      >
        Focus
      </button>
      <button onClick={() => load()}>Pick</button>
      <output>{commands.map((entry) => entry.command).join(' ')}</output>
    </>
  )
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Fixture />
  </StrictMode>,
)
