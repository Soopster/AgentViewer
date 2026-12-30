// The search box's modes: sessions by default, then `>` commands, `@` files and `#` history.
// No renderer imports.
import type { PluginShellOverview } from '../../lib/plugins/shellOverview'
import { searchSessions, SEARCH_RESULT_LIMIT, sessionTrail } from './navigation'

export type OmniSearchMode = 'sessions' | 'commands' | 'files' | 'history'
const PREFIXES: Record<string, OmniSearchMode> = { '>': 'commands', '@': 'files', '#': 'history' }
export const SEARCH_PLACEHOLDER = 'Title or project · > commands · @ files · # history'
/** How many rows a search returns; the list scrolls, so this is not what fits on screen. */
export const SEARCH_LIST_LIMIT = 200
/** The index matches words, so one letter finds nearly everything. */
export const HISTORY_MIN_CHARS = 2

export function parseSearch(query: string): { mode: OmniSearchMode; term: string } {
  const mode = PREFIXES[query[0] ?? '']
  return mode ? { mode, term: query.slice(1).trim() } : { mode: 'sessions', term: query }
}

export type OmniSearchRow = { readonly key: string; readonly title: string; readonly detail: string; readonly run: () => void }

const clean = (text: string) => text.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]+/g, ' ').trim()

function openSession(overview: PluginShellOverview, session: Parameters<NonNullable<PluginShellOverview['openSession']>>[0]) {
  // The session being left is a visit even if it had not settled yet.
  sessionTrail.visit(overview.currentSession?.() ?? null)
  overview.openSession?.(session)
}

/** Rows that need no waiting. */
export function localRows(overview: PluginShellOverview, query: string, limit = SEARCH_RESULT_LIMIT): OmniSearchRow[] {
  const { mode, term } = parseSearch(query)
  if (mode === 'sessions') {
    return searchSessions(overview.listSessions?.() ?? [], term, sessionTrail.recent(), overview.snapshot.sessionKey, limit).map((session) => ({
      key: session.key,
      title: session.title,
      detail: [session.project, session.provider].filter(Boolean).join(' · '),
      run: () => openSession(overview, session),
    }))
  }
  if (mode !== 'commands') return []
  const words = term.toLowerCase().split(/\s+/).filter(Boolean)
  const lead = words.join(' ')
  return (overview.commands?.list?.() ?? [])
    .filter((command) => words.every((word) => `${command.label} ${command.id} ${command.detail ?? ''}`.toLowerCase().includes(word)))
    .sort((a, b) => Number(!a.label.toLowerCase().startsWith(lead)) - Number(!b.label.toLowerCase().startsWith(lead)) || a.label.localeCompare(b.label))
    .slice(0, limit)
    .map((command) => ({
      key: command.id,
      title: command.label,
      detail: command.detail || 'command',
      run: command.run ?? (() => overview.commands!.run(command.id)),
    }))
}

/** Rows the host has to fetch, or null when this query needs none. */
export function remoteRows(overview: PluginShellOverview, query: string, limit = SEARCH_RESULT_LIMIT): (() => Promise<OmniSearchRow[]>) | null {
  const { mode, term } = parseSearch(query)
  if (mode === 'files' && overview.searchFiles && overview.openFile) {
    return async () =>
      (await overview.searchFiles!(term)).slice(0, limit).map((path) => {
        const slash = path.lastIndexOf('/')
        return { key: path, title: path.slice(slash + 1), detail: path.slice(0, Math.max(0, slash)), run: () => overview.openFile!(path) }
      })
  }
  if (mode === 'history' && overview.searchHistory && term.length >= HISTORY_MIN_CHARS) {
    return async () =>
      (await overview.searchHistory!(term)).slice(0, limit).map((hit) => ({
        key: hit.session.key,
        title: clean(hit.session.title),
        detail: clean(hit.snippet),
        run: () => openSession(overview, hit.session),
      }))
  }
  return null
}

/** What to say when there are no rows. */
export function emptySearchText(overview: PluginShellOverview, query: string, state: 'loading' | 'failed' | 'done'): string {
  const { mode, term } = parseSearch(query)
  if (state === 'loading') return 'Searching…'
  if (state === 'failed') return 'Search failed'
  if (mode === 'files' && !overview.searchFiles) return 'File search is not available here'
  if (mode === 'history' && !overview.searchHistory) return 'History search is not available here'
  if (mode === 'history' && term.length < HISTORY_MIN_CHARS) return `Type at least ${HISTORY_MIN_CHARS} characters`
  return `No ${mode === 'history' ? 'history matches' : `${mode} match`}`
}
