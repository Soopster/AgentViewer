/** How both apps list Spaces and offer folders for a new one. No Node imports: the Web's client uses this. */
import { pathBasename } from '../projectPaths'

type SpaceLike = { id: string; name: string; cwd: string; workspaces: readonly WorkspaceLike[] }
type WorkspaceLike = { id: string; name: string }
export type SpacesRow<S extends SpaceLike> = { id: string; space: S; workspace: S['workspaces'][number] | null }

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`
export const spacesCount = (spaces: readonly SpaceLike[]) =>
  `${plural(spaces.length, 'space')} · ${plural(
    spaces.reduce((total, space) => total + space.workspaces.length, 0),
    'workspace',
  )}`

/** A path with the home folder as `~`. Worked out from its shape, since a browser cannot ask for it. */
export const shortPath = (value: string) => value.replace(/^(?:\/Users\/[^/]+|\/home\/[^/]+|\/root|[A-Za-z]:\\Users\\[^\\]+)(?=[\\/]|$)/, '~')

/** A path in `width` characters, losing its beginning: what tells folders apart is at the end. */
export const fitPath = (value: string, width: number) => {
  const short = shortPath(value)
  return short.length <= width ? short : `…${short.slice(short.length - Math.max(0, width - 1))}`
}

const termsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean)
const holds = (terms: readonly string[], text: string) => terms.every((term) => text.toLowerCase().includes(term))

/**
 * Each space followed by its workspaces. A search that finds a workspace keeps its space above it,
 * and one that finds a space keeps all of its workspaces. `contents` is what a workspace has open.
 */
export function spacesRows<S extends SpaceLike>(
  spaces: readonly S[],
  query = '',
  spacesOnly = false,
  contents: (workspace: S['workspaces'][number]) => string = () => '',
): SpacesRow<S>[] {
  const terms = termsOf(query)
  return spaces.flatMap((space) => {
    const own = `${space.name} ${space.cwd}`
    const heading: SpacesRow<S> = { id: space.id, space, workspace: null }
    if (spacesOnly) return holds(terms, own) ? [heading] : []
    const all = holds(terms, own)
    const found = space.workspaces.filter((workspace) => all || holds(terms, `${own} ${workspace.name} ${contents(workspace)}`))
    return all || found.length ? [heading, ...found.map((workspace) => ({ id: workspace.id, space, workspace }))] : []
  })
}
/** Where a search lands: its first workspace when only workspaces matched, else the first space. */
export function firstMatch<S extends SpaceLike>(rows: readonly SpacesRow<S>[], query: string): number {
  const first = rows[0]
  return first && !first.workspace && rows[1]?.workspace && !holds(termsOf(query), `${first.space.name} ${first.space.cwd}`) ? 1 : 0
}

/** The number a workspace gets when it is not given a name. */
export function nextWorkspaceName(space: { workspaces: readonly WorkspaceLike[] }): string {
  let number = 1
  while (space.workspaces.some((workspace) => workspace.name === String(number))) number++
  return String(number)
}

export type FolderChoice = { path: string; note: string }
/** Whether what was typed is a path to look in, rather than the name of a project. */
export const looksLikePath = (text: string) => /^[~.]|[\\/]/.test(text.trim())
/** Folders to offer for a new space: those inside the path typed, else `projects` in the order given, those without a space first. */
export function folderChoices(text: string, projects: readonly string[], folders: readonly string[], spaces: readonly SpaceLike[]): FolderChoice[] {
  const open = new Set(spaces.map((space) => space.cwd))
  const known = new Set(projects)
  const note = (path: string) => (open.has(path) ? 'has a space' : known.has(path) ? 'project' : '')
  if (looksLikePath(text)) return folders.map((path) => ({ path, note: note(path) }))
  const terms = termsOf(text)
  const matches = [...known].filter((path) => holds(terms, path))
  const named = (path: string) => (terms.length > 0 && holds(terms, pathBasename(path)) ? 0 : 1)
  return matches.sort((a, b) => Number(open.has(a)) - Number(open.has(b)) || named(a) - named(b)).map((path) => ({ path, note: note(path) }))
}

const NEW_WORKSPACE = 'new-workspace:'
/** A manager's `initialId` that opens it on "New space". */
export const NEW_SPACE_ID = 'new-space'
/** A manager's `initialId` that opens it on "New workspace" in one space. */
export const newWorkspaceIn = (spaceId: string) => `${NEW_WORKSPACE}${spaceId}`
export const newWorkspaceSpace = (id: string | undefined) => (id?.startsWith(NEW_WORKSPACE) ? id.slice(NEW_WORKSPACE.length) : null)
