import { companionIdentity } from './companions'
import { EMPTY_TRAITS, type Traits } from './traits'

export const CHECK_KINDS = ['test', 'lint', 'typecheck', 'build'] as const
export type CheckKind = (typeof CHECK_KINDS)[number]
export const CHECK_LABELS: Record<CheckKind, string> = { test: 'Tests', lint: 'Lint', typecheck: 'Typecheck', build: 'Build' }
export const ACTIONS = ['hatch', 'feed', 'play', 'pat', 'mute', 'unmute'] as const
export type CareAction = (typeof ACTIONS)[number]
export type Reaction = { kind: 'hatch' | 'feed' | 'play' | 'turn' | 'interaction' | 'pass' | 'fail' | 'recovery'; at: number; check?: CheckKind }
export const CHECK_REACTIONS = ['pass', 'fail', 'recovery'] as const
export type CheckReaction = { kind: (typeof CHECK_REACTIONS)[number]; at: number; check: CheckKind }
export type PetSnapshot = {
  hatchedAt: number
  xp: number
  lastReaction: Reaction
  nextFeedAt: number
  nextPlayAt: number
  profileSeed?: number
  muted?: boolean
  lastPatAt?: number
  traits?: Traits
  lastCheck?: CheckReaction
} | null
export type PetService = {
  read: (signal: AbortSignal) => Promise<PetSnapshot>
  act: (action: CareAction, signal: AbortSignal) => Promise<PetSnapshot>
}
export const PAT_WINDOW = 4_000
export const CARE_COOLDOWN = 5 * 60_000
export const INTERACTION_COOLDOWN = 30_000
const NAP_AFTER = 20 * 60_000
const REACTION_TIME = 2 * 60_000

export function petPresentation(pet: PetSnapshot, running: boolean, now: number) {
  if (!pet)
    return {
      name: 'Tamagotchi',
      species: '',
      rarity: '',
      accessory: '',
      accent: 'violet' as const,
      iridescent: false,
      speech: '',
      affection: false,
      stage: 'Egg',
      mood: 'Ready to hatch',
      face: '◇',
      art: ['   ▄▄▄   ', '  ╱   ╲  ', ' │  ╱  │ ', ' │  ╲  │ ', '  ╲___╱  '],
      progress: 0,
      goal: 20,
    }
  const { xp, lastReaction } = pet
  const { art: sprite, voice, ...identity } = companionIdentity(pet.profileSeed)
  const stage = xp < 20 ? 'Hatchling' : xp < 60 ? 'Buddy' : 'Veteran'
  const recent = now - lastReaction.at < REACTION_TIME
  const celebrated = recent && ['pass', 'recovery', 'play', 'feed'].includes(lastReaction.kind)
  const worried = recent && lastReaction.kind === 'fail'
  const patAt = pet.lastPatAt ?? 0
  const affection = patAt > 0 && now - patAt < PAT_WINDOW
  const asleep = !running && now - Math.max(lastReaction.at, patAt) >= NAP_AFTER
  const mood = worried ? 'Worried' : celebrated ? 'Delighted' : running ? 'Watching' : asleep ? 'Napping' : 'Content'
  const eyes = affection ? '♥ᴗ♥' : worried ? '·︵·' : celebrated ? '^ᴗ^' : asleep ? '−ᴗ−' : '•ᴗ•'
  const accessory = xp >= 60 ? 'Star pin' : xp >= 20 ? 'Ribbon' : ''
  const decoration = xp >= 60 ? '✦' : xp >= 20 ? '⋈' : ' '
  const shine = identity.iridescent ? '✧' : ' '
  const art = [` ${shine}  ${decoration}  ${shine}  `, ...sprite.map((row) => row.replace('{x}', eyes))]
  const speech = pet.muted ? '' : companionSpeech(voice, lastReaction, recent, affection, pet.traits ?? EMPTY_TRAITS)
  return { ...identity, accessory, speech, affection, stage, mood, face: eyes, art, progress: xp < 20 ? xp : Math.min(xp - 20, 40), goal: xp < 20 ? 20 : 40 }
}

