/** @jsxImportSource @opentui/react */
import { useEffect } from 'react'
import type { PluginSessionNavigation } from '../../../lib/plugins/bookmarks'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import { KeyHints, PopoverDetachButton, popoverRootProps, type TuiPluginView, type TuiPluginViewProps } from '../../../tui/opentui/shell/sdk'
import { FACTS_EMPTY, factsKey, factsStatus, factsTarget, type FactsTarget, type LoadFacts } from '../../../lib/didYouKnow/model'
import { useFacts } from '../useFacts'

const loadFacts: LoadFacts = async (target, force, signal) => {
  const { refreshProjectFacts } = await import('../../../lib/didYouKnow/server')
  signal.throwIfAborted()
  return refreshProjectFacts(target, force)
}

function FactsPanel({
  target,
  navigation,
  theme,
  focused,
  registerKeys,
  closePopover,
}: {
  target: FactsTarget
  navigation: PluginSessionNavigation
  closePopover?: () => void
} & Pick<TuiPluginViewProps, 'theme' | 'focused' | 'registerKeys'>) {
  const { snapshot, pending, error, refresh } = useFacts(target, loadFacts)
  const facts = snapshot?.facts
  const status = factsStatus(snapshot ?? null, pending)

  useEffect(() => {
    registerKeys((key) => {
      if (!focused || key.ctrl || key.meta || key.option || key.eventType === 'release') return false
      if (key.name === 'escape' && closePopover) {
        closePopover()
        return true
      }
      if (key.name === 'r' && !pending) {
        refresh()
        return true
      }
      if (!/^[1-6]$/.test(key.name)) return false
      const source = facts?.flatMap((item) => item.sources)[Number(key.name) - 1]
      if (!source) return false
      closePopover?.()
      navigation.open(target, source.messageId)
      return true
    })
    return () => registerKeys(null)
  }, [closePopover, facts, focused, navigation, pending, refresh, registerKeys, target])

  let sourceNumber = 0
  return (
    <box flexDirection="column" width="100%" height="100%" paddingX={1}>
      <box flexDirection="column" flexShrink={0} paddingBottom={1}>
        <text fg={theme.muted} wrapMode="word">
          {status ?? 'From this session'}
        </text>
        <text
          fg={pending ? theme.dim : theme.cyan}
          onMouseDown={() => {
            if (!pending) refresh()
          }}
        >
          [r] Refresh now
        </text>
      </box>
      <scrollbox flexGrow={1} minHeight={0}>
        {error && (
          <text fg={theme.red} wrapMode="word">
            {error}
          </text>
        )}
        {facts?.length === 0 && (
          <text fg={theme.muted} wrapMode="word">
            {FACTS_EMPTY}
          </text>
        )}
        {facts?.map((item) => (
          <box key={item.title} flexDirection="column" paddingBottom={1}>
            <text fg={theme.cyan} wrapMode="word">
              {item.title}
            </text>
            <text fg={theme.text} wrapMode="word">
              {item.fact}
            </text>
            {item.sources.map((source) => (
              <box key={`${source.messageId}:${source.quote}`} flexDirection="column">
                <text fg={theme.muted} wrapMode="word">
                  {source.quote}
                </text>
                <text
                  fg={theme.cyan}
                  onMouseDown={() => {
                    closePopover?.()
                    navigation.open(target, source.messageId)
                  }}
                >{`[${++sourceNumber}] View source`}</text>
              </box>
            ))}
          </box>
        ))}
      </scrollbox>
    </box>
  )
}

function DidYouKnow({ services, ...view }: TuiPluginViewProps) {
  const session = services.session?.session
  if (!session || session.isPending)
    return (
      <text fg={view.theme.muted} wrapMode="word">
        {FACTS_EMPTY}
      </text>
    )
  const target = factsTarget(session)
  const overlay = view.placement === 'overlay'
  const facts = (
    <FactsPanel
      key={factsKey(target)}
      target={target}
      navigation={services['session-navigation']!}
      theme={view.theme}
      focused={view.focused}
      registerKeys={view.registerKeys}
      closePopover={overlay ? view.close : undefined}
    />
  )
  if (!overlay) return facts

  const width = Math.max(1, Math.min(view.width - 2, 76))
  const height = Math.max(1, Math.min(view.height - 2, 24))
  const rect = { width, height, left: Math.floor((view.width - width) / 2), top: Math.floor((view.height - height) / 2) }
  return (
    <box
      {...popoverRootProps(false, rect, view.zIndex)}
      border
      borderColor={view.theme.border2}
      title=" Did you know? "
      backgroundColor={view.theme.surface}
      flexDirection="column"
    >
      {view.detach && <PopoverDetachButton theme={view.theme} onPress={view.detach} />}
      <box flexGrow={1} minHeight={0} overflow="hidden">
        {facts}
      </box>
      <box paddingX={1} flexShrink={0}>
        <KeyHints hint="esc close" theme={view.theme} fg={view.theme.muted} />
      </box>
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'did-you-know',
  views: { 'did-you-know': DidYouKnow },
}
