// Chesterton's Fence against a real provenance index: an edit that removes
// another session's recent lines is held once with that session's reason, and a
// revert that lands is reported once, saying whether the agent had been warned.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { SessionMessage } from '../lib/types'

const workspace = await realpath(await mkdtemp(path.join(tmpdir(), 'fence-smoke-')))
process.chdir(workspace)
const repo = path.join(workspace, 'repo')
await mkdir(path.join(repo, '.git'), { recursive: true })
await mkdir(path.join(repo, 'src'), { recursive: true })

const FIX = '  await nextFrame() // tab strip must settle before scroll restores'
const tabs = path.join(repo, 'src', 'tabs.ts')
const tabsText = ['export async function switchTab(tab: Tab) {', '  selectTab(tab)', FIX, '  restoreScroll(tab)', '}', ''].join('\n')
await writeFile(tabs, tabsText)
const OLD_FIX = '  retryCount = Math.min(retryCount + 1, MAX_RETRIES)'
const retry = path.join(repo, 'src', 'retry.ts')
await writeFile(retry, ['export function bump() {', OLD_FIX, '}', ''].join('\n'))

const { syncPersistedSessions, syncPersistedSessionMessages } = await import('../lib/sessionPersistence')
const now = Date.now()
const HOUR = 60 * 60 * 1000
const message = (sessionId: string, uuid: string, type: 'user' | 'assistant', content: unknown, at: number): SessionMessage => ({
  type,
  uuid,
  session_id: sessionId,
  parent_tool_use_id: null,
  timestamp: new Date(at).toISOString(),
  message: { role: type, content } as SessionMessage['message'],
})
const edit = (id: string, file: string, oldText: string, newText: string) => ({
  type: 'tool_use',
  id,
  name: 'Edit',
  input: { file_path: file, old_string: oldText, new_string: newText },
})

await syncPersistedSessions([
  { sessionId: 'codex-a', provider: 'codex', cwd: repo, summary: 'Fix tab double render', lastModified: now - 2 * HOUR },
  { sessionId: 'codex-old', provider: 'codex', cwd: repo, summary: 'Retry cap', lastModified: now - 30 * 24 * HOUR },
  { sessionId: 'claude-b', provider: 'claude', cwd: repo, summary: 'Clean up tabs', lastModified: now },
  { sessionId: 'claude-d', provider: 'claude', cwd: repo, summary: 'Refactor tabs', lastModified: now },
  { sessionId: 'codex-z', provider: 'codex', cwd: repo, summary: 'Add guard', lastModified: now - 3 * HOUR },
  { sessionId: 'claude-own', provider: 'claude', cwd: repo, summary: 'Rewrite guard', lastModified: now - HOUR },
])
const DUP = '  if (!session) throw new Error("no session")'
const guard = path.join(repo, 'src', 'guard.ts')
await writeFile(guard, ['export function check(session) {', DUP, '}', ''].join('\n'))
await syncPersistedSessionMessages('codex', 'codex-z', [
  message('codex-z', 'z-u1', 'user', 'guard against a missing session', now - 3 * HOUR),
  message('codex-z', 'z-a1', 'assistant', [edit('z-t1', guard, 'x', DUP)], now - 3 * HOUR),
])
await syncPersistedSessionMessages('claude', 'claude-own', [
  message('claude-own', 'own-u1', 'user', 'rewrite the guard', now - HOUR),
  message('claude-own', 'own-a1', 'assistant', [edit('own-t1', guard, 'y', DUP)], now - HOUR),
])
await syncPersistedSessionMessages('codex', 'codex-a', [
  message('codex-a', 'a-u1', 'user', 'switching tabs restores the scroll position before the strip has laid out, fix it', now - 2 * HOUR),
  message(
    'codex-a',
    'a-a1',
    'assistant',
    [edit('a-t1', tabs, '  selectTab(tab)\n  restoreScroll(tab)', `  selectTab(tab)\n${FIX}\n  restoreScroll(tab)`)],
    now - 2 * HOUR,
  ),
])
await syncPersistedSessionMessages('codex', 'codex-old', [
  message('codex-old', 'o-u1', 'user', 'cap the retries', now - 30 * 24 * HOUR),
  message('codex-old', 'o-a1', 'assistant', [edit('o-t1', retry, 'x', OLD_FIX)], now - 30 * 24 * HOUR),
])

const { checkFenceForEdit, findTurnReverts, codexApprovalAsFileChange } = await import('../lib/fence/service')
const claudeB = { provider: 'claude' as const, sessionId: 'claude-b' }
const removeFix = { file_path: tabs, old_string: `  selectTab(tab)\n${FIX}`, new_string: '  selectTab(tab)' }

