/**
 * Spaces and workspaces, as stored in `.brumby-data/spaces.json`: the half both the
 * terminal app and the Web server use. Two kinds of process write this file — a running TUI,
 * which holds the whole state in memory, and the Web server, which changes one thing per
 * request — so every write is a read-merge-write under `withFileLock`, and the TUI merges
 * what it reads with `mergeSpacesState` (three-way, against what it last saw on disk) rather
 * than writing its memory over the file.
 *
 * Which space and workspace is *active* belongs to each app: the file's `activeSpaceId` is the
 * TUI's, and the Web keeps its own in the browser. A workspace's `values` is a bag both apps
 * keep their per-workspace state in; the Web's keys start with `web:`.
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { withFileLock, withFileLockSync } from '../fileLock'
import { nextWorkspaceName } from './list'

export type SpaceId = string
export type WorkspaceId = string
export type Workspace = { id: WorkspaceId; name: string; values: Record<string, unknown> }
export type Space = { id: SpaceId; name: string; cwd: string; workspaces: Workspace[]; activeWorkspaceId: WorkspaceId }
export type SpacesState = { workspacesEnabled?: boolean; version: 1; spaces: Space[]; activeSpaceId: SpaceId | null }

export const WEB_SPACE_VALUE_PREFIX = 'web:'

export function canonicalSpacePath(cwd: string): string {
  try {
    return realpathSync(cwd)
  } catch {
    return path.resolve(cwd)
  }
}
const canonicalPaths = new Map<string, string>()
/**
 * `canonicalSpacePath` remembered for the process, for code that resolves many paths per render (the rail
 * scopes every listed session). A realpath is a filesystem call per path (a handle open on Windows), and a
 * per-render cache started empty again on every workspace switch. A directory moved while the TUI runs keeps
 * its old answer until restart, which only affects which rail scope a session is listed under.
 */
export function canonicalSpacePathCached(cwd: string): string {
  let resolved = canonicalPaths.get(cwd)
  if (resolved === undefined) {
    resolved = canonicalSpacePath(cwd)
    if (canonicalPaths.size >= 4096) canonicalPaths.delete(canonicalPaths.keys().next().value!)
    canonicalPaths.set(cwd, resolved)
  }
  return resolved
}
export function spacesFile(root: string): string {
  return path.join(root, '.brumby-data', 'spaces.json')
}
export const createWorkspace = (name = '1'): Workspace => ({ id: randomUUID(), name, values: { workspaceLaunched: false, workspaceHasSession: false } })
export const encodeSpaceValue = (_key: string, value: unknown): unknown =>
  value instanceof Set ? { $spaceType: 'set', values: [...value] } : value instanceof Map ? { $spaceType: 'map', values: [...value] } : value
export const decodeSpaceValue = (_key: string, value: any): unknown =>
  value?.$spaceType === 'set' && Array.isArray(value.values)
    ? new Set(value.values)
    : value?.$spaceType === 'map' && Array.isArray(value.values)
      ? new Map(value.values)
      : value

export function cleanSpaceName(name: string): string {
  const result = name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  if (!result || result.length > 60) throw new Error('Use a name between 1 and 60 characters')
  return result
}

export function validSpacesState(value: any): value is SpacesState {
  if (value?.workspacesEnabled !== undefined && typeof value.workspacesEnabled !== 'boolean') return false
  if (value?.version !== 1 || !Array.isArray(value.spaces)) return false
  const ids = new Set<string>()
  for (const space of value.spaces) {
    if (
      !space ||
      typeof space.id !== 'string' ||
      ids.has(space.id) ||
      typeof space.name !== 'string' ||
      typeof space.cwd !== 'string' ||
      !path.isAbsolute(space.cwd) ||
      !Array.isArray(space.workspaces) ||
      !space.workspaces.length
    )
      return false
    ids.add(space.id)
    for (const workspace of space.workspaces) {
      if (
        !workspace ||
        typeof workspace.id !== 'string' ||
        ids.has(workspace.id) ||
        typeof workspace.name !== 'string' ||
        !workspace.values ||
        typeof workspace.values !== 'object' ||
        Array.isArray(workspace.values)
      )
        return false
      ids.add(workspace.id)
      const values = workspace.values
      for (const key of [
        'splitPinnedKeys',
        'windowSurfaces',
        'windowOrder',
        'windowStacks',
        'openTabSessions',
        'queuedComposerSends',
        'composerPromptParts',
        'composerMentionAttachments',
      ])
        if (values[key] !== undefined && !Array.isArray(values[key])) return false
      for (const key of ['expandedCardKeys', 'collapsedCardKeys', 'scrollbackToggledKeys'])
        if (values[key] !== undefined && !(values[key] instanceof Set)) return false
      if (values.windowAttention !== undefined && !(values.windowAttention instanceof Map)) return false
      if (values.splitPaneCount !== undefined && (!Number.isFinite(values.splitPaneCount) || values.splitPaneCount < 0)) return false
      if (values.splitArrangement !== undefined && !['split', 'main-stack', 'grid'].includes(values.splitArrangement)) return false
      if (values.splitOrientation !== undefined && !['columns', 'rows'].includes(values.splitOrientation)) return false
      if (values.selectedSessionKeyState != null && typeof values.selectedSessionKeyState !== 'string') return false
      if (values.openTabSessions?.some((session: any) => !session || typeof session.sessionId !== 'string')) return false
    }
    if (!space.workspaces.some((workspace: Workspace) => workspace.id === space.activeWorkspaceId)) return false
  }
  return value.activeSpaceId === null ? value.spaces.length === 0 : value.spaces.some((space: Space) => space.id === value.activeSpaceId)
}

