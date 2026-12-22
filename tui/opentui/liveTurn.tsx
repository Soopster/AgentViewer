/** @jsxImportSource @opentui/react */
// What a running turn is streaming, split by who has to know.
//
// The workspace root needs the turn's *shape*: which live messages exist, whether a tool has a
// result, whether there is any reply text yet. The text itself, and a tool's input as it is typed
// out, matter only to the window or preview drawing them. Holding both in root state re-rendered
// the whole workspace for every flush of a reply, so the content lives here instead: the root
// keeps the shape, and the few components that draw content subscribe to it.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import type { ThreadedBlock, ThreadedMessage } from '../../lib/threading'
import type { ComposerSessions } from '../../lib/composerSessions'
import { liveMessageSessionKey } from './liveTranscriptState'
import { liveTextFlushMs } from './app/timing'
import { turnBurst } from './turnBurst'

/** How far the root's copy may trail what is on screen. Search, the turn outline and copy read
 * that copy, so it catches up on its own while text keeps arriving. */
export const LIVE_SETTLE_MS = 250

// Asked for every message of the turn at every flush; a message is replaced, never edited, so its key stands.
const messageKeys = new WeakMap<ThreadedMessage, string>()
const messageKey = (message: ThreadedMessage): string => {
  let key = messageKeys.get(message)
  if (key === undefined) messageKeys.set(message, key = `${liveMessageSessionKey(message) ?? ''}\u0000${message.uuid}`)
  return key
}

/** The same block with more in it, and nothing a reader of the turn's shape would act on. */
function blockGrew(before: ThreadedBlock, after: ThreadedBlock): boolean {
  if (before === after) return true
  if (before.type === 'text' && after.type === 'text') {
    return Boolean(before.text.trim()) === Boolean(after.text.trim()) && before.subagentActivity === after.subagentActivity
  }
  if (before.type === 'thinking' && after.type === 'thinking') {
    return Boolean(before.thinking.trim()) === Boolean(after.thinking.trim())
      && Boolean(before.reasoning) === Boolean(after.reasoning)
      && before.reasoning?.completed === after.reasoning?.completed
      && before.reasoning?.completedAt === after.reasoning?.completedAt
  }
  return before.type === 'tool_thread' && after.type === 'tool_thread'
    && before.toolUse.id === after.toolUse.id && before.toolUse.name === after.toolUse.name
    && Boolean(before.result) === Boolean(after.result) && before.result?.is_error === after.result?.is_error
}

export function onlyContentGrew(before: ThreadedMessage[], after: ThreadedMessage[]): boolean {
  return before.length === after.length && before.every((message, index) => {
    const next = after[index]!
    return message === next || (messageKey(message) === messageKey(next)
      && message.blocks.length === next.blocks.length
      && message.blocks.every((block, at) => blockGrew(block, next.blocks[at]!)))
  })
}

/** Messages added or filled in, and none taken away, moved or renamed. */
const onlyAdded = (before: ThreadedMessage[], after: ThreadedMessage[]): boolean =>
  after.length >= before.length && before.every((message, index) => message === after[index] || messageKey(message) === messageKey(after[index]!))

type Update = (messages: ThreadedMessage[]) => ThreadedMessage[]
export type LiveTranscriptStore = ReturnType<typeof createLiveTranscriptStore>

export function createLiveTranscriptStore(commit: Dispatch<SetStateAction<ThreadedMessage[]>>, settleMs = LIVE_SETTLE_MS, burst = turnBurst) {
  let latest: ThreadedMessage[] = []
  // The newest version of each message. A removed message keeps its entry until the root's copy
  // has dropped it too: that removal may still be waiting in a transition, and falling back to the
  // older copy would take back text already on screen.
  const newest = new Map<string, ThreadedMessage>()
  const listeners = new Set<() => void>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const current = (messages: ThreadedMessage[]): ThreadedMessage[] => {
    let changed = false
    const next = messages.map((message) => {
      const held = newest.get(messageKey(message)) ?? message
      if (held !== message) changed = true
      return held
    })
    return changed ? next : messages
  }
  const settle = () => { timer = undefined; commit(current) }
  let waiting: Update[] = []
  const commitShape = () => {
    burst.cancel(commitShape)
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    if (!waiting.length) return
    const updates = waiting
    waiting = []
    // An updater, applied to the root's own copy in order, so a removal queued in a transition
    // stays queued with it; the content is then brought up to date by key.
    commit((messages) => current(updates.reduce((held, apply) => apply(held), messages)))
  }
  return {
    /** Same contract as a state setter, so every caller can stay an updater. */
    publish(action: SetStateAction<ThreadedMessage[]>) {
      const apply = typeof action === 'function' ? action : () => action
      const before = latest
      const after = apply(before)
      if (after === before) return
      latest = after
      after.forEach((message, index) => { if (message !== before[index]) newest.set(messageKey(message), message) })
      if (onlyContentGrew(before, after)) {
        timer ??= setTimeout(settle, settleMs)
      } else {
        // A removal is the handover to the saved transcript, and must commit in its caller's transition: what waits
        // goes first, on its own.
        const added = onlyAdded(before, after)
        if (!added) commitShape()
        waiting.push(apply)
        if (added) burst.request(commitShape)
        else commitShape()
      }
      for (const listener of listeners) listener()
    },
    latest: () => latest,
    current,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    /** Drop content for messages neither side holds any more. */
    prune(committed: ThreadedMessage[]) {
      // Everything in `latest` has an entry, so no more entries than that is nothing to drop.
      if (newest.size <= latest.length) return
      const keep = new Set([...committed, ...latest].map(messageKey))
      for (const key of newest.keys()) if (!keep.has(key)) newest.delete(key)
    },
    size: () => newest.size,
    dispose() { clearTimeout(timer); timer = undefined; burst.cancel(commitShape); waiting = [] },
  }
}