// 1. Another session's recent line: held, with that session's reason.
const warning = await checkFenceForEdit({ actor: claudeB, toolName: 'Edit', toolInput: removeFix })
assert(warning, "removing another session's recent fix was not held")
assert(warning.includes('Codex') && warning.includes('before the strip has laid out'), `the hold does not carry the owner and its prompt:\n${warning}`)
assert(warning.includes('retry the same edit'), 'the hold does not say how to proceed')
// 2. Shown once: the retry goes through to the ordinary approval.
assert.equal(await checkFenceForEdit({ actor: claudeB, toolName: 'Edit', toolInput: removeFix }), null, 'the same edit was held twice')
// 3. Its own line is the session's to change.
assert.equal(
  await checkFenceForEdit({ actor: { provider: 'codex', sessionId: 'codex-a' }, toolName: 'Edit', toolInput: removeFix }),
  null,
  'a session was held for removing its own line',
)
// 4. A month-old reason is history.
assert.equal(
  await checkFenceForEdit({ actor: claudeB, toolName: 'Edit', toolInput: { file_path: retry, old_string: OLD_FIX, new_string: '  retryCount += 1' } }),
  null,
  'a 30-day-old line was defended',
)
// 5. A whole-file write that drops the line is held too.
const writeWarning = await checkFenceForEdit({
  actor: { provider: 'claude', sessionId: 'claude-c' },
  toolName: 'Write',
  toolInput: { file_path: tabs, content: 'export async function switchTab(tab: Tab) {\n  selectTab(tab)\n  restoreScroll(tab)\n}\n' },
})
assert(writeWarning?.includes('1 line(s)'), `a whole-file write dropping the fix was not held:\n${writeWarning}`)
// 6. A relative path resolves against the session's cwd.
assert(
  await checkFenceForEdit({
    actor: { provider: 'claude', sessionId: 'claude-rel' },
    toolName: 'Edit',
    toolInput: { ...removeFix, file_path: 'repo/src/tabs.ts' },
  }),
  'a relative path against the process cwd was not resolved',
)
// 7. Codex's approval map is read like its transcript.
const [codexTool, codexInput] = codexApprovalAsFileChange('apply_patch', {
  fileChanges: { [tabs]: { update: { unified_diff: `@@ -1,4 +1,3 @@\n   selectTab(tab)\n-${FIX}\n   restoreScroll(tab)` } } },
})
assert.equal(codexTool, 'FileChange')
assert(
  await checkFenceForEdit({
    actor: { provider: 'codex', sessionId: 'codex-e' },
    toolName: 'apply_patch',
    toolInput: { fileChanges: { [tabs]: { update: { unified_diff: `-${FIX}` } } } },
  }),
  `Codex's approval shape was not held (${JSON.stringify(codexInput).slice(0, 80)})`,
)

// 8. The revert lands: reported once, and it says the agent was warned.
const turn = (sessionId: string, uuid: string, oldText: string, newText: string) => [
  message(sessionId, `${uuid}-u`, 'user', 'tidy up switchTab', now),
  message(sessionId, uuid, 'assistant', [edit(`${uuid}-t`, tabs, oldText, newText)], now),
]
const [warned] = await findTurnReverts({ actor: claudeB, messages: turn('claude-b', 'b-a1', removeFix.old_string, removeFix.new_string) })
assert(warned, 'a landed revert was not reported')
assert(warned.title.includes("Codex's work in tabs.ts") && warned.detail.includes('was shown the reason'), `${warned.title}\n${warned.detail}`)
assert.equal(
  (await findTurnReverts({ actor: claudeB, messages: turn('claude-b', 'b-a1', removeFix.old_string, removeFix.new_string) })).length,
  0,
  'one turn was reported twice',
)
// 9. A session that never asked (accept-edits) is reported as not warned.
const [unwarned] = await findTurnReverts({
  actor: { provider: 'claude', sessionId: 'claude-d' },
  messages: turn('claude-d', 'd-a1', removeFix.old_string, removeFix.new_string),
})
assert(unwarned?.detail.includes('No approval was asked'), `the unwarned revert reads as warned:\n${unwarned?.detail}`)
// 10. Moving the line is not undoing it.
assert.equal(
  (
    await findTurnReverts({
      actor: { provider: 'claude', sessionId: 'claude-m' },
      messages: turn('claude-m', 'm-a1', `  selectTab(tab)\n${FIX}`, `${FIX}\n  selectTab(tab)`),
    })
  ).length,
  0,
  'a moved line was reported as a revert',
)

// 10b. A line the actor wrote last is its own, even if another session added it first.
const ownTurn = [
  message('claude-own', 'own-u2', 'user', 'drop the guard', now),
  message('claude-own', 'own-a2', 'assistant', [edit('own-t2', guard, `export function check(session) {\n${DUP}`, 'export function check(session) {')], now),
]
assert.equal(
  (await findTurnReverts({ actor: { provider: 'claude', sessionId: 'claude-own' }, messages: ownTurn })).length,
  0,
  'removing a line the actor wrote last was reported as undoing another session',
)

// 11. Through the plugin: a hold is a deny carrying the reason.
const { behavior } = await import('../plugins/chestertons-fence/server')
const decision = await behavior.permission!({
  target: { provider: 'claude', sessionId: 'claude-p' },
  signal: new AbortController().signal,
  request: { kind: 'file', toolName: 'Edit', input: removeFix },
})
assert.equal(decision?.decision, 'deny')
assert(decision?.reason?.includes("Chesterton's Fence"))
assert.equal(
  await behavior.permission!({
    target: { provider: 'claude', sessionId: 'claude-p' },
    signal: new AbortController().signal,
    request: { kind: 'command', toolName: 'Bash', command: 'ls' },
  }),
  undefined,
  'a command was judged',
)

console.log(
  "Chesterton's Fence: holds another session's recent lines once with its reason, ignores its own and old lines, reads Write and Codex approvals, and reports landed reverts once.",
)
