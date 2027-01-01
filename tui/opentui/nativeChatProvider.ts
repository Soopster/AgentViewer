import {
  BoxRenderable,
  TextRenderable,
  SelectRenderable,
  SelectRenderableEvents,
  CliRenderEvents,
  bold,
  fg,
  StyledText,
  type KeyEvent,
  type CliRenderer,
} from '@opentui/core'
import { PROVIDER_IDS } from '../../lib/extensions/providers/catalog'
import { isProviderEnabled } from '../../lib/plugins/providerPlugins'
import { getAssistantDisplayName } from '../../lib/provider'
import type { AgentProvider } from '../../lib/types'
import type { TuiProviderInstanceChoice } from '../../lib/tui/service'
import { chatTheme, clean } from './nativeChatTranscript'

export type ChatProvider = { provider: AgentProvider; providerInstanceId?: string }
type Settings = Pick<typeof import('../../lib/tui/service'), 'readTuiProvider' | 'readTuiProviderInstances'>
export function chatProviders(instances: TuiProviderInstanceChoice[]) {
  const choices: { name: string; target: ChatProvider }[] = []
  for (const provider of PROVIDER_IDS.filter(isProviderEnabled)) {
    const name = getAssistantDisplayName(provider)
    if (provider !== 'mod') choices.push({ name, target: { provider } })
    for (const account of instances) {
      if (account.provider === provider)
        choices.push({ name: name + ' · ' + clean(account.label).replace(/\s+/g, ' '), target: { provider, providerInstanceId: account.providerInstanceId } })
    }
  }
  return choices
}
export function providerKey(target: ChatProvider) {
  return target.providerInstanceId && target.providerInstanceId !== target.provider ? target.provider + '|' + target.providerInstanceId : target.provider
}

export async function chooseChatProvider(renderer: CliRenderer, options: Partial<ChatProvider>, service: Settings): Promise<ChatProvider | undefined> {
  const { provider, providerInstanceId } = options
  if (provider) return providerInstanceId ? { provider, providerInstanceId } : { provider }
  const [saved, accounts] = await Promise.all([service.readTuiProvider(), service.readTuiProviderInstances()])
  if (renderer.isDestroyed) return
  const choices = chatProviders(accounts.choices).filter(
    ({ target }) => !providerInstanceId || (target.providerInstanceId ?? target.provider) === providerInstanceId,
  )
  if (!choices.length) throw Error(providerInstanceId ? 'Unknown or disabled provider instance' : 'No providers enabled')
  const selected = choices.findIndex(({ target }) => target.provider === saved && (target.providerInstanceId ?? null) === accounts.selected)
  const theme = chatTheme(renderer)
  const panel = new BoxRenderable(renderer, { width: '100%', height: '100%', flexDirection: 'column' })
  const title = new TextRenderable(renderer, {
    height: 1,
    content: new StyledText([bold(fg(theme.cyan)('Choose a provider')), fg(theme.muted)(' · Brumby Chat')]),
    wrapMode: 'none',
  })
  const menu = new SelectRenderable(renderer, {
    width: '100%',
    flexGrow: 1,
    minHeight: 1,
    showDescription: false,
    showSelectionIndicator: true,
    wrapSelection: true,
    options: choices.map(({ name }) => ({ name, description: '' })),
    selectedIndex:
      selected < 0
        ? Math.max(
            0,
            choices.findIndex(({ target }) => target.provider === saved),
          )
        : selected,
    focusedTextColor: theme.text,
    selectedTextColor: theme.cyan,
    selectedBackgroundColor: theme.surface2,
    focusedBackgroundColor: 'transparent',
  })
  panel.add(title)
  panel.add(menu)
  panel.add(new TextRenderable(renderer, { height: 1, content: '↑↓ move · Enter pick · Esc quit', fg: theme.muted, wrapMode: 'none' }))
  const resize = () => {
    renderer.footerHeight = Math.max(3, Math.min(choices.length + 2, renderer.terminalHeight - 1))
  }
  const previous = renderer.footerHeight
  resize()
  renderer.root.add(panel)
  menu.focus()
  return new Promise<ChatProvider | undefined>((resolve) => {
    function finish(choice?: ChatProvider) {
      renderer.keyInput.off('keypress', key)
      renderer.off('resize', resize)
      renderer.off(CliRenderEvents.DESTROY, cancel)
      if (!renderer.isDestroyed) {
        panel.destroyRecursively()
        renderer.footerHeight = previous
      }
      resolve(choice)
    }
    function cancel() {
      finish()
    }
    function key(event: KeyEvent) {
      if (event.eventType === 'release') return
      if (event.name === 'escape' || (event.ctrl && event.name === 'c')) {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }
    }
    renderer.on('resize', resize)
    renderer.once(CliRenderEvents.DESTROY, cancel)
    renderer.keyInput.on('keypress', key)
    menu.once(SelectRenderableEvents.ITEM_SELECTED, (index: number) => finish(choices[index]?.target))
  })
}
