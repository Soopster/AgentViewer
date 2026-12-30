import { useSyncExternalStore } from 'react'
import { VIEW_SURFACE_FILLS, type ViewSurfaceFill } from '../../tui/viewSpec'

/** Everything the bar can show, in its default order. `commands` is not here: it is the bar's way back to everything else, so it is always last and always on. */
export const OMNI_ITEMS = [
  { id: 'history', label: 'Back and forward between sessions', glyph: '↔', on: false },
  { id: 'search-box', label: 'Inline session search box', glyph: '⌕', on: false },
  { id: 'repository', label: 'Repository and Git status', glyph: '⎇', on: true },
  { id: 'session', label: 'Selected session and activity', glyph: '◈', on: true },
  { id: 'spaces', label: 'Spaces and workspaces', glyph: '⊞', on: false },
  { id: 'linked-pr', label: 'Linked pull request and next step', glyph: '⇄', on: true },
  { id: 'usage', label: 'Context, cost and plan limit', glyph: '◔', on: true },
  { id: 'new-session', label: 'New session', glyph: '+', on: true },
  { id: 'files', label: 'Files', glyph: '▤', on: true },
  { id: 'processes', label: 'Terminal', glyph: '❯', on: true },
  { id: 'index-search', label: 'Search', glyph: '⌕', on: true },
  { id: 'editor', label: 'Editor', glyph: '✎', on: false },
  { id: 'pull-requests', label: 'Pull requests', glyph: '⇄', on: false },
  { id: 'github', label: 'GitHub', glyph: '◎', on: false },
  { id: 'checkpoints', label: 'Checkpoints', glyph: '◷', on: false },
  { id: 'analytics', label: 'Analytics', glyph: '▥', on: false },
  { id: 'schedules-open', label: 'Schedules', glyph: '◴', on: false },
  { id: 'second-opinion', label: 'Second opinion', glyph: '◑', on: false },
  { id: 'daily-summary', label: 'Daily summary', glyph: '▦', on: false },
  { id: 'chief-of-staff-open', label: 'Chief of Staff', glyph: '★', on: false },
  { id: 'coord-teammates', label: 'Teammates', glyph: '◆', on: false },
  { id: 'skill-picker', label: 'Skills', glyph: '✦', on: false },
  { id: 'focus-mode', label: 'Focus Mode', glyph: '◐', on: false },
  { id: 'stop', label: 'Stop the running turn', glyph: '■', on: true },
  { id: 'attention', label: 'Running and needs-input counts', glyph: '▲', on: true },
] as const
/** Glyphs outside the items: the command palette and this settings view. All BMP, so Windows terminals keep them. */
const EXTRA_GLYPHS: Record<string, string> = {
  back: '←',
  forward: '→',
  search: '⌕',
  commands: '⌘',
  waiting: '▾',
  'omni-bar-git': '▾',
  'omni-bar-pin': '◇',
  'omni-bar-settings': '⚙',
}
export const omniGlyph = (id: string): string => OMNI_ITEMS.find((item) => item.id === id)?.glyph ?? EXTRA_GLYPHS[id] ?? '·'

export type OmniItemId = (typeof OMNI_ITEMS)[number]['id']
/** A built-in item, or another plugin's as `<plugin>:<item>`. */
export type OmniLayoutId = OmniItemId | `${string}:${string}`
export type OmniLayoutItem = { readonly id: OmniLayoutId; readonly enabled: boolean }
type Contributed = { readonly key: string; readonly label: string; readonly enabled: boolean }
const CONTRIBUTED = /^[a-z0-9-]+:[a-z0-9-]+$/
/** A command the person pinned, as `command:<command id>`. A mod's command id has a colon of its own. */
const PIN_PREFIX = 'command:'
const PINNED = /^command:[A-Za-z0-9_.:-]{1,128}$/
export const isPinnedId = (id: string): id is `${string}:${string}` => PINNED.test(id)
export const pinnedCommandId = (id: string): string => id.slice(PIN_PREFIX.length)
export const isContributedId = (id: string): id is `${string}:${string}` => !id.startsWith(PIN_PREFIX) && CONTRIBUTED.test(id)
export const isPinned = (layout: OmniLayout, commandId: string) => layout.some((item) => item.id === `${PIN_PREFIX}${commandId}`)

/** Pins or unpins. A new pin goes ahead of the shortcuts, so it is one of the last to run out of room. */
export function togglePin(layout: OmniLayout, commandId: string): OmniLayout {
  const id = `${PIN_PREFIX}${commandId}` as const
  if (!isPinnedId(id)) return layout
  if (isPinned(layout, commandId)) return layout.filter((item) => item.id !== id)
  const at = layout.findIndex((item) => item.id === 'new-session')
  const next = [...layout]
  next.splice(at < 0 ? next.length : at, 0, { id, enabled: true })
  return next
}
export type OmniLayout = readonly OmniLayoutItem[]