export function serializeSpacesState(state: SpacesState): string {
  return `${JSON.stringify(state, encodeSpaceValue)}\n`
}
/** `null` when the text is not a valid state. */
export function parseSpacesState(text: string): SpacesState | null {
  try {
    const parsed = JSON.parse(text, decodeSpaceValue)
    return validSpacesState(parsed) ? parsed : null
  } catch {
    return null
  }
}

/** What the terminal app makes on its first launch in a directory with no file: one space for it. */
export function defaultSpacesState(cwd: string): SpacesState {
  const workspace = createWorkspace()
  workspace.values = { workspaceLaunched: true, workspaceHasSession: true, legacyInitialWorkspace: true }
  const space: Space = {
    id: randomUUID(),
    name: path.basename(cwd) || 'Project',
    cwd: canonicalSpacePath(cwd),
    workspaces: [workspace],
    activeWorkspaceId: workspace.id,
  }
  return { version: 1, spaces: [space], activeSpaceId: space.id }
}

export type SpacesFileRead = { state: SpacesState | null; text: string | null; invalid: boolean; fromBackup: boolean }
/** The main file, else its backup. `invalid` says a file exists but could not be used, which must never be overwritten blindly. */
export function readSpacesFile(file: string): SpacesFileRead {
  let invalid = false
  for (const candidate of [file, `${file}.bak`]) {
    let text: string
    try {
      text = readFileSync(/* turbopackIgnore: true */ candidate, 'utf8')
    } catch {
      if (existsSync(/* turbopackIgnore: true */ candidate)) invalid = true
      continue
    }
    const state = parseSpacesState(text)
    if (state) return { state, text: candidate === file ? text : null, invalid, fromBackup: candidate !== file }
    invalid = true
  }
  return { state: null, text: null, invalid, fromBackup: false }
}

/** Writes `data`, keeping the file it replaces as the backup when that file was valid. */
export function writeSpacesFileSync(file: string, data: string | Uint8Array, previous: string | Uint8Array | null): void {
  mkdirSync(path.dirname(file), { recursive: true })
  const prior =
    previous ??
    (() => {
      try {
        const old = readFileSync(file, 'utf8')
        return parseSpacesState(old) ? old : null
      } catch {
        return null
      }
    })()
  if (prior !== null && prior !== data) {
    writeFileSync(`${file}.bak.tmp`, prior)
    renameSync(`${file}.bak.tmp`, `${file}.bak`)
  }
  writeFileSync(`${file}.tmp`, data)
  renameSync(`${file}.tmp`, file)
}

