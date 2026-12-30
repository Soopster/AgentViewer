/** @jsxImportSource @opentui/react */
import { TextAttributes } from '@opentui/core'
import { useEffect, type ReactNode } from 'react'
import { PLUGIN_API_VERSION, type PluginViewModule, type PluginWidgetModule } from '../../../lib/plugins/types'
import { isRemoteAttached, remoteJson } from '../../../lib/tui/remote'
import {
  AnimatedCells,
  CellHost,
  fitText,
  KeyHints,
  PopoverDetachButton,
  popoverFrameCells,
  popoverRootProps,
  type TuiPluginView,
  type TuiPluginViewProps,
  type TuiPluginWidgetProps,
} from '../../../tui/opentui/shell/sdk'
import { EMPTY_TRAITS, TRAITS } from '../../../lib/tamagotchi/traits'
import { createPetClient, useSelectedRunning, useSelectedTitle, type CompanionTab } from '../client'
import {
  careOptions,
  companionCheckIn,
  companionSpriteFrame,
  companionStatus,
  SPRITE_FRAME_COUNT,
  SPRITE_TICK_MS,
  petPresentation,
  reactionText,
  type CareAction,
  type PetSnapshot,
} from '../../../lib/tamagotchi/model'

async function request(signal: AbortSignal, action?: CareAction) {
  if (isRemoteAttached()) {
    const { pet } = await remoteJson<{ pet: PetSnapshot }>('/api/tamagotchi', {
      signal,
      ...(action ? { method: 'POST', body: JSON.stringify({ action }) } : {}),
    })
    return pet
  }
  const { petStore } = await import('../../../lib/tamagotchi/store')
  signal.throwIfAborted()
  return action ? petStore().act(action, signal) : petStore().read()
}

const client = createPetClient({ read: (signal) => request(signal), act: (action, signal) => request(signal, action) })

function CompanionWidget({ theme, width, runCommand }: TuiPluginWidgetProps) {
  const { pet, now, readError } = client.usePet()
  const running = useSelectedRunning()
  if (pet === undefined && !readError) return null
  const view = petPresentation(pet ?? null, running, now)
  const label = readError ? 'Unavailable' : view.mood
  const longLabel = `${view.face} ${view.name} · ${label}`
  const shortLabel = `${view.face} ${view.name}`
  const text = longLabel.length <= width ? longLabel : shortLabel
  const widgetWidth = Math.min(width, text.length)
  return (
    <box height={1} width={widgetWidth} alignSelf="flex-end">
      <text
        fg={theme[view.accent]}
        selectable={false}
        wrapMode="none"
        onMouseDown={(event) => {
          if (event.button === 0) {
            event.stopPropagation()
            runCommand?.('tamagotchi')
          }
        }}
      >
        {fitText(text, widgetWidth)}
      </text>
    </box>
  )
}

type CareOptions = ReturnType<typeof careOptions>
type Theme = TuiPluginViewProps['theme']

function useCareKeys(
  { close, focused, registerKeys }: Pick<TuiPluginViewProps, 'close' | 'focused' | 'registerKeys'>,
  options: CareOptions,
  toggleProfile?: () => void,
  checkIn?: () => void,
) {
  useEffect(() => {
    registerKeys((key) => {
      if (!focused) return false
      if (key.name === 'escape') {
        close()
        return true
      }
      if (key.name === 's' && toggleProfile) {
        toggleProfile()
        return true
      }
      if (key.name === 'i' && checkIn) {
        checkIn()
        return true
      }
      const option = options.find((item) => item.key === key.name || (key.name === 'h' && item.action === 'hatch'))
      if (!option?.ready) return false
      void client.act(option.action)
      return true
    })
    return () => registerKeys(null)
  }, [close, focused, options, registerKeys, toggleProfile, checkIn])
}

function CareControls({ options, theme }: { options: CareOptions; theme: Theme }) {
  if (!options.length) return null
  return (
    <box flexDirection="row" flexWrap="wrap" columnGap={1} flexShrink={0}>
      {options.map(({ action, label, ready }) => (
        <text
          key={action === 'unmute' ? 'mute' : action}
          fg={ready ? theme.text : theme.muted}
          bg={theme.surface2}
          attributes={action === 'pat' && ready ? TextAttributes.BOLD : undefined}
          selectable={false}
          wrapMode="none"
          onMouseDown={() => {
            if (ready) void client.act(action)
          }}
        >{` [${label}] `}</text>
      ))}
    </box>
  )
}