export const DEFAULT_OMNI_LAYOUT: OmniLayout = OMNI_ITEMS.map((item) => ({ id: item.id, enabled: item.on }))
const KNOWN = new Set<string>(OMNI_ITEMS.map((item) => item.id))
export function omniItemLabel(
  id: OmniLayoutId,
  offered: readonly Contributed[] = [],
  commands: readonly { readonly id: string; readonly label: string }[] = [],
): string {
  if (isPinnedId(id)) {
    const command = commands.find((item) => item.id === pinnedCommandId(id))
    return command ? `Pinned: ${command.label}` : `Pinned: ${pinnedCommandId(id)} (unavailable)`
  }
  return OMNI_ITEMS.find((item) => item.id === id)?.label ?? offered.find((item) => item.key === id)?.label ?? id
}

/** Items that belong at the start of the bar, including in a layout saved before they existed. */
const LEADING: ReadonlySet<string> = new Set<OmniItemId>(['history', 'search-box'])

/** Stored layouts outlive the code: unknown and repeated ids are dropped, and an item added since gets its default. */
export function normalizeLayout(raw: unknown, defaults: OmniLayout = DEFAULT_OMNI_LAYOUT): OmniLayout {
  const seen = new Set<string>()
  const kept: OmniLayoutItem[] = []
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      const id = entry && typeof entry === 'object' ? (entry as { id?: unknown }).id : undefined
      if (typeof id !== 'string' || !(KNOWN.has(id) || isContributedId(id) || isPinnedId(id)) || seen.has(id)) continue
      seen.add(id)
      kept.push({ id: id as OmniLayoutId, enabled: (entry as { enabled?: unknown }).enabled !== false })
    }
  }
  const added = defaults.filter((item) => !seen.has(item.id))
  return [...added.filter((item) => LEADING.has(item.id)), ...kept, ...added.filter((item) => !LEADING.has(item.id))]
}

/** The layout with every offered item in it: one not yet placed goes at the end, as its plugin declared it. */
export function withBarItems(layout: OmniLayout, offered: readonly Contributed[] = []): OmniLayout {
  const placed = new Set<string>(layout.map((item) => item.id))
  const added = offered.filter((item) => !placed.has(item.key) && isContributedId(item.key))
  return added.length ? [...layout, ...added.map((item) => ({ id: item.key as OmniLayoutId, enabled: item.enabled }))] : layout
}

// A pin is always listed, so one whose command has gone can still be removed.
const isOffered = (id: string, offered: readonly Contributed[]) => KNOWN.has(id) || isPinnedId(id) || offered.some((item) => item.key === id)
/** What settings can show: an item whose plugin is off keeps its place but is not listed. */
export const visibleLayout = (layout: OmniLayout, offered: readonly Contributed[] = []): OmniLayout =>
  withBarItems(layout, offered).filter((item) => isOffered(item.id, offered))
/** Puts an edited visible list back, leaving unlisted items where they were. */
export function mergeVisibleLayout(layout: OmniLayout, visible: OmniLayout, offered: readonly Contributed[] = []): OmniLayout {
  let at = 0
  // The edited list is shorter when a pin was removed.
  return withBarItems(layout, offered).flatMap((item) => (isOffered(item.id, offered) ? visible.slice(at, ++at) : [item]))
}

export function toggleLayoutItem(layout: OmniLayout, index: number): OmniLayout {
  return layout.map((item, i) => (i === index ? { ...item, enabled: !item.enabled } : item))
}

/** Moves one item by `delta` places, stopping at the ends. */
export function moveLayoutItem(layout: OmniLayout, index: number, delta: number): OmniLayout {
  const to = Math.max(0, Math.min(layout.length - 1, index + delta))
  if (to === index) return layout
  const next = [...layout]
  const [item] = next.splice(index, 1)
  next.splice(to, 0, item!)
  return next
}

export type OmniLayoutStorage = { read(): unknown; write(value: unknown): void }
export const OMNI_BACKGROUND_FILLS = [{ value: 'default', label: 'default' }, ...VIEW_SURFACE_FILLS] as const
export type OmniAppearance = {
  readonly fill: 'default' | ViewSurfaceFill
  readonly separators: boolean
  /** Omitted to use the renderer's default. */
  readonly border?: boolean
}
const DEFAULT_APPEARANCE: OmniAppearance = { fill: 'default', separators: true }
type OmniLayoutProfile = { readonly items: OmniLayout; readonly appearance: OmniAppearance }