export function spacesFileStamp(file: string): string | null {
  try {
    const info = statSync(file)
    return `${info.mtimeMs}:${info.size}:${info.ino}`
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------------------------
// Operations. Each mutates the state it is given; callers own reading and writing.

const findWorkspace = (state: SpacesState, id: string) => {
  for (const space of state.spaces) {
    const workspace = space.workspaces.find((entry) => entry.id === id)
    if (workspace) return { space, workspace }
  }
  return null
}

export function addSpaceTo(state: SpacesState, cwd: string, name?: string): Space {
  const absolute = canonicalSpacePath(cwd)
  const workspace = createWorkspace()
  const space: Space = {
    id: randomUUID(),
    name: cleanSpaceName(name || path.basename(absolute) || 'Project'),
    cwd: absolute,
    workspaces: [workspace],
    activeWorkspaceId: workspace.id,
  }
  state.spaces.push(space)
  return space
}

export function addWorkspaceTo(state: SpacesState, spaceId: string, name = ''): Workspace | null {
  const space = state.spaces.find((entry) => entry.id === spaceId)
  if (!space) return null
  const workspace = createWorkspace(name.trim() ? cleanSpaceName(name) : nextWorkspaceName(space))
  space.workspaces.push(workspace)
  return workspace
}

export function renameIn(state: SpacesState, id: string, name: string): boolean {
  for (const space of state.spaces) {
    const item = space.id === id ? space : space.workspaces.find((workspace) => workspace.id === id)
    if (item) {
      item.name = cleanSpaceName(name)
      return true
    }
  }
  return false
}

export function moveIn(state: SpacesState, id: string, delta: -1 | 1): boolean {
  const lists: Array<Array<Space | Workspace>> = [state.spaces, ...state.spaces.map((space) => space.workspaces)]
  for (const list of lists) {
    const index = list.findIndex((item) => item.id === id)
    const to = index + delta
    if (index >= 0 && to >= 0 && to < list.length) {
      ;[list[index], list[to]] = [list[to]!, list[index]!]
      return true
    }
  }
  return false
}

/** Removes a space or a workspace (a space always keeps one). Returns the workspaces removed. */
export function closeIn(state: SpacesState, id: string): Workspace[] {
  const spaceIndex = state.spaces.findIndex((space) => space.id === id)
  if (spaceIndex >= 0) {
    const [removed] = state.spaces.splice(spaceIndex, 1)
    if (state.activeSpaceId === id) state.activeSpaceId = state.spaces[Math.max(0, spaceIndex - 1)]?.id ?? null
    return removed!.workspaces
  }
  for (const space of state.spaces) {
    const index = space.workspaces.findIndex((workspace) => workspace.id === id)
    if (index < 0) continue
    const removed = space.workspaces.splice(index, 1)
    if (!space.workspaces.length) space.workspaces.push(createWorkspace())
    if (space.activeWorkspaceId === id) space.activeWorkspaceId = space.workspaces[Math.max(0, index - 1)]!.id
    return removed
  }
  return []
}

/** Sets (or, with `undefined`, removes) keys in one workspace's values. Only `web:` keys are accepted. */
export function setWebValuesIn(state: SpacesState, workspaceId: string, values: Record<string, unknown>): boolean {
  const found = findWorkspace(state, workspaceId)
  if (!found) return false
  for (const [key, value] of Object.entries(values)) {
    if (!key.startsWith(WEB_SPACE_VALUE_PREFIX)) throw new Error(`Only ${WEB_SPACE_VALUE_PREFIX}* values can be set here`)
    if (value === undefined || value === null) delete found.workspace.values[key]
    else found.workspace.values[key] = value
  }
  return true
}

// ---------------------------------------------------------------------------------------------
// Three-way merge.

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a, encodeSpaceValue) === JSON.stringify(b, encodeSpaceValue)
/** Theirs only when they changed it and we did not; otherwise ours. */
const pick = <T>(base: T | undefined, mine: T, theirs: T): T => (!same(theirs, base) && same(mine, base) ? theirs : mine)

function mergeList<T extends { id: string }>(base: T[], mine: T[], theirs: T[], mergeItem: (base: T | undefined, mine: T, theirs: T) => T): T[] {
  const baseIds = new Set(base.map((item) => item.id))
  const mineById = new Map(mine.map((item) => [item.id, item]))
  const theirsById = new Map(theirs.map((item) => [item.id, item]))
  const baseById = new Map(base.map((item) => [item.id, item]))
  // Kept: present on both sides, or added (absent from the base) on one. Present in the base
  // and missing on either side means that side removed it.
  const kept = (id: string) => (mineById.has(id) && theirsById.has(id)) || (!baseIds.has(id) && (mineById.has(id) || theirsById.has(id)))
  const order = (list: T[]) =>
    list
      .map((item) => item.id)
      .filter((id) => baseIds.has(id) && mineById.has(id) && theirsById.has(id))
      .join('\u0000')
  const theirsReordered = order(theirs) !== order(base.filter((item) => mineById.has(item.id) && theirsById.has(item.id)))
  const [lead, other] = theirsReordered ? [theirs, mine] : [mine, theirs]
  const ids = lead.map((item) => item.id).filter(kept)
  other.forEach((item, index) => {
    if (ids.includes(item.id) || !kept(item.id)) return
    // An item only the other side has goes after its predecessor there.
    let at = 0
    for (let back = index - 1; back >= 0; back--) {
      const position = ids.indexOf(other[back]!.id)
      if (position >= 0) {
        at = position + 1
        break
      }
    }
    ids.splice(at, 0, item.id)
  })
  return ids.map((id) => {
    const mineItem = mineById.get(id)
    const theirsItem = theirsById.get(id)
    if (mineItem && theirsItem) return mergeItem(baseById.get(id), mineItem, theirsItem)
    return (mineItem ?? theirsItem)!
  })
}

function mergeValues(base: Record<string, unknown> | undefined, mine: Record<string, unknown>, theirs: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const value = pick(base?.[key], mine[key], theirs[key])
    if (value !== undefined) result[key] = value
  }
  return result
}

