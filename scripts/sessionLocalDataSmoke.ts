// Deleting a session takes what Brumby kept about it, and two processes cannot undo each other's changes.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const previous = process.cwd()
const root = mkdtempSync(path.join(tmpdir(), 'brumby-local-data-'))
const data = path.join(root, '.brumby-data')
mkdirSync(data)
process.chdir(root)
process.env.BRUMBY_PR_WATCH_DIR = data
try {
  const bookmarks = await import('../lib/messageBookmarks')
  const bridge = await import('../lib/bridgeMessages')
  const goals = await import('../lib/sessionGoalStore')
  const recaps = await import('../lib/sessionRecapStore')
  const inbox = await import('../lib/sessionInbox')
  const watches = await import('../lib/github/watchStore')
  const { removeSessionLocalData } = await import('../lib/sessionLocalData')

  const pr = { url: 'https://github.com/o/r/pull/1', number: 1, title: 'One', state: 'OPEN', cwd: root } as never
  const seed = async (provider: 'claude' | 'lmstudio', sessionId: string, providerInstanceId?: string) => {
    const target = { provider, sessionId, providerInstanceId }
    await bookmarks.setMessageBookmark({ provider, sessionId, uuid: 'm1', bookmarked: true })
    if (provider === 'claude') await bridge.addBridgeMessage(provider, sessionId, 'sent', 'hello', undefined, providerInstanceId)
    await goals.createSessionGoal({ target, objective: 'Finish' })
    await recaps.writeSessionRecap(target, { text: 'Recap', at: new Date().toISOString() } as never)
    await inbox.updateSessionInboxState({ ...target, action: 'link-pr', linkedPr: pr })
    watches.startPrWatch(target, pr, root)
  }
  const held = async (provider: 'claude' | 'lmstudio', sessionId: string, providerInstanceId?: string) => {
    const target = { provider, sessionId, providerInstanceId }
    return {
      bookmarks: (await bookmarks.getSessionBookmarks(provider, sessionId)).length,
      bridge: (await bridge.loadBridgeMessagesForSession(provider, sessionId, providerInstanceId)).length,
      goal: Number(!!(await goals.readSessionGoal(target))),
      inbox: Number(!!(await inbox.readSessionInboxState(provider, sessionId, providerInstanceId))),
      watch: Number(!!watches.findPrWatch(target)),
    }
  }
  const all = { bookmarks: 1, bridge: 1, goal: 1, inbox: 1, watch: 1 }
  const none = { bookmarks: 0, bridge: 0, goal: 0, inbox: 0, watch: 0 }

  await seed('claude', 'gone')
  await seed('claude', 'kept')
  await seed('claude', 'account', 'work')
  assert.deepEqual(await held('claude', 'gone'), all)
  await removeSessionLocalData('claude', 'gone', 'claude')
  assert.deepEqual(await held('claude', 'gone'), none, 'nothing is left of the deleted session')
  assert.deepEqual(await held('claude', 'kept'), all, 'another session is untouched')
  await removeSessionLocalData('claude', 'account', 'work')
  assert.deepEqual(await held('claude', 'account', 'work'), none, "a second account's session goes too")
  for (const name of ['message-bookmarks', 'bridge-messages', 'session-goals', 'session-recaps', 'session-inbox', 'pr-watches']) {
    const text = readFileSync(path.join(data, `${name}.json`), 'utf8')
    assert.ok(!text.includes('gone') && !text.includes('account') && text.includes('kept'), `${name}.json holds only the kept session`)
  }

  // Through the real delete, with a provider whose sessions are local files.
  mkdirSync(path.join(data, 'lmstudio-sessions'), { recursive: true })
  await seed('lmstudio', 'local')
  const { deleteViewSession } = await import('../lib/sessionReads')
  await deleteViewSession('local', 'lmstudio')
  assert.deepEqual(await held('lmstudio', 'local'), none, 'deleteViewSession clears local data')

  // Another process changing the file is seen, and not written over.
  const file = path.join(data, 'message-bookmarks.json')
  const edited = JSON.parse(readFileSync(file, 'utf8'))
  edited['codex::elsewhere'] = [{ provider: 'codex', sessionId: 'elsewhere', uuid: 'x', createdAt: 1 }]
  writeFileSync(file, JSON.stringify(edited))
  await bookmarks.setMessageBookmark({ provider: 'claude', sessionId: 'kept', uuid: 'm2', bookmarked: true })
  assert.equal((await bookmarks.getSessionBookmarks('codex', 'elsewhere')).length, 1, "the other process's bookmark survives")
  await Promise.all(
    Array.from({ length: 20 }, (_, index) => bookmarks.setMessageBookmark({ provider: 'claude', sessionId: 'burst', uuid: `b${index}`, bookmarked: true })),
  )
  assert.equal((await bookmarks.getSessionBookmarks('claude', 'burst')).length, 20, 'concurrent bookmarks all land')

  const kept = { provider: 'claude', sessionId: 'kept' } as const
  await inbox.readSessionInboxState('claude', 'kept')
  await recaps.readSessionRecap(kept) // cached now
  const inboxFile = path.join(data, 'session-inbox.json'),
    recapFile = path.join(data, 'session-recaps.json')
  const otherInbox = JSON.parse(readFileSync(inboxFile, 'utf8'))
  otherInbox.states['codex:codex:elsewhere'] = { pinnedAt: 1 }
  const otherRecaps = JSON.parse(readFileSync(recapFile, 'utf8'))
  otherRecaps.enabled = true
  writeFileSync(inboxFile, JSON.stringify(otherInbox))
  writeFileSync(recapFile, JSON.stringify(otherRecaps))
  await Promise.all([
    ...Array.from({ length: 10 }, (_, index) => inbox.updateSessionInboxState({ provider: 'claude', sessionId: `pin${index}`, action: 'pin' })),
    ...Array.from({ length: 10 }, (_, index) =>
      recaps.writeSessionRecap({ provider: 'claude', sessionId: `recap${index}` }, { text: 'Recap', at: new Date().toISOString() } as never),
    ),
  ])
  const states = JSON.parse(readFileSync(inboxFile, 'utf8')).states,
    recapsNow = JSON.parse(readFileSync(recapFile, 'utf8'))
  assert.ok(states['codex:codex:elsewhere'] && states['claude:claude:pin0'] && states['claude:claude:pin9'], 'inbox changes from both processes land')
  assert.ok(recapsNow.enabled, "the other process's recap switch survives")
  assert.equal(Object.keys(recapsNow.recaps).filter((key) => key.includes('"recap')).length, 10, 'concurrent recaps all land')

  // A damaged file is an error, never an empty list to save over.
  for (const [name, write] of [
    ['message-bookmarks', () => bookmarks.setMessageBookmark({ provider: 'claude', sessionId: 'kept', uuid: 'm3', bookmarked: true })],
    ['bridge-messages', () => bridge.addBridgeMessage('claude', 'kept', 'sent', 'more')],
    ['session-goals', () => goals.createSessionGoal({ target: { provider: 'claude', sessionId: 'kept' }, objective: 'Again' })],
    ['session-inbox', () => inbox.updateSessionInboxState({ ...kept, action: 'pin' })],
    ['session-recaps', () => recaps.setSessionRecapsEnabled(true)],
  ] as const) {
    const damaged = path.join(data, `${name}.json`)
    writeFileSync(damaged, '{"half":')
    await assert.rejects(write, /./, `${name}: a write to a damaged file fails`)
    assert.equal(readFileSync(damaged, 'utf8'), '{"half":', `${name}: the damaged file is left as it was`)
  }
  await assert.rejects(bookmarks.listAllBookmarks())
  assert.equal((await inbox.readSessionInboxStates([kept])).size, 0, 'a damaged inbox does not stop the session list')
  console.log('session local data smoke passed')
} finally {
  process.chdir(previous)
  rmSync(root, { recursive: true, force: true })
}