/** `scope` is a Space's id. A Space uses the shared layout until it is given its own. */
export type OmniLayoutStore = {
  get(scope?: string): OmniLayout
  getProfile(scope?: string): OmniLayoutProfile
  set(next: OmniLayout, scope?: string): void
  setAppearance(patch: Partial<OmniAppearance>, scope?: string): void
  reset(scope?: string): void
  hasOwn(scope: string): boolean
  setOwn(scope: string, own: boolean): void
  subscribe(listener: () => void): () => void
}

type Stored = { shared: OmniLayoutProfile; spaces: Map<string, OmniLayoutProfile> }

function readProfile(raw: unknown, defaults: OmniLayout): OmniLayoutProfile {
  const profile =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as { items?: unknown; appearance?: { fill?: unknown; separators?: unknown; border?: unknown } })
      : null
  return {
    items: normalizeLayout(profile ? profile.items : raw, defaults),
    appearance: {
      fill: OMNI_BACKGROUND_FILLS.find((option) => option.value === profile?.appearance?.fill)?.value ?? DEFAULT_APPEARANCE.fill,
      separators: profile?.appearance?.separators !== false,
      ...(typeof profile?.appearance?.border === 'boolean' ? { border: profile.appearance.border } : {}),
    },
  }
}

/** Keep the compact layout format for profiles using the default appearance. */
function writeProfile(profile: OmniLayoutProfile): OmniLayoutProfile | OmniLayout {
  return profile.appearance.fill === DEFAULT_APPEARANCE.fill &&
    profile.appearance.separators === DEFAULT_APPEARANCE.separators &&
    profile.appearance.border === undefined
    ? profile.items
    : profile
}

/** One store per renderer, shared by the bar and its settings view; storage is the renderer's own. */
export function createLayoutStore(storage: OmniLayoutStorage, defaults: OmniLayout = DEFAULT_OMNI_LAYOUT): OmniLayoutStore {
  const defaultProfile: OmniLayoutProfile = { items: defaults, appearance: DEFAULT_APPEARANCE }
  let current: Stored | null = null
  const listeners = new Set<() => void>()
  const load = (): Stored => {
    if (current) return current
    try {
      const raw = storage.read()
      // Saved before Spaces could differ, the file is the shared layout alone.
      const record = raw && typeof raw === 'object' && 'shared' in raw ? (raw as { shared: unknown; spaces?: unknown }) : null
      const spaces = record?.spaces && typeof record.spaces === 'object' ? Object.entries(record.spaces) : []
      current = {
        shared: readProfile(record ? record.shared : raw, defaults),
        spaces: new Map(spaces.map(([id, layout]) => [id, readProfile(layout, defaults)])),
      }
    } catch {
      current = { shared: defaultProfile, spaces: new Map() }
    }
    return current
  }
  const commit = (next: Stored) => {
    current = next
    try {
      const shared = writeProfile(next.shared)
      const spaces = [...next.spaces].map(([id, profile]) => [id, writeProfile(profile)] as const)
      storage.write(spaces.length ? { shared, spaces: Object.fromEntries(spaces) } : shared)
    } catch {
      /* the layout still holds for this session */
    }
    for (const listener of listeners) listener()
  }
  const hasOwn = (scope: string) => load().spaces.has(scope)
  const getProfile = (scope?: string) => (scope ? load().spaces.get(scope) : undefined) ?? load().shared
  const setProfile = (profile: OmniLayoutProfile, scope?: string) => {
    const { shared, spaces } = load()
    commit(scope && spaces.has(scope) ? { shared, spaces: new Map(spaces).set(scope, profile) } : { shared: profile, spaces })
  }
  return {
    get: (scope) => getProfile(scope).items,
    getProfile,
    set: (items, scope) => setProfile({ ...getProfile(scope), items: normalizeLayout(items, defaults) }, scope),
    setAppearance: (patch, scope) => {
      const profile = getProfile(scope)
      setProfile({ ...profile, appearance: { ...profile.appearance, ...patch } }, scope)
    },
    reset: (scope) => setProfile(defaultProfile, scope),
    hasOwn,
    setOwn(scope, own) {
      if (own === hasOwn(scope)) return
      const { shared, spaces } = load()
      const next = new Map(spaces)
      // A copy, so a view reading this Space sees a new value and redraws.
      if (own) next.set(scope, { ...shared, items: [...shared.items] })
      else next.delete(scope)
      commit({ shared, spaces: next })
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export function useOmniLayout(store: OmniLayoutStore, scope?: string): OmniLayout {
  const read = () => store.get(scope)
  return useSyncExternalStore(store.subscribe, read, read)
}

export function useOmniLayoutProfile(store: OmniLayoutStore, scope?: string): OmniLayoutProfile {
  const read = () => store.getProfile(scope)
  return useSyncExternalStore(store.subscribe, read, read)
}
