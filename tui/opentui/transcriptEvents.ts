// One native listener per renderer event. Copy the subscriber list on
// subscription changes so a frame allocates nothing and callbacks can safely
// remove themselves without skipping the next pane.
type Listener = () => void
type Source = {
  on(event: string, callback: Listener): unknown
  off(event: string, callback: Listener): unknown
}
type Channel = { listeners: Listener[]; emit: Listener }
const channels = new WeakMap<Source, Map<string, Channel>>()

export function subscribeTranscriptEvent(source: Source, event: string, listener: Listener) {
  let events = channels.get(source)
  if (!events) channels.set(source, (events = new Map()))
  let channel = events.get(event)
  if (!channel) {
    const created: Channel = {
      listeners: [],
      emit() {
        for (const read of created.listeners) read()
      },
    }
    events.set(event, (channel = created))
    source.on(event, created.emit)
  }
  channel.listeners = [...channel.listeners, listener]
  let active = true
  return () => {
    if (!active) return
    active = false
    const index = channel.listeners.indexOf(listener)
    channel.listeners = [...channel.listeners.slice(0, index), ...channel.listeners.slice(index + 1)]
    if (channel.listeners.length) return
    source.off(event, channel.emit)
    events.delete(event)
  }
}
