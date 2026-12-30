import { mkdirSync, readFileSync } from 'node:fs'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  addSpaceTo,
  addWorkspaceTo,
  canonicalSpacePath,
  closeIn,
  createWorkspace,
  defaultSpacesState,
  mergeSpacesState,
  moveIn,
  parseSpacesState,
  readSpacesFile,
  renameIn,
  serializeSpacesState,
  spacesFile,
  spacesFileStamp,
  withFileLockSync,
  writeSpacesFileSync,
  type Space,
  type SpacesState,
  type Workspace,
} from '../../lib/spaces/state'
import { withFileLock } from '../../lib/fileLock'
import { closeWorkspaceResources } from './workspaceResources'

export { canonicalSpacePath }

async function diskStamp(file: string): Promise<string | null> {
  try {
    const info = await stat(file)
    return `${info.mtimeMs}:${info.size}:${info.ino}`
  } catch {
    return null
  }
}
export type { Space, SpaceId, SpacesState, Workspace, WorkspaceId } from '../../lib/spaces/state'

export class WorkspaceRuntime {
  readonly values = new Map<string, unknown>()
  readonly persistent = new Set<string>()
  readonly restoredKeys: Set<string>
  readonly listeners = new Map<string, Set<() => void>>()
  beforeLeave: (() => void) | null = null
  readonly flushers = new Set<() => void>()
  private readonly changedKeys = new Set<string>()
  private updateQueued = false
  disposed = false
  /** It shows something that ends when the workspace is left: a menu, a drag, a turn streaming to this client. */
  passing: () => boolean = () => false
  constructor(
    readonly workspace: Workspace,
    readonly onChange: () => void,
  ) {
    this.restoredKeys = new Set(Object.keys(workspace.values))
    for (const [key, value] of Object.entries(workspace.values)) this.values.set(key, value)
  }
  // Session lists live only in memory. A disk restore still needs a cold load.
  get hasSessionList(): boolean {
    const sessions = this.values.get('sessions')
    return this.restoredKeys.has('sessions') && Array.isArray(sessions) && sessions.length > 0
  }
  get<T>(key: string, initial: T | (() => T), persist: boolean): T {
    if (persist) this.persistent.add(key)
    if (!this.values.has(key)) this.values.set(key, typeof initial === 'function' ? (initial as () => T)() : initial)
    return this.values.get(key) as T
  }
  set<T>(key: string, action: T | ((previous: T) => T)): void {
    if (this.disposed) return
    const previous = this.values.get(key) as T
    const next = typeof action === 'function' ? (action as (previous: T) => T)(previous) : action
    if (Object.is(previous, next)) return
    this.values.set(key, next)
    // A layout operation updates several fields. Notify only after all of
    // them are committed, so reconciliation never observes a partial undo.
    this.changedKeys.add(key)
    if (!this.updateQueued) {
      this.updateQueued = true
      queueMicrotask(() => {
        this.updateQueued = false
        const changed = [...this.changedKeys]
        this.changedKeys.clear()
        if (!this.disposed) for (const field of changed) this.listeners.get(field)?.forEach((listener) => listener())
      })
    }
    if (this.persistent.has(key)) this.onChange()
  }
  subscribe(key: string, listener: () => void): () => void {
    let listeners = this.listeners.get(key)
    if (!listeners) this.listeners.set(key, (listeners = new Set()))
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
  /** Takes a value another writer of the file changed, notifying as `set` does. `undefined` removes it. */
  adopt(key: string, value: unknown): void {
    if (this.disposed) return
    if (value === undefined) this.values.delete(key)
    else this.values.set(key, value)
    this.listeners.get(key)?.forEach((listener) => listener())
  }
  snapshot(): Record<string, unknown> {
    const values: Record<string, unknown> = { ...this.workspace.values }
    for (const key of this.persistent) values[key] = this.values.get(key)
    return values
  }
}

/**
 * The terminal app's Spaces. The Web server writes the same file (one operation per
 * request), so every save here is a read-merge-write under the file lock: what is on disk is
 * merged three-way against `lastDisk` (what this process last read or wrote) before the
 * state is written, and `checkDisk` picks up another writer's change between saves.
 */
export class SpacesController {
  readonly preferences = new WorkspaceRuntime({ id: 'appearance', name: 'Appearance', values: {} }, () => {})
  private state: SpacesState
  private readonly listeners = new Set<() => void>()
  private readonly attentionListeners = new Set<() => void>()
  private readonly attention = new Map<string, string>()
  private attentionVersion = 0
  private readonly runtimes = new Map<string, WorkspaceRuntime>()
  private timer: ReturnType<typeof setTimeout> | null = null
  readonly file: string
  readonly migrated: boolean
  private healthy = true
  private lastWritten: Buffer | null = null
  /**
   * The file as this process last read or wrote it, always a valid state: the merge base. Bytes,
   * because a string of it takes twice the room and comparing files needs no decoding.
   */
  private lastDisk: Buffer | null = null
  private lastStamp: string | null = null
  // The timed save writes off the render thread; a synchronous flush (exit or
  // durable queue mutation) bumps the generation so an older write in flight never lands over it.
  private generation = 0
  private checking = false
  private writing = false
  private writeAgain = false
  private recoveredFromBackup = false
  persistenceError: string | null = null
  constructor(readonly launchCwd = process.cwd()) {
    this.file = spacesFile(launchCwd)
    const read = readSpacesFile(this.file)
    this.healthy = !read.invalid || read.state !== null
    this.migrated = !read.state && !read.invalid
    this.recoveredFromBackup = read.fromBackup
    this.lastDisk = read.text !== null ? Buffer.from(read.text) : null
    this.lastStamp = read.text !== null ? spacesFileStamp(this.file) : null
    this.state = read.state ?? defaultSpacesState(launchCwd)
    if (read.state) return
    if (!this.migrated) {
      // An unusable file: start with an empty workspace rather than the migrated one.
      const workspace = createWorkspace()
      const space: Space = {
        id: this.state.spaces[0]!.id,
        name: path.basename(launchCwd) || 'Project',
        cwd: canonicalSpacePath(launchCwd),
        workspaces: [workspace],
        activeWorkspaceId: workspace.id,
      }
      this.state = { version: 1, spaces: [space], activeSpaceId: space.id }
    }
  }
  get recoveryWarning(): string | null {
    return !this.healthy
      ? 'Spaces could not be restored. Existing files were preserved; changes will not overwrite them.'
      : this.recoveredFromBackup
        ? 'Spaces restored from the last known good backup.'
        : null
  }
  get workspacesEnabled(): boolean {
    return this.state.workspacesEnabled !== false
  }
  setWorkspacesEnabled(enabled: boolean): void {
    if (this.workspacesEnabled === enabled) return
    this.state.workspacesEnabled = enabled
    this.publish()
  }
  getSnapshot = (): SpacesState => this.state
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  subscribeAttention = (listener: () => void): (() => void) => {
    this.attentionListeners.add(listener)
    return () => {
      this.attentionListeners.delete(listener)
    }
  }
  getAttentionVersion = (): number => this.attentionVersion
  getAttention(id: string): string {
    return this.attention.get(id) ?? ''
  }
  setAttention(id: string, mark: string): void {
    if (this.getAttention(id) === mark) return
    this.attention.set(id, mark)
    this.attentionVersion++
    this.attentionListeners.forEach((listener) => listener())
  }
  activeSpace(): Space | null {
    return this.state.spaces.find((space) => space.id === this.state.activeSpaceId) ?? null
  }
  activeWorkspace(): Workspace | null {
    const space = this.activeSpace()
    return space?.workspaces.find((workspace) => workspace.id === space.activeWorkspaceId) ?? null
  }
  runtime(workspace: Workspace): WorkspaceRuntime {
    let runtime = this.runtimes.get(workspace.id)
    if (!runtime) this.runtimes.set(workspace.id, (runtime = new WorkspaceRuntime(workspace, () => this.scheduleSave())))
    return runtime
  }
  private publish(): void {
    this.state = { ...this.state, spaces: [...this.state.spaces] }
    this.listeners.forEach((listener) => listener())
    this.scheduleSave()
  }
  private leave(): void {
    const workspace = this.activeWorkspace()
    if (workspace) {
      const runtime = this.runtimes.get(workspace.id)
      runtime?.flushers.forEach((flush) => flush())
      runtime?.beforeLeave?.()
      if (runtime) for (const key of runtime.values.keys()) runtime.restoredKeys.add(key)
    }
  }
  private dispose(workspace: Workspace): void {
    const runtime = this.runtimes.get(workspace.id)
    if (runtime) {
      runtime.disposed = true
      this.runtimes.delete(workspace.id)
    }
  }
  activate(spaceId: string, workspaceId?: string): void {
    const space = this.state.spaces.find((space) => space.id === spaceId)
    if (!space || (workspaceId && !space.workspaces.some((workspace) => workspace.id === workspaceId))) return
    if (spaceId === this.state.activeSpaceId && (!workspaceId || workspaceId === space.activeWorkspaceId)) return
    this.leave()
    if (this.getAttention(workspaceId ?? space.activeWorkspaceId) === '●') this.setAttention(workspaceId ?? space.activeWorkspaceId, '')
    this.state.activeSpaceId = spaceId
    if (workspaceId) space.activeWorkspaceId = workspaceId
    this.publish()
  }
  addSpace(cwd: string, name?: string): Space {
    this.leave()
    const space = addSpaceTo(this.state, path.resolve(this.launchCwd, cwd), name)
    this.state.activeSpaceId = space.id
    this.publish()
    return space
  }
  addWorkspace(spaceId: string, name?: string): Workspace | null {
    if (!this.state.spaces.some((space) => space.id === spaceId)) return null
    const workspace = addWorkspaceTo(this.state, spaceId, name)!
    this.leave()
    const space = this.state.spaces.find((space) => space.id === spaceId)!
    space.activeWorkspaceId = workspace.id
    this.state.activeSpaceId = space.id
    this.publish()
    return workspace
  }
  rename(id: string, name: string): void {
    if (renameIn(this.state, id, name)) this.publish()
  }
  move(id: string, delta: -1 | 1): void {
    if (moveIn(this.state, id, delta)) this.publish()
  }
  close(id: string): void {
    if (id === this.activeSpace()?.id || id === this.activeWorkspace()?.id) this.leave()
    closeIn(this.state, id).forEach((workspace) => this.dispose(workspace))
    this.publish()
  }
  workspacesFor(id: string): Workspace[] {
    const space = this.state.spaces.find((space) => space.id === id)
    return space?.workspaces ?? this.state.spaces.flatMap((space) => space.workspaces.filter((workspace) => workspace.id === id))
  }
  /** The state as it would be written: each live workspace's values from its runtime. */
  private snapshotState(): SpacesState {
    return {
      ...this.state,
      spaces: this.state.spaces.map((space) => ({
        ...space,
        workspaces: space.workspaces.map((workspace) => ({ ...workspace, values: this.runtimes.get(workspace.id)?.snapshot() ?? workspace.values })),
      })),
    }
  }
  private serialize(): Buffer {
    return Buffer.from(serializeSpacesState(this.snapshotState()))
  }
  /** Whether the file still holds what this process last read or wrote, which also makes it known to be valid. */
  private isLastDisk(disk: Buffer): boolean {
    return this.lastDisk !== null && disk.equals(this.lastDisk)
  }
  /**
   * Merges another writer's file into this process's state. Objects are kept and updated in
   * place, so a renamed space is the same space to everything holding it; a workspace removed
   * elsewhere is disposed and its terminals stopped, and if it was active its neighbour is.
   */
  private reconcile(disk: Buffer): void {
    const theirs = parseSpacesState(disk.toString())
    if (!theirs) return
    const base = this.lastDisk !== null ? parseSpacesState(this.lastDisk.toString()) : null
    const mine = this.snapshotState()
    const merged = mergeSpacesState(base, mine, theirs)
    this.lastDisk = disk
    if (serializeSpacesState(merged) === serializeSpacesState(mine)) return
    const spaces = new Map(this.state.spaces.map((space) => [space.id, space]))
    const workspaces = new Map(this.state.spaces.flatMap((space) => space.workspaces).map((workspace) => [workspace.id, workspace]))
    const mineValues = new Map(mine.spaces.flatMap((space) => space.workspaces).map((workspace) => [workspace.id, workspace.values]))
    const previousActive = this.activeWorkspace()?.id
    const kept = new Set<string>()
    const nextSpaces = merged.spaces.map((next) => {
      const space = spaces.get(next.id) ?? next
      space.name = next.name
      space.cwd = next.cwd
      space.activeWorkspaceId = next.activeWorkspaceId
      space.workspaces = next.workspaces.map((nextWorkspace) => {
        kept.add(nextWorkspace.id)
        const workspace = workspaces.get(nextWorkspace.id)
        if (!workspace) return nextWorkspace
        workspace.name = nextWorkspace.name
        const runtime = this.runtimes.get(workspace.id)
        const before = mineValues.get(workspace.id) ?? {}
        workspace.values = nextWorkspace.values
        if (runtime)
          for (const key of new Set([...Object.keys(before), ...Object.keys(nextWorkspace.values)])) {
            if (JSON.stringify(before[key] ?? null) !== JSON.stringify(nextWorkspace.values[key] ?? null)) runtime.adopt(key, nextWorkspace.values[key])
          }
        return workspace
      })
      return space
    })
    const removed = [...workspaces.values()].filter((workspace) => !kept.has(workspace.id))
    if (previousActive && !kept.has(previousActive)) this.leave()
    for (const workspace of removed) {
      this.dispose(workspace)
      closeWorkspaceResources(workspace.id)
    }
    this.state.spaces = nextSpaces
    this.state.activeSpaceId = merged.activeSpaceId
    if (merged.workspacesEnabled === undefined) delete this.state.workspacesEnabled
    else this.state.workspacesEnabled = merged.workspacesEnabled
    this.state = { ...this.state, spaces: [...this.state.spaces] }
    this.listeners.forEach((listener) => listener())
  }
  /**
   * Picks up a change another process (the Web) made to the file. Cheap when nothing changed:
   * one stat. Skipped while a save is pending, since the save merges first anyway.
   */
  async checkDisk(): Promise<void> {
    if (!this.healthy || this.timer || this.writing || this.checking) return
    this.checking = true
    const generation = this.generation
    // A local edit or save may have started during either filesystem call.
    // Let that save merge the external file under the lock instead.
    const stale = () => this.timer || this.writing || generation !== this.generation
    try {
      const stamp = await diskStamp(this.file)
      if (stamp === null || stamp === this.lastStamp || stale()) return
      const disk = await readFile(this.file).catch(() => null)
      if (disk === null || stale()) return
      this.lastStamp = stamp
      if (this.isLastDisk(disk)) return
      this.reconcile(disk)
      if (!this.serialize().equals(disk)) this.scheduleSave()
    } finally {
      this.checking = false
    }
  }
  /**
   * The timed save. A save is four file operations (a backup of the previous
   * generation, then the state), and done synchronously they ran on the render
   * thread every 350ms while a draft was being typed: one rename stalling for tens
   * of milliseconds dropped a frame. Merging and serialising stay here, where the state is
   * consistent; only the file operations leave the thread.
   */
  private async flushAsync(): Promise<void> {
    if (!this.healthy) return
    if (this.writing) {
      this.writeAgain = true
      return
    }
    const generation = ++this.generation
    this.writing = true
    try {
      // Serialised once: anything that changes after this has scheduled a save of its own.
      let data = this.serialize()
      if (this.lastWritten?.equals(data) && (await diskStamp(this.file)) === this.lastStamp) return
      if (generation !== this.generation) return
      await mkdir(path.dirname(this.file), { recursive: true })
      await withFileLock(this.file, async () => {
        const disk = await readFile(this.file).catch(() => null)
        if (generation !== this.generation) return
        if (disk && !this.isLastDisk(disk)) {
          this.reconcile(disk)
          data = this.serialize()
        }
        const remember = async () => {
          const stamp = await diskStamp(this.file)
          if (generation !== this.generation) return
          this.lastDisk = this.lastWritten = data
          this.lastStamp = stamp
        }
        if (disk?.equals(data)) return remember()
        if (disk && this.isLastDisk(disk)) {
          await writeFile(`${this.file}.bak.async.tmp`, disk)
          if (generation !== this.generation) return
          await rename(`${this.file}.bak.async.tmp`, `${this.file}.bak`)
        }
        await writeFile(`${this.file}.async.tmp`, data)
        // A synchronous flush since this began wrote something newer: landing now would replace it.
        if (generation !== this.generation) return
        await rename(`${this.file}.async.tmp`, this.file)
        await remember()
      })
      if (this.persistenceError) {
        this.persistenceError = null
        this.setAttention('__storage', '')
      }
    } finally {
      this.writing = false
      if (this.writeAgain) {
        this.writeAgain = false
        this.scheduleSave()
      }
    }
  }
  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (!this.healthy) return
    // Saves run every 350ms while anything persistent changes, so an unchanged state
    // over an unchanged file writes nothing.
    let data = this.serialize()
    if (this.lastWritten?.equals(data) && spacesFileStamp(this.file) === this.lastStamp) return
    this.generation += 1
    const work = () => {
      let disk: Buffer | null = null
      try {
        disk = readFileSync(this.file)
      } catch {
        /* none yet */
      }
      if (disk && !this.isLastDisk(disk)) {
        this.reconcile(disk)
        data = this.serialize()
      }
      if (!disk?.equals(data)) writeSpacesFileSync(this.file, data, disk && this.isLastDisk(disk) ? disk : null)
      this.lastDisk = this.lastWritten = data
      this.lastStamp = spacesFileStamp(this.file)
    }
    // Our own timed save holds the lock while it awaits; it cannot release it while this
    // thread is blocked, and the generation bump already stops it landing.
    mkdirSync(path.dirname(this.file), { recursive: true })
    if (this.writing) work()
    else withFileLockSync(this.file, work)
    if (this.persistenceError) {
      this.persistenceError = null
      this.setAttention('__storage', '')
    }
  }
  private scheduleSave(): void {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      this.flushAsync().catch((error) => {
        this.persistenceError = `Spaces could not be saved: ${error instanceof Error ? error.message : String(error)}`
        this.setAttention('__storage', this.persistenceError)
      })
    }, 350)
  }
}