/**
 * Merges another writer's state (`theirs`, read from disk) into ours, against `base` — what
 * we last read or wrote. A field either side left alone takes the other side's value; a
 * field both changed keeps ours. Lists keep additions from both sides and drop what either
 * side removed. Active ids are fixed up when theirs removed what ours had active.
 */
export function mergeSpacesState(base: SpacesState | null, mine: SpacesState, theirs: SpacesState): SpacesState {
  const baseState: SpacesState = base ?? { version: 1, spaces: [], activeSpaceId: null }
  let theirSpaces = theirs.spaces
  // Two first launches that never saw each other's file each made a space for the same folder.
  if (!base || !base.spaces.length) {
    const ours = new Set(mine.spaces.map((space) => space.cwd))
    theirSpaces = theirSpaces.filter((space) => !ours.has(space.cwd))
  }
  const spaces = mergeList(baseState.spaces, mine.spaces, theirSpaces, (baseSpace, mineSpace, theirSpace) => {
    const workspaces = mergeList(baseSpace?.workspaces ?? [], mineSpace.workspaces, theirSpace.workspaces, (baseWorkspace, mineWorkspace, theirWorkspace) => ({
      id: mineWorkspace.id,
      name: pick(baseWorkspace?.name, mineWorkspace.name, theirWorkspace.name),
      values: mergeValues(baseWorkspace?.values, mineWorkspace.values, theirWorkspace.values),
    }))
    if (!workspaces.length) workspaces.push(createWorkspace())
    let activeWorkspaceId = pick(baseSpace?.activeWorkspaceId, mineSpace.activeWorkspaceId, theirSpace.activeWorkspaceId)
    if (!workspaces.some((workspace) => workspace.id === activeWorkspaceId)) activeWorkspaceId = nearest(mineSpace.workspaces, workspaces, activeWorkspaceId)
    return {
      id: mineSpace.id,
      name: pick(baseSpace?.name, mineSpace.name, theirSpace.name),
      cwd: pick(baseSpace?.cwd, mineSpace.cwd, theirSpace.cwd),
      workspaces,
      activeWorkspaceId,
    }
  })
  let activeSpaceId = pick(baseState.activeSpaceId, mine.activeSpaceId, theirs.activeSpaceId)
  if (!spaces.some((space) => space.id === activeSpaceId)) activeSpaceId = spaces.length ? nearest(mine.spaces, spaces, activeSpaceId ?? '') : null
  const workspacesEnabled = pick(baseState.workspacesEnabled, mine.workspacesEnabled, theirs.workspacesEnabled)
  return { ...(workspacesEnabled === undefined ? {} : { workspacesEnabled }), version: 1, spaces, activeSpaceId }
}

/** The kept item that preceded a removed one in our order, else the first. */
function nearest(previous: { id: string }[], kept: { id: string }[], removedId: string): string {
  const index = previous.findIndex((item) => item.id === removedId)
  for (let back = index - 1; back >= 0; back--) if (kept.some((item) => item.id === previous[back]!.id)) return previous[back]!.id
  return kept[0]!.id
}

// ---------------------------------------------------------------------------------------------
// The Web server's writes: one operation per request, read-modify-write under the lock.

export type SpacesUpdateResult<T> = { state: SpacesState; result: T }

export async function updateSpacesFile<T>(root: string, change: (state: SpacesState) => T): Promise<SpacesUpdateResult<T>> {
  const file = spacesFile(root)
  mkdirSync(path.dirname(file), { recursive: true })
  return withFileLock(file, async () => {
    const read = readSpacesFile(file)
    if (!read.state && read.invalid) throw new Error('Spaces could not be read. The existing file was preserved; fix or remove it to make changes.')
    const state = read.state ?? defaultSpacesState(root)
    const result = change(state)
    const data = serializeSpacesState(state)
    if (data !== read.text) writeSpacesFileSync(file, data, read.text)
    return { state, result }
  })
}

export function readSpacesForRoot(root: string): { state: SpacesState; warning: string | null } {
  const read = readSpacesFile(spacesFile(root))
  if (read.state) return { state: read.state, warning: read.fromBackup ? 'Spaces restored from the last known good backup.' : null }
  return {
    state: defaultSpacesState(root),
    warning: read.invalid ? 'Spaces could not be restored. Existing files were preserved; changes will not overwrite them.' : null,
  }
}

export { withFileLockSync }