function companionSpeech(
  voice: ReturnType<typeof companionIdentity>['voice'],
  reaction: Reaction,
  recent: boolean,
  affection: boolean,
  traits: Readonly<Traits>,
) {
  if (affection) return voice.pat
  if (!recent) return ''
  switch (reaction.kind) {
    case 'hatch':
      return voice.hatch
    case 'fail':
      return voice.fail
    case 'recovery':
      return traits.grit >= 3 ? 'We’ve made this comeback before.' : voice.recovery
    case 'pass':
      return traits.craft >= 3 ? 'Another green check for the collection.' : 'I saw that go green.'
    case 'interaction':
      return traits.curiosity >= 3 ? 'Let’s see what the details say.' : 'Ooh, what did you find?'
    case 'turn':
      return traits.company >= 3 ? 'We’ve found a good rhythm.' : 'I’m following along.'
    case 'feed':
      return 'Delicious.'
    case 'play':
      return traits.bond >= 3 ? 'Our little break. My favorite.' : 'One more round?'
  }
}

export function reactionText(reaction: Reaction) {
  const check = reaction.check && CHECK_LABELS[reaction.check]
  switch (reaction.kind) {
    case 'hatch':
      return 'Crack! A new desk companion.'
    case 'feed':
      return 'Crunch. That hit the spot!'
    case 'play':
      return 'A little victory dance.'
    case 'turn':
      return 'Another conversation together.'
    case 'interaction':
      return 'Curious about what you’re reading.'
    case 'pass':
      return `${check} passed.`
    case 'fail':
      return `${check} needs another look.`
    case 'recovery':
      return `${check} is green again.`
  }
}

export function careLabel(action: 'feed' | 'play', readyAt: number, now: number) {
  const label = action === 'feed' ? 'Feed' : 'Play'
  const remaining = Math.ceil((readyAt - now) / 60_000)
  return remaining > 0 ? `${label} · ${remaining}m` : label
}

export function careOptions(pet: PetSnapshot | undefined, now: number, pending: boolean) {
  if (pet === undefined) return []
  if (pet === null) return [{ action: 'hatch', label: 'Hatch', key: 'return', ready: !pending }] as const
  return [
    { action: 'pat', label: 'Pat', key: 'a', ready: !pending },
    { action: 'feed', label: careLabel('feed', pet.nextFeedAt, now), key: 'f', ready: !pending && now >= pet.nextFeedAt },
    { action: 'play', label: careLabel('play', pet.nextPlayAt, now), key: 'p', ready: !pending && now >= pet.nextPlayAt },
    { action: pet.muted ? 'unmute' : 'mute', label: pet.muted ? 'Unmute' : 'Mute', key: 'm', ready: !pending },
  ] as const
}

export function companionCheckIn(pet: NonNullable<PetSnapshot>) {
  const check = pet.lastCheck
  if (!check) return 'I’m keeping watch. My check journal is empty so far.'
  const label = CHECK_LABELS[check.check]
  switch (check.kind) {
    case 'pass':
      return `The last check I saw was green · ${label}.`
    case 'fail':
      return `The last check I saw needs another look · ${label}.`
    case 'recovery':
      return `We got back to green · ${label}.`
  }
}

export const SPRITE_TICK_MS = 400
export const SPRITE_FRAME_COUNT = 10

export function companionSpriteFrame(view: ReturnType<typeof petPresentation>, frame: number) {
  if (frame === 0) return view.art
  const art = [...view.art]
  if (view.stage === 'Egg') {
    if (frame >= 8) art[2] = ' │ ╱╲ │ '
    return art
  }
  // The first row has room for effects at either side of unlocked accessories.
  const mark = view.affection ? '♥' : view.mood === 'Napping' ? 'z' : view.iridescent ? '✦' : view.mood === 'Delighted' ? '✧' : ''
  if (mark) {
    const column = frame % 2 === 0 ? 1 : 7
    art[0] = art[0].slice(0, column) + mark + art[0].slice(column + 1)
  }
  const glance = view.mood === 'Watching' && frame >= 5 && frame <= 7
  const blink = view.mood !== 'Napping' && frame === 9
  const eyes = blink ? '–ᴗ–' : glance ? '›ᴗ›' : view.face
  const sway = view.mood === 'Delighted' && frame % 4 < 2 ? ' ' : ''
  return art.map((row) => sway + row.replace(view.face, eyes))
}

export function companionStatus(view: ReturnType<typeof petPresentation>, loaded: boolean, readError: string | null) {
  if (!loaded) return readError ? 'Companion unavailable' : 'Checking on your companion…'
  return `${view.stage} · ${view.mood}`
}