/** The root's half: the live messages by shape, and the setter every producer uses. */
export function useLiveTranscript(): [ThreadedMessage[], Dispatch<SetStateAction<ThreadedMessage[]>>, LiveTranscriptStore] {
  const [messages, commit] = useState<ThreadedMessage[]>([])
  const [store] = useState(() => createLiveTranscriptStore(commit))
  useEffect(() => store.prune(messages), [store, messages])
  useEffect(() => () => store.dispose(), [store])
  return [messages, store.publish, store]
}

// Two contexts: every transcript window reads the first, which never changes, while the second
// changes with the conversation the composer belongs to.
const LiveTranscriptContext = createContext<LiveTranscriptStore | null>(null)
type LiveComposer = { sessions: ComposerSessions; ownerKey: string }
const LiveComposerContext = createContext<LiveComposer | null>(null)

export function LiveTurnProvider({ transcript, sessions, ownerKey, children }: LiveComposer & { transcript: LiveTranscriptStore; children: ReactNode }) {
  const composer = useMemo(() => ({ sessions, ownerKey }), [sessions, ownerKey])
  return <LiveTranscriptContext.Provider value={transcript}><LiveComposerContext.Provider value={composer}>{children}</LiveComposerContext.Provider></LiveTranscriptContext.Provider>
}

/** Calls through at most once per flush interval: at once when it has been quiet, else when due.
 * Producers that already batch are not delayed again; ones that do not cannot outrun the screen. */
export function paced(listener: () => void, intervalMs: () => number = liveTextFlushMs): { notify: () => void; cancel: () => void } {
  let last = -Infinity
  let timer: ReturnType<typeof setTimeout> | undefined
  const run = () => { timer = undefined; last = performance.now(); listener() }
  return {
    notify() {
      if (timer !== undefined) return
      // A producer's own flush timer fires a hair early or late; within a millisecond is on time.
      const due = last + intervalMs() - performance.now()
      if (due <= 1) run()
      else timer = setTimeout(run, due)
    },
    cancel() { if (timer !== undefined) clearTimeout(timer); timer = undefined },
  }
}

const nothing = () => () => {}

/** These live messages with everything streamed into them so far. */
export function useLiveContent(messages: ThreadedMessage[], enabled = true): ThreadedMessage[] {
  const store = useContext(LiveTranscriptContext)
  const live = enabled && messages.length > 0 ? store : null
  const held = useRef<ThreadedMessage[]>(messages)
  const subscribe = useCallback((listener: () => void) => {
    if (!live) return nothing()
    const pace = paced(listener)
    const stop = live.subscribe(pace.notify)
    return () => { stop(); pace.cancel() }
  }, [live])
  const read = () => {
    const next = live ? live.current(messages) : messages
    const before = held.current
    if (next.length === before.length && next.every((message, index) => message === before[index])) return before
    return held.current = next
  }
  return useSyncExternalStore(subscribe, read, read)
}

/** A streamed field of the composer's running turn, for the component that draws it. */
export function useLiveComposerValue<T>(name: string, initial: T, enabled = true): T {
  const turn = useContext(LiveComposerContext)
  const composer = enabled ? turn?.sessions : undefined
  const ownerKey = turn?.ownerKey ?? ''
  const subscribe = useCallback((listener: () => void) => {
    if (!composer) return nothing()
    const pace = paced(listener)
    const stop = composer.subscribe(ownerKey, name, pace.notify)
    return () => { stop(); pace.cancel() }
  }, [composer, ownerKey, name])
  const read = () => composer ? composer.get(ownerKey, name, initial) : initial
  return useSyncExternalStore(subscribe, read, read)
}

export const NO_SUBAGENT_TEXT: Record<string, string> = {}
export const useLiveSubagentText = (): Record<string, string> => useLiveComposerValue('liveSubagentText', NO_SUBAGENT_TEXT)
/** Which subagents have said something: all the root lays out by. */
export const speakingSubagents = (text: Record<string, string>): string =>
  Object.keys(text).filter((id) => text[id]!.trim().length > 0).join('\u0000')
