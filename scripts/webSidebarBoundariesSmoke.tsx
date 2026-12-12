import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import SessionList from '../components/SessionList'
import { SidebarProvider } from '../components/ui/sidebar'
import type { Session, SubagentSummary } from '../lib/types'
import { bestScore, indexPaletteSessions, rankPaletteSessions, highlightedSnippetParts, highlightTermsForQuery, sessionTabKey } from '../components/command-palette/searchModel'
import { sessionAttentionPresentation } from '../components/session-list/presentation'
import { SidebarRowsContext } from '../components/session-list/contexts'
import { SessionRowGroup } from '../components/session-list/SessionRowGroup'
import { groupByProject, indexSession } from '../lib/sessionListModel'

const sessions: Session[] = [
  { sessionId: 'shared', provider: 'claude', summary: 'Review sidebar', firstPrompt: 'Separate filtering from presentation', cwd: '/src/alpha', tag: 'review, work', lastModified: Date.parse('2026-10-29T00:00:00Z') },
  { sessionId: 'shared', provider: 'codex', providerInstanceId: 'codex-work', customTitle: 'Implement sidebar', cwd: '/src/beta', tag: 'work', lastModified: Date.parse('2026-10-28T00:00:00Z') },
  { sessionId: 'other', provider: 'opencode', summary: 'Check stream', cwd: '/src/alpha', firstPrompt: 'Check stream', createdAt: '2026-10-27T00:00:00Z' },
]
const noop = () => {}
const props: React.ComponentProps<typeof SessionList> = {
  sessions, loading: false, error: null, provider: 'all', providerInstanceId: 'all', providerInstances: [],
  switchingProvider: false, selectedId: 'codex-work:shared', selectedProject: null,
  teamAttention: { 'claude:shared': { waiting: 1, finished: 0 } },
  onSelect: noop, onSelectProject: noop, onRename: noop, onTag: noop,
  onChangeProvider: noop, scopeMode: 'all', scopeProjectName: null, canScopeToProject: true,
  includeWorktrees: true, onChangeScope: noop, onToggleWorktrees: noop, onOpenCommandPalette: noop,
  onOpenCoordinator: noop, canOpenGit: true, onOpenGit: noop,
  onNewSession: noop,
}
// Guard the sidebar structure, including the metadata-driven Messaging launcher,
// teammate attention, loading/error/empty states, and both sidebar sizes.
const html = [true, false].flatMap(defaultOpen => [
  {}, { loading: true }, { error: 'Fixture error' }, { sessions: [] },
].map(overrides => renderToStaticMarkup(
  <SidebarProvider defaultOpen={defaultOpen}><SessionList {...props} {...overrides} /></SidebarProvider>,
)))
assert.ok(html[0]!.includes('codex-work:shared'))
assert.ok(html[0]!.includes('Review sidebar'))
assert.ok(html[4]!.includes('Expand sidebar'))
const digest = createHash('sha256').update(JSON.stringify(html)).digest('hex')
assert.ok(html[0]!.includes('aria-label="Open cross-session messaging"'))
assert.match(html[0]!, /aria-label="Open cross-session messaging"[^>]*><svg[^>]*width="15"[^>]*height="15"[^>]*lucide-mail/,
  'the messaging launcher matches the adjacent shortcut icons')
