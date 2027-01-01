import { bg, bold, fg, StyledText, TextRenderable, type CliRenderer, type KeyEvent } from '@opentui/core'
import type { ThreadedMessage } from '../../lib/threading'
import { chatTheme, clean, print } from './nativeChatTranscript'
import { providerKey, type ChatProvider } from './nativeChatProvider'
import { textWidth, fitText } from './textLayout'

export type ChatTarget = ChatProvider & { sessionId?: string; cwd?: string; title?: string }
export type Tab = {
  target: () => ChatTarget
  label: (showProvider: boolean) => string
  busy: () => boolean
  reading: () => boolean
  show: () => void
  hide: () => void
  destroy: () => void
  key: (event: KeyEvent) => void
  start: (history: ThreadedMessage[], first: boolean) => Promise<void>
}
export type ChatTabs = {
  paint: () => number
  open: (target: ChatTarget, history?: ThreadedMessage[]) => Promise<void>
  switchProvider: (target: ChatProvider) => void
  focusSession: (target: ChatTarget) => boolean
  close: () => void
}

export function chatTabs(renderer: CliRenderer, create: (target: ChatTarget, tabs: ChatTabs) => Tab) {
  const tabs: Tab[] = []
  const strip = new TextRenderable(renderer, { height: 0, width: '100%', wrapMode: 'none', flexShrink: 0 })
  renderer.root.add(strip)
  let current: Tab
  const hits: { start: number; end: number; tab: Tab }[] = []
  strip.selectable = false
  strip.onMouseDown = (event) => {
    if (event.button !== 0 || current.reading()) return
    const x = event.x - strip.x
    const hit = hits.find((range) => x >= range.start && x < range.end)
    if (hit && hit.tab !== current) {
      event.stopPropagation()
      focus(hit.tab)
    }
  }
  function paint() {
    if (renderer.isDestroyed) return 0
    hits.length = 0
    renderer.useMouse = tabs.length > 1
    strip.height = tabs.length > 1 ? 1 : 0
    if (tabs.length < 2) {
      strip.content = ''
      return 0
    }
    const theme = chatTheme(renderer)
    const count = Math.min(tabs.length, Math.max(1, Math.floor(renderer.width / 15)))
    const start = Math.min(tabs.length - count, Math.max(0, tabs.indexOf(current) - Math.floor(count / 2)))
    const mixed = tabs.some((tab) => providerKey(tab.target()) !== providerKey(current.target()))
    const labels = tabs
      .slice(start, start + count)
      .map((tab, i) => (tab === current ? '› ' : '  ') + (start + i + 1) + ' ' + clean(tab.label(mixed)).replace(/\s+/g, ' '))
    const widths = labels.map((label) => textWidth(label))
    const available = renderer.width - 3 * (count - 1)
    let cap = Math.min(54, available)
    while (cap > 1 && widths.reduce((sum, w) => sum + Math.min(w, cap), 0) > available) cap--
    const parts = []
    let x = 0
    for (const [i, label] of labels.entries()) {
      const tab = tabs[start + i]!
      if (i) {
        parts.push(fg(theme.dim)(' │ '))
        x += 3
      }
      const name = fitText(label, cap).trimEnd()
      const end = x + textWidth(name)
      hits.push({ start: x, end, tab })
      parts.push(tab === current ? bg(theme.surface)(bold(fg(theme.cyan)(name))) : fg(tab.busy() ? theme.amber : theme.muted)(name))
      x = end
    }
    strip.content = new StyledText(parts)
    return 1
  }
  function focus(tab: Tab) {
    if (current === tab) return
    if (current) {
      current.hide()
      renderer.resetSplitFooterForReplay({ clearSavedLines: false })
    }
    current = tab
    current.show()
  }
  function close() {
    if (current.busy() || current.reading()) {
      print(renderer, 'Stop the turn or finish loading before closing this tab', chatTheme(renderer).amber)
      return
    }
    if (tabs.length === 1) return renderer.destroy()
    const index = tabs.indexOf(current)
    tabs.splice(index, 1)
    current.hide()
    current.destroy()
    renderer.resetSplitFooterForReplay({ clearSavedLines: false })
    current = tabs[Math.min(index, tabs.length - 1)]!
    current.show()
  }
  const api: ChatTabs = {
    paint,
    close,
    async open(target, history = []) {
      const tab = create(target, api)
      tabs.push(tab)
      focus(tab)
      await tab.start(history, tabs.length === 1)
    },
    switchProvider(target) {
      const existing = tabs.find((tab) => providerKey(tab.target()) === providerKey(target))
      if (existing) focus(existing)
      else void api.open({ ...target, cwd: current.target().cwd })
    },
    focusSession(target) {
      const existing = tabs.find((tab) => tab.target().sessionId === target.sessionId && providerKey(tab.target()) === providerKey(target))
      if (!existing) return false
      focus(existing)
      return true
    },
  }
  renderer.keyInput.on('keypress', (key) => {
    if (key.eventType === 'release') return
    if (!key.ctrl || key.shift || key.meta || !['t', 'n', 'p', 'w'].includes(key.name)) return current.key(key)
    key.preventDefault()
    key.stopPropagation()
    if (key.repeated || current.reading()) return
    if (key.name === 'w') return close()
    if (key.name === 't') {
      const { provider, providerInstanceId, cwd } = current.target()
      void api.open({ provider, providerInstanceId, cwd })
    } else if (tabs.length > 1) focus(tabs[(tabs.indexOf(current) + (key.name === 'n' ? 1 : -1) + tabs.length) % tabs.length]!)
  })
  return api
}