type Presentation = ReturnType<typeof petPresentation>

function Line({ width, fg, children }: { width: number; fg: string; children: ReactNode }) {
  return (
    <text width={width} fg={fg} height={1} flexShrink={0} wrapMode="none" truncate>
      {children}
    </text>
  )
}

function CompanionStage({ view, theme, width, motion }: { view: Presentation; theme: Theme; width: number; motion: boolean }) {
  const spriteWidth = 12
  const poses = Array.from({ length: motion ? SPRITE_FRAME_COUNT : 1 }, (_, frame) => companionSpriteFrame(view, frame).map((row) => fitText(row, spriteWidth)))
  return (
    <box width={width} height={8} flexShrink={0} backgroundColor={theme.surface2} justifyContent="center" alignItems="center" flexDirection="column">
      {poses[0]!.map((row, index) => (
        <CellHost key={index}>
          <text width={spriteWidth} height={1} fg={theme[view.accent]} selectable={false} wrapMode="none">
            {row}
          </text>
          {poses.some((pose) => pose[index] !== row) ? (
            <AnimatedCells frames={poses.map((pose) => ({ text: pose[index]!, fg: theme[view.accent] }))} periodMs={SPRITE_TICK_MS} active />
          ) : null}
        </CellHost>
      ))}
    </box>
  )
}

function CompanionScene({ view, theme, width, height, motion }: { view: Presentation; theme: Theme; width: number; height: number; motion: boolean }) {
  return (
    <>
      {height >= 17 && width >= 28 && <CompanionStage view={view} theme={theme} width={width} motion={motion} />}
      {height >= 10 && view.speech && <Line width={width} fg={theme[view.accent]}>{`“${view.speech}”`}</Line>}
    </>
  )
}

function CompanionProfile({
  pet,
  theme,
  width,
  checkIn,
  onCheckIn,
}: {
  pet: NonNullable<PetSnapshot>
  theme: Theme
  width: number
  checkIn: boolean
  onCheckIn: () => void
}) {
  const stats = pet.traits ?? EMPTY_TRAITS
  return (
    <>
      <Line width={width} fg={theme.text}>
        Companion traits
      </Line>
      {TRAITS.map((trait) => (
        <Line key={trait.id} width={width} fg={theme.muted}>
          <span fg={theme.text}>{trait.label.padEnd(11)}</span>
          <span fg={theme.cyan}>{String(stats[trait.id]).padStart(3)}</span>
          {`   ${trait.earnedBy}`}
        </Line>
      ))}
      <text fg={theme.cyan} onMouseDown={onCheckIn}>
        [Check in]
      </text>
      {checkIn && (
        <text width={width} maxHeight={2} fg={theme.text}>
          {companionCheckIn(pet)}
        </text>
      )}
    </>
  )
}

function CompanionIdentity({
  view,
  status,
  session,
  theme,
  width,
  compact,
}: {
  view: Presentation
  status: string
  session?: string
  theme: Theme
  width: number
  compact: boolean
}) {
  const identity = [view.species, view.stage, view.rarity, view.iridescent && 'Iridescent', view.accessory].filter(Boolean).join(' · ')
  return (
    <box flexDirection="column" flexShrink={0}>
      <box width={width} height={1} flexDirection="row" justifyContent="space-between">
        <text fg={theme.text} attributes={TextAttributes.BOLD} minWidth={1} wrapMode="none" truncate>
          {compact ? `${view.face} ${view.name}` : view.name}
        </text>
        <text fg={theme[view.accent]} flexShrink={0} wrapMode="none">
          {fitText(status, Math.min(status.length, Math.max(1, width - view.name.length - 2)))}
        </text>
      </box>
      {identity && (
        <Line width={width} fg={theme.muted}>
          {identity}
        </Line>
      )}
      {session && <Line width={width} fg={theme.muted}>{`Session · ${session}`}</Line>}
    </box>
  )
}