// The run dashboard and Agent Operations launchers are plugin dashboards too, in metadata order.
const launchers = [...html[0]!.matchAll(/aria-label="(Open (?:run dashboard|Agent Operations dashboard|cross-session messaging))"/g)].map(match => match[1])
assert.deepEqual(launchers, ['Open run dashboard', 'Open Agent Operations dashboard', 'Open cross-session messaging'])
assert.ok(html[4]!.includes('aria-label="Open run dashboard"') && html[4]!.includes('aria-label="Open Agent Operations dashboard"'), 'the collapsed rail lost a dashboard launcher')
for (const label of ['Search sessions', 'Provider', 'Show sessions', 'Sort sessions', 'Session scope']) {
  assert.ok(html[0]!.includes(`aria-label="${label}"`), `missing sidebar control ${label}`)
}
assert.equal(digest, '618676ad21e206cb5cf380780db1457ac49327ba405701ff0db7ebe99b5b5e5c')
const explorerRow = (session: Session, knownChildren: Session[] = [], subagentSummaries?: ReadonlyMap<string, SubagentSummary[]>) => renderToStaticMarkup(
  <SidebarRowsContext.Provider value={{ compact: true, explorer: true, subagentSummaries, openKeys: new Set(), openMenu: noop, renameKey: null, clearRename: noop }}>
    <SessionRowGroup session={session} selected={false} selectedId={null} hydrated={false}
      knownChildren={knownChildren} onSelect={noop} onRename={noop} onTag={noop} />
  </SidebarRowsContext.Provider>,
)
const summary: SubagentSummary = { agentId: 'agent', provider: 'claude', messageCount: 1, usage: { inputTokens: 1, outputTokens: 0, cacheReadTokens: 0 } }
assert.match(explorerRow(sessions[0]!, [], new Map([['claude:shared', [summary]]])),
  /data-session-key="claude:shared"[^>]*><div[^>]*><span[^>]*><button[^>]*aria-label="Expand subagents"/,
  'Explorer places the disclosure inside the row with confirmed Claude subagents')
assert.doesNotMatch(explorerRow(sessions[0]!), /aria-label="Expand subagents"/, 'Claude alone does not imply subagents')
assert.doesNotMatch(explorerRow(sessions[1]!), /aria-label="Expand subagents"/, 'a session without subagents keeps an empty gutter')
const child: Session = { sessionId: 'child', provider: 'codex', providerInstanceId: 'codex-work', parentSessionId: 'shared' }
const { childrenByParentId } = groupByProject([...sessions, child].map(indexSession))
assert.deepEqual([...childrenByParentId], [['codex@codex-work:shared', [child]]], 'a child belongs to its qualified parent only')
assert.match(explorerRow(sessions[1]!, [child]), /aria-label="Expand subagents"/, 'a catalog child also enables the disclosure')
assert.equal(sessionTabKey(sessions[1]!), 'codex-work:shared')
assert.notEqual(sessionTabKey(sessions[0]!), sessionTabKey(sessions[1]!))
const catalog = indexPaletteSessions(sessions)
const recent = rankPaletteSessions(catalog, '')
assert.deepEqual(recent.sessions.map(item => item.entry.session), sessions)
assert.deepEqual(recent.projects.map(project => project.label), ['alpha', 'beta'])
const matched = rankPaletteSessions(catalog, 'presentation separate')
assert.deepEqual(matched.sessions.map(item => item.entry.session), [sessions[0]])
assert.deepEqual(matched.projects.map(project => project.sessions), [[sessions[0], sessions[2]]],
  'a matching prompt should return its whole project')
assert.equal(matched.projects[0].score, matched.sessions[0].score)
assert.equal(rankPaletteSessions(catalog, 'beta').projects[0].score, 300, 'project name should win over path substring')
assert.equal(rankPaletteSessions(catalog, 'missing').projects.length, 0)
assert.ok(bestScore(['alpha'], 'alpha') > bestScore(['alpha task'], 'alpha'))
assert.ok(bestScore(['alpha task'], 'alpha') > bestScore(['task alpha'], 'alpha'))
assert.equal(bestScore(['other task'], 'alpha'), -1)
const snippet = 'Review ALPHA task in alpha.ts'
const parts = highlightedSnippetParts(snippet, highlightTermsForQuery('alpha task'))
assert.equal(parts.map(part => part.text).join(''), snippet)
assert.deepEqual(parts.filter(part => part.highlight).map(part => part.text), ['ALPHA task', 'alpha'])
assert.equal(sessionAttentionPresentation({ waiting: 1, finished: 3 })?.label, '! 1')
assert.equal(sessionAttentionPresentation({ waiting: 0, finished: 1 })?.color, 'var(--green)')
assert.equal(sessionAttentionPresentation({ waiting: 0, finished: 0 }), null)
console.log('Web sidebar boundaries: rendered output parity passed')
