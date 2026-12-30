'use client'

import { useEffect, useId, useRef, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import type { WebPluginView, WebPluginViewProps, WebPluginWidget } from '@/components/shell/pluginTypes'
import { dispatchPluginCommand } from '@/lib/plugins/commandBus'
import { PLUGIN_API_VERSION, type PluginViewModule, type PluginWidgetModule } from '@/lib/plugins/types'
import { EMPTY_TRAITS, TRAITS } from '../../../lib/tamagotchi/traits'
import { useSpriteFrame, useWebSpriteMotion } from '../sprite'
import { createPetClient, useSelectedRunning, useSelectedTitle, type CompanionTab } from '../client'
import {
  careOptions,
  companionCheckIn,
  companionSpriteFrame,
  companionStatus,
  petPresentation,
  reactionText,
  type CareAction,
  type PetSnapshot,
} from '../../../lib/tamagotchi/model'

async function request(signal: AbortSignal, body?: { action: CareAction }) {
  const response = await fetch('/api/tamagotchi', {
    signal,
    cache: 'no-store',
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  })
  const data = (await response.json()) as { pet: PetSnapshot; error?: string }
  if (!response.ok) throw new Error(data.error ?? 'Could not access your companion')
  return data.pet
}

const client = createPetClient({ read: (signal) => request(signal), act: (action, signal) => request(signal, { action }) })

function CompanionWidget() {
  const { pet, now, readError } = client.usePet()
  const running = useSelectedRunning()
  if (pet === undefined && !readError) return null
  const view = petPresentation(pet ?? null, running, now)
  const mood = readError ? 'Unavailable' : view.mood
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-6 max-w-full gap-1.5 px-2 text-[10px] font-medium shadow-none"
      aria-label={`Open Tamagotchi · ${mood}`}
      title={view.speech || undefined}
      onClick={() => dispatchPluginCommand('tamagotchi')}
    >
      <span aria-hidden="true" className="shrink-0 font-mono" style={{ color: `var(--${view.accent})` }}>
        {view.face}
      </span>
      <span className="min-w-0 truncate">{pet ? `${view.name} · ${mood}` : mood}</span>
    </Button>
  )
}

