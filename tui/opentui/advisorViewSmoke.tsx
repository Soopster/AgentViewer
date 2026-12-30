/** @jsxImportSource @opentui/react */
// The Advisor panel: settings step with the arrow keys and write through the service, the history and its stats
// show, and asking takes two presses because it sends the session's context to another model.
import React, { useState } from 'react'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'
import { module } from '../../plugins/advisor/tui'
import { DEFAULT_ADVISOR_CONFIG, normalizeAdvisorConfig, type AdvisorConfig } from '../../lib/advisor/config'
import type { AdvisorAskInput, AdvisorSnapshot } from '../../lib/plugins/advisor'

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

let config: AdvisorConfig = { ...DEFAULT_ADVISOR_CONFIG }
let proposals = [
  { id: 'p1', at: Date.now(), setting: 'maxCallsPerSession', value: '10', reason: 'Five calls ran out mid-task' },
  { id: 'p2', at: Date.now(), setting: 'planGate', value: 'on', reason: 'Plans keep going unchecked' },
]
const calls: string[] = []
const inserted: string[] = []
const now = Date.now()
const snapshot = (): AdvisorSnapshot => ({
  config,
  remaining: 4,
  proposals,
  stats: { consultations: 2, sound: 1, adopted: 1, rejected: 0, validated: { adopted: { passed: 1, total: 1 }, rejected: { passed: 0, total: 0 } } },
  history: [
    {
      adviceId: 'a1',
      at: now - 120_000,
      advisor: 'codex/gpt-x',
      asking: 'claude/opus',
      trigger: 'tool',
      followUp: false,
      ms: 900,
      sound: false,
      outcome: { adopted: true, validationPassed: true },
    },
  ],
})
const services = {
  repository: { cwd: '/repo', sessionId: 'S1' },
  session: { session: { sessionId: 'S1', provider: 'claude' } },
  advisor: {
    read: async () => snapshot(),
    configure: async (change: Record<string, unknown>) => {
      calls.push(`configure:${JSON.stringify(change)}`)
      config = normalizeAdvisorConfig({ ...config, ...change })
      return config
    },
    resolve: async (id: string, accept: boolean) => {
      calls.push(`resolve:${id}:${accept}`)
      proposals = proposals.filter((p) => p.id !== id)
      return config
    },
    ask: async (input: AdvisorAskInput) => {
      calls.push(`ask:${input.cwd}:${input.session?.provider}:${input.session?.sessionId}`)
      return { text: 'Verdict: sound\nLooks fine.', adviceId: 'a2' }
    },
  },
  composer: {
    insertText: (text: string) => {
      inserted.push(text)
    },
  },
}

let keys: (key: any) => boolean | void = () => false
let closed = 0
const View = module.views.advisor as any
const size = { width: 120, height: 34 }
function Host() {
  const store = React.useRef(new Map<string, unknown>())
  const scoped = <T,>(name: string, initial: T) => {
    const [value, setValue] = useState<T>(() => (store.current.has(name) ? (store.current.get(name) as T) : initial))
    return [
      value,
      (next: T | ((previous: T) => T)) =>
        setValue((previous) => {
          const resolved = typeof next === 'function' ? (next as (p: T) => T)(previous) : next
          store.current.set(name, resolved)
          return resolved
        }),
    ] as const
  }
  return (
    <View
      services={services}
      theme={DARK_THEME}
      width={size.width}
      height={size.height}
      placement="window"
      zIndex={1}
      focused
      useState={scoped}
      registerKeys={(h: any) => {
        if (h) keys = h
      }}
      close={() => {
        closed++
      }}
      setCapture={() => {}}
    />
  )
}
const t = await testRender(<Host />, size)
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 60))
  })
const press = async (name: string, extra: Record<string, unknown> = {}) => {
  await act(async () => {
    keys({ name, sequence: name, ctrl: false, shift: false, ...extra })
    await new Promise((r) => setTimeout(r, 40))
  })
  await t.flush?.()
}
const frame = async () => {
  await settle()
  await t.renderOnce()
  return t.captureCharFrame()
}

let screen = await frame()
assert(screen.includes('Advisor') && screen.includes('4 calls left here'), "the header names the view and this session's allowance")
assert(screen.includes('Redact secrets') && screen.includes('Repository changes sent') && screen.includes('summary'), 'every setting is a row with its value')
assert(screen.includes('2 consultations') && screen.includes('adopted 1/1') && screen.includes('codex/gpt-x'), 'history and stats show')

// An agent's suggestion is shown and changes nothing until a press: n dismisses, y accepts (the service applies it).
assert(
  screen.includes('Agent suggests maxCallsPerSession = 10') && screen.includes('Five calls ran out') && screen.includes('1 more'),
  'the suggestion and its reason show',
)
assert(!calls.some((c) => c.startsWith('configure') || c.startsWith('resolve')), 'showing a suggestion changes nothing')
await press('n')
assert(calls.at(-1) === 'resolve:p1:false', 'n dismisses the first suggestion')
await press('y')
assert(calls.at(-1) === 'resolve:p2:true', 'y accepts the next one')
screen = await frame()
assert(!screen.includes('Agent suggests'), 'resolved suggestions leave the panel')
calls.length = 0

// The first row is the advisor: → steps auto → claude and writes it.
await press('right')
assert(calls.includes('configure:{"advisor":{"provider":"claude"}}'), '→ writes the next advisor choice')
await press('left')
assert(calls.at(-1) === 'configure:{"advisor":null}', '← steps back to auto')

// Move to "Conversation sent" (third row) and Repository changes (fourth): values cycle through their choices.
await press('j')
await press('j')
await press('j')
await press('left')
assert(calls.at(-1) === 'configure:{"gitContext":"none"}', 'a row steps through its choices and wraps')
await press('j')
await press('j')
await press('return')
screen = await frame()
assert(calls.at(-1) === 'configure:{"redactSecrets":false}' && screen.includes('Redact secrets'), 'a flag toggles')

// Asking takes two presses and carries the session.
await press('a')
screen = await frame()
assert(!calls.some((c) => c.startsWith('ask:')), 'one a asks nothing')
assert(screen.includes('Press again'), 'the first press says what the second will do')
await press('a')
screen = await frame()
assert(calls.includes('ask:/repo:claude:S1'), 'the second press asks, naming the session and its provider')
assert(screen.includes('ADVICE') && screen.includes('Looks fine.'), 'the answer shows')
await press('c')
assert(inserted.length === 1 && inserted[0]!.includes('Looks fine.'), 'c hands the advice to the composer')

await press('escape')
assert(closed === 1, 'Escape closes')
t.renderer.destroy?.()
console.log('advisorViewSmoke ok')
process.exit(0)
