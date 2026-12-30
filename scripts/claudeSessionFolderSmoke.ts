// Claude sessions are read from the folder they are known to be in, and still found when they are
// not there; and one pass over a transcript gives what the SDK's own two reads give.
//
// Run with bun, over a hand-written store.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { getSessionMessages, listSessions } from '@anthropic-ai/claude-agent-sdk'

const directory = mkdtempSync(path.join(tmpdir(), 'claude-folder-'))
process.env.CLAUDE_CONFIG_DIR = path.join(directory, 'claude')
process.chdir(directory)
const { claudeSessionOptions, noteClaudeSessionFolder, readClaudeSessionInfo } = await import('../lib/claudeSessionFolder')
const { readClaudeTranscript } = await import('../lib/claudeTranscriptPass')
const { claudeAdapter } = await import('../lib/adapters/claude')

const project = (cwd: string) => path.join(process.env.CLAUDE_CONFIG_DIR!, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
function write(cwd: string, sessionId = randomUUID(), folder = cwd) {
  let parentUuid: string | null = null
  const row = (type: string, message: unknown, extra = {}) => {
    const uuid = randomUUID()
    const line = JSON.stringify({
      isSidechain: false,
      sessionId,
      cwd,
      userType: 'external',
      version: '2.1.0',
      parentUuid,
      type,
      uuid,
      timestamp: new Date().toISOString(),
      message,
      ...extra,
    })
    parentUuid = uuid
    return line
  }
  const lines = [
    row('user', { role: 'user', content: 'Fix it' }),
    row('assistant', {
      id: 'm1',
      type: 'message',
      role: 'assistant',
      model: 'smoke',
      content: [{ type: 'tool_use', id: 'fix', name: 'Bash', input: { command: 'python3 fix.py' } }],
    }),
    row(
      'user',
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'fix', content: 'done' }] },
      {
        toolUseResult: {
          stdout: 'done',
          stderr: '',
          bashEditDiff: { files: [{ filePath: `${cwd}/a.ts`, hunks: [{ oldStart: 1, newStart: 1, lines: ['-old', '+new'] }] }] },
        },
      },
    ),
    row('system', undefined, { subtype: 'local_command', content: 'note', level: 'info' }),
    row('assistant', { id: 'm2', type: 'message', role: 'assistant', model: 'smoke', content: [{ type: 'text', text: 'Done' }] }),
  ]
  mkdirSync(project(folder), { recursive: true })
  writeFileSync(path.join(project(folder), `${sessionId}.jsonl`), `${lines.join('\n')}\n`)
  return sessionId
}

try {
  const here = write('/tmp/folder-a')
  assert.equal(claudeSessionOptions(here).dir, undefined, 'a folder nobody named was used')
  const searched = await readClaudeSessionInfo(here)
  assert.equal(claudeSessionOptions(here).dir, undefined, 'a folder was used before the SDK found the session there')
  assert.deepEqual(await readClaudeSessionInfo(here), searched)
  assert.equal(claudeSessionOptions(here).dir, '/tmp/folder-a')

  // Listing names the folders, so the first read of a session does not search either.
  const listed = write('/tmp/folder-b')
  await claudeAdapter.listSessions!({ limit: 20, offset: 0 } as never)
  await readClaudeSessionInfo(listed)
  assert.equal(claudeSessionOptions(listed).dir, '/tmp/folder-b')

  // Moved to another project's folder while it was known.
  mkdirSync(project('/tmp/folder-c'), { recursive: true })
  renameSync(path.join(project('/tmp/folder-b'), `${listed}.jsonl`), path.join(project('/tmp/folder-c'), `${listed}.jsonl`))
  assert.equal((await readClaudeSessionInfo(listed))?.sessionId, listed, 'a moved session was not found')
  assert.equal(claudeSessionOptions(listed).dir, undefined)
  assert.equal((await claudeAdapter.readAllMessages!(listed)).messages.length > 0, true)

  // Its transcript names a folder it is not filed under (it changed directory).
  const wandered = write('/tmp/elsewhere', undefined, '/tmp/folder-a')
  for (let i = 0; i < 3; i++) assert.equal((await readClaudeSessionInfo(wandered))?.cwd, '/tmp/elsewhere')
  assert.equal(claudeSessionOptions(wandered).dir, undefined)

  // An older copy in the folder that was named is not the session that was listed.
  const copied = write('/tmp/folder-a')
  noteClaudeSessionFolder({ sessionId: copied, cwd: '/tmp/folder-a', lastModified: Date.now() + 60_000 })
  assert.ok(await readClaudeSessionInfo(copied))
  assert.equal(claudeSessionOptions(copied).dir, undefined, 'an older copy was taken for the session')
  assert.equal(await readClaudeSessionInfo(randomUUID()), undefined)

  // One pass: what the SDK's own read gives, and the diffs with it.
  for (const { sessionId } of await listSessions()) {
    const { messages, readReports } = await readClaudeTranscript(sessionId, true)
    assert.deepEqual(messages, await getSessionMessages(sessionId, { includeSystemMessages: true }))
    let reports = 0
    await readReports!(sessionId, false, () => {
      reports++
    })
    assert.equal(reports, 1)
    assert.equal((await readClaudeTranscript(sessionId, false)).readReports, undefined)
  }
  const { messages } = await claudeAdapter.readAllMessages!(here)
  assert.ok(JSON.stringify(messages).includes('"fileChanges"'), 'the shell diff was lost')
  // Its folder being known does not hide what is written next.
  appendFileSync(
    path.join(project('/tmp/folder-a'), `${here}.jsonl`),
    `${JSON.stringify({ isSidechain: false, sessionId: here, cwd: '/tmp/folder-a', version: '2.1.0', parentUuid: messages.at(-1)!.uuid, type: 'user', uuid: randomUUID(), timestamp: new Date().toISOString(), message: { role: 'user', content: 'More' } })}\n`,
  )
  assert.equal((await claudeAdapter.readAllMessages!(here)).messages.length, messages.length + 1)
  console.log('claude session folder smoke passed')
} finally {
  process.chdir(tmpdir())
  rmSync(directory, { recursive: true, force: true })
}
process.exit(0)