function CareControls({ pet, now, pending }: { pet: PetSnapshot | undefined; now: number; pending: boolean }) {
  const options = careOptions(pet, now, pending)
  if (!options.length) return null
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {options.map(({ action, label, ready }) => (
        <Button
          key={action === 'unmute' ? 'mute' : action}
          type="button"
          size="sm"
          variant={action === 'hatch' || action === 'pat' ? 'default' : 'outline'}
          disabled={!ready}
          onClick={() => {
            void client.act(action)
          }}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}

type Presentation = ReturnType<typeof petPresentation>

function CompanionSprite({ view }: { view: Presentation }) {
  const frame = useSpriteFrame(useWebSpriteMotion())
  return (
    <pre
      aria-hidden="true"
      data-frame={frame}
      className="mx-auto mb-2 w-fit min-w-[12ch] select-none text-left font-mono text-xl leading-none"
      style={{ color: `var(--${view.accent})` }}
    >
      {companionSpriteFrame(view, frame).join('\n')}
    </pre>
  )
}

function CompanionProfile({ pet, checkIn, onCheckIn }: { pet: NonNullable<PetSnapshot>; checkIn: boolean; onCheckIn: () => void }) {
  const stats = pet.traits ?? EMPTY_TRAITS
  return (
    <section aria-label="Companion profile" className="mt-3">
      <h3 className="text-sm font-medium">Companion traits</h3>
      <dl className="mt-1 divide-y text-sm">
        {TRAITS.map((trait) => (
          <div key={trait.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 py-1.5">
            <dt>
              {trait.label}
              <span className="block text-xs text-muted-foreground">{trait.earnedBy}</span>
            </dt>
            <dd className="font-mono tabular-nums">{stats[trait.id]}</dd>
          </div>
        ))}
      </dl>
      <Button type="button" size="sm" variant="outline" onClick={onCheckIn} className="mt-2">
        Check in
      </Button>
      {checkIn && (
        <p role="status" className="mt-2 text-sm">
          {companionCheckIn(pet)}
        </p>
      )}
    </section>
  )
}

function CompanionPortrait({ view, status, session }: { view: Presentation; status: string; session?: string }) {
  const identity = [view.species, view.rarity, view.iridescent && 'Iridescent', view.accessory].filter(Boolean).join(' · ')
  return (
    <div className="rounded-lg border bg-muted px-3 py-4 text-center">
      <CompanionSprite view={view} />
      <p className="text-sm font-semibold">
        {view.name} <span className="font-normal text-muted-foreground">· {status}</span>
      </p>
      {identity && <p className="mt-1 text-xs text-muted-foreground">{identity}</p>}
      {view.speech && <p className="mx-auto mt-2 w-fit max-w-full rounded-lg border bg-card px-2 py-1 text-xs">“{view.speech}”</p>}
      {session && (
        <p title={session} className="mt-2 truncate text-xs text-muted-foreground">
          Session · {session}
        </p>
      )}
    </div>
  )
}

function useCompanionDialog(root: RefObject<HTMLElement | null>, overlay: boolean, close: () => void) {
  useEffect(() => {
    const dialog = root.current
    if (!overlay || !dialog) return
    const opener = document.activeElement
    dialog.focus()
    const handleKey = (event: KeyboardEvent) => {
      const active = document.activeElement
      // A care button can become disabled while it has focus.
      if (active !== document.body && !dialog.contains(active)) return
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      }
      if (event.key === 'Tab') {
        const buttons = dialog.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
        const first = buttons[0]
        const last = buttons[buttons.length - 1]
        if (active === document.body || active === dialog || active === (event.shiftKey ? first : last)) {
          event.preventDefault()
          const destination = event.shiftKey ? last : first
          destination?.focus()
        }
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('keydown', handleKey)
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [root, overlay, close])
}

function PetDetails({
  pet,
  view,
  now,
  pending,
  tab,
  setTab,
}: {
  pet: NonNullable<PetSnapshot>
  view: Presentation
  now: number
  pending: boolean
  tab: CompanionTab
  setTab: (tab: CompanionTab) => void
}) {
  const growthId = useId()
  const profileOpen = tab !== 'care'
  return (
    <>
      <div className="mt-3">
        <div className="flex justify-between gap-2 text-xs text-muted-foreground">
          <label htmlFor={growthId}>Growth</label>
          <span>{pet.xp} XP</span>
        </div>
        <progress id={growthId} value={view.progress} max={view.goal} className="w-full" style={{ accentColor: `var(--${view.accent})` }} />
        <p role="status" className="mt-1 text-sm">
          {reactionText(pet.lastReaction)}
        </p>
      </div>
      {profileOpen ? (
        <CompanionProfile pet={pet} checkIn={tab === 'check-in'} onCheckIn={() => setTab('check-in')} />
      ) : (
        <CareControls pet={pet} now={now} pending={pending} />
      )}
      <Button type="button" size="sm" variant="ghost" className="mt-2" aria-expanded={profileOpen} onClick={() => setTab(profileOpen ? 'care' : 'profile')}>
        {profileOpen ? 'Back to care' : 'Profile'}
      </Button>
    </>
  )
}

function CompanionView({ placement, close, useState: useViewState }: WebPluginViewProps) {
  const { pet, now, pending, readError, actionError } = client.usePet()
  const running = useSelectedRunning()
  const session = useSelectedTitle()
  const root = useRef<HTMLElement>(null)
  const [tab, setTab] = useViewState<CompanionTab>('companion-tab', 'care')
  const overlay = placement === 'overlay'
  useCompanionDialog(root, overlay, close)

  const view = petPresentation(pet ?? null, running, now)
  const error = actionError ?? readError
  const status = companionStatus(view, pet !== undefined, readError)
  const content = (
    <section
      ref={root}
      tabIndex={-1}
      role={overlay ? 'dialog' : undefined}
      aria-modal={overlay || undefined}
      aria-label="Tamagotchi"
      className={
        overlay
          ? 'w-[min(26rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-auto rounded-xl border bg-card p-4 shadow-xl outline-none'
          : 'h-full overflow-auto bg-card p-4'
      }
    >
      {overlay && (
        <header className="mb-3 flex items-center justify-between gap-2">
          <h2 className="font-semibold">Tamagotchi</h2>
          <Button type="button" variant="ghost" size="sm" onClick={close}>
            Close
          </Button>
        </header>
      )}
      <CompanionPortrait view={view} status={status} session={session} />
      {pet === null && <p className="mt-3 text-sm text-muted-foreground">Hatch your own little coding companion.</p>}
      {error && (
        <p role="alert" className="mt-2 text-sm">
          {error}
        </p>
      )}
      {pet ? (
        <PetDetails pet={pet} view={view} now={now} pending={pending} tab={tab} setTab={setTab} />
      ) : (
        <CareControls pet={pet} now={now} pending={pending} />
      )}
    </section>
  )

  return overlay ? (
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-black/40"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      {content}
    </div>
  ) : (
    content
  )
}

export const module: PluginViewModule<WebPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'tamagotchi',
  views: { tamagotchi: CompanionView },
}
export const widgets: PluginWidgetModule<WebPluginWidget> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'tamagotchi',
  widgets: { companion: CompanionWidget },
}