function CompanionBody({
  theme,
  width,
  height,
  focused,
  close,
  registerKeys,
  useState: useViewState,
}: Pick<TuiPluginViewProps, 'theme' | 'width' | 'height' | 'focused' | 'close' | 'registerKeys' | 'useState'>) {
  const { pet, now, pending, readError, actionError } = client.usePet()
  const session = useSelectedTitle()
  const running = useSelectedRunning()
  const view = petPresentation(pet ?? null, running, now)
  const error = actionError ?? readError
  const [tab, setTab] = useViewState<CompanionTab>('companion-tab', 'care')
  const profilePet = tab === 'care' ? null : pet
  const profileOpen = !!profilePet
  const openProfile = () => setTab('profile')
  const backToCare = () => setTab('care')
  const checkIn = () => setTab('check-in')
  const options = profileOpen ? [] : careOptions(pet, now, pending)
  useCareKeys({ focused, close, registerKeys }, options, pet ? (profileOpen ? backToCare : openProfile) : undefined, profileOpen ? checkIn : undefined)
  const status = pet === undefined ? companionStatus(view, false, readError) : view.mood
  const compact = height < 17 || width < 28
  const context = height >= 11 ? session : undefined

  return (
    <>
      <CompanionIdentity view={view} status={status} session={context} theme={theme} width={width} compact={compact || profileOpen} />
      {!profileOpen && <CompanionScene view={view} theme={theme} width={width} height={height} motion={focused} />}
      {profilePet ? (
        <>
          <CompanionProfile pet={profilePet} theme={theme} width={width} checkIn={tab === 'check-in'} onCheckIn={checkIn} />
          <text fg={theme.cyan} onMouseDown={backToCare}>
            [Back to care]
          </text>
        </>
      ) : (
        <CompanionCare pet={pet} view={view} options={options} theme={theme} width={width} showReaction={height >= 10} onProfile={openProfile} />
      )}
      {error && (
        <Line width={width} fg={theme.amber}>
          {error}
        </Line>
      )}
      <box flexGrow={1} />
      <CompanionHints profileOpen={profileOpen} hatched={!!pet} theme={theme} width={width} />
    </>
  )
}

function CompanionCare({
  pet,
  view,
  options,
  theme,
  width,
  showReaction,
  onProfile,
}: {
  pet: PetSnapshot | undefined
  view: Presentation
  options: CareOptions
  theme: Theme
  width: number
  showReaction: boolean
  onProfile: () => void
}) {
  const bars = Math.round((view.progress / view.goal) * 10)
  return (
    <>
      {pet && (
        <>
          <Line width={width} fg={theme.text}>
            <span fg={theme.muted}>{'Growth  '}</span>
            <span fg={theme[view.accent]}>{'━'.repeat(bars)}</span>
            <span fg={theme.dim}>{'─'.repeat(10 - bars)}</span>
            {`  ${pet.xp} XP`}
          </Line>
          {showReaction && (
            <Line width={width} fg={theme.muted}>
              {reactionText(pet.lastReaction)}
            </Line>
          )}
        </>
      )}
      <CareControls options={options} theme={theme} />
      {pet && (
        <text fg={theme.cyan} onMouseDown={onProfile}>
          [Profile]
        </text>
      )}
    </>
  )
}

function CompanionHints({ profileOpen, hatched, theme, width }: { profileOpen: boolean; hatched: boolean; theme: Theme; width: number }) {
  const hint = profileOpen ? 'i check in · s care · esc' : hatched ? 'a pat · f feed · p play · m voice · s profile · esc' : 'enter hatch · esc close'
  return <KeyHints hint={fitText(hint, width)} theme={theme} fg={theme.dim} />
}

function CompanionView(props: TuiPluginViewProps) {
  const { theme, width, height, placement, zIndex, detach } = props
  const docked = placement !== 'overlay'
  const [popW, popH] = docked ? [width, height] : [Math.max(1, Math.min(width - 2, 58)), Math.max(1, Math.min(height - 2, 21))]
  const innerW = Math.max(1, popW - popoverFrameCells(docked) - 2)
  return (
    <box
      {...popoverRootProps(docked, { left: Math.floor((width - popW) / 2), top: Math.floor((height - popH) / 2), width: popW, height: popH }, zIndex)}
      {...(docked ? {} : { border: true, borderStyle: 'single' as const, borderColor: theme.border2, title: ' Tamagotchi ' })}
      paddingX={1}
      flexDirection="column"
      backgroundColor={theme.surface}
    >
      {!docked && detach && <PopoverDetachButton theme={theme} onPress={detach} />}
      <CompanionBody {...props} width={innerW} height={Math.max(1, popH - popoverFrameCells(docked))} />
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'tamagotchi',
  views: { tamagotchi: CompanionView },
}
export const widgets: PluginWidgetModule<(props: TuiPluginWidgetProps) => React.ReactNode> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'tamagotchi',
  widgets: { companion: CompanionWidget },
}
