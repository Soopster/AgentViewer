// A session reopened from disk (preparedDelivery.ts) must be the session that would have been read.
// Each open is a process of its own, over a real Claude store, so nothing is answered from memory.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const sessionId = '11111111-2222-4333-8444-555555555555'
const [step] = process.argv.slice(2)
if (step) {
  const { readAndBuildTranscriptAsync, retainTranscriptSession } = await import('./threadingWorkerClient')
  const session = {
    provider: 'claude' as const,
    sessionId,
    cwd: process.cwd(),
    ...(process.env.SMOKE_INSTANCE && { providerInstanceId: process.env.SMOKE_INSTANCE }),
  }
  if (step === 'ahead') {
    const { warmTranscriptAsync } = await import('./threadingWorkerClient')
    await warmTranscriptAsync(session as never, 'balanced', true, undefined, true)
    process.exit(0)
  }
  if (step === 'delete') {
    const { deleteViewSession } = await import('../../lib/sessionReads')
    await deleteViewSession(sessionId, 'claude')
    await new Promise((resolve) => setTimeout(resolve, 300))
    process.exit(0)
  }
  if (step === 'look' || step === 'stay') {
    retainTranscriptSession(session as never)
    const seen = async () => {
      const { provisional, transcriptCards } = await readAndBuildTranscriptAsync(session as never, 'balanced', true)
      return [provisional ?? false, transcriptCards!.filter((card) => card.category === 'diff').length]
    }
    const looks = [await seen()]
    if (step === 'stay') {
      await new Promise((resolve) => setTimeout(resolve, 1_300))
      looks.push(await seen())
    }
    await new Promise((resolve) => setTimeout(resolve, 400))
    console.log(JSON.stringify(looks))
    process.exit(0)
  }
  retainTranscriptSession(session as never)
  const read = (density: 'balanced' | 'dense') => readAndBuildTranscriptAsync(session as never, density, true)
  const detail = await read(step === 'dense' ? 'dense' : 'balanced')
  if (step === 'grow') {
    // Opened from disk, then written to: the next poll has to see it.
    appendFileSync(process.env.SMOKE_TRANSCRIPT!, process.env.SMOKE_LINE!)
    const next = await read('balanced')
    console.log(JSON.stringify([next.rawMessages.length, next.transcriptCards?.length, next.threadedMessages.length]))
    process.exit(0)
  }
  const { listViewSessionMessageWindow } = await import('../../lib/sessionReads')
  const { installWorkerSessionReads } = await import('./workerSessionReads')
  installWorkerSessionReads()
  const tail = await listViewSessionMessageWindow(sessionId, { tail: true, limit: 3 } as never, 'claude')
  const again = await read(step === 'dense' ? 'dense' : 'balanced')
  assert.equal(again.rawMessages.length, detail.rawMessages.length)
  console.log(
    JSON.stringify({
      info: detail.info,
      raw: [...detail.rawMessages],
      threaded: [...detail.threadedMessages],
      cards: [...(detail.transcriptCards ?? [])],
      labels: detail.turnDurationLabels,
      tail,
    }),
  )
  // Written after the reply is sent.
  await new Promise((resolve) => setTimeout(resolve, 400))
  process.exit(0)
}

const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'prepared-transcript-')))
try {
  const store = path.join(dir, 'claude'),
    cwd = path.join(dir, 'work'),
    project = path.join(store, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  for (const folder of [cwd, project]) mkdirSync(folder, { recursive: true })
  const transcript = path.join(project, `${sessionId}.jsonl`)
  let parent: string | null = null
  const line = (index: number) => {
    const uuid = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`
    const role = index % 2 ? 'assistant' : 'user'
    const content =
      index % 6 === 3
        ? [{ type: 'tool_use', id: `tool-${index}`, name: 'Bash', input: { command: `echo ${index}` } }]
        : index % 6 === 4
          ? [{ type: 'tool_result', tool_use_id: `tool-${index - 1}`, content: `out ${index}` }]
          : role === 'user'
            ? `Question ${index}`
            : [{ type: 'text', text: `Answer ${index} — **bold** ● \`code\`` }]
    const entry = {
      type: role,
      uuid,
      parentUuid: parent,
      sessionId,
      cwd,
      version: '2.1.0',
      isSidechain: false,
      userType: 'external',
      timestamp: new Date(1_790_000_000_000 + index * 1000).toISOString(),
      message: {
        role,
        content,
        ...(role === 'assistant' ? { id: `m${index}`, model: 'claude-opus-5-6', type: 'message', usage: { input_tokens: 1, output_tokens: 1 } } : {}),
      },
    }
    parent = uuid
    return `${JSON.stringify(entry)}\n`
  }
  writeFileSync(transcript, Array.from({ length: 60 }, (_, index) => line(index)).join(''))
  const cache = path.join(cwd, '.brumby-data', 'prepared-transcripts')
  const open = (what: string, env: Record<string, string> = {}) => {
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), what], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64e6,
      env: {
        ...process.env,
        CLAUDE_CONFIG_DIR: store,
        BRUMBY_TUI_BUILD_ID: 'one',
        BRUMBY_PLUGINS_DIR: path.join(dir, 'mods'),
        BRUMBY_UI_RECIPES_DIR: path.join(dir, 'recipes'),
        SMOKE_TRANSCRIPT: transcript,
        ...env,
      },
    })
    assert.equal(run.status, 0, run.stderr || run.stdout)
    return run.stdout.trim() && JSON.parse(run.stdout.trim().split('\n').at(-1)!)
  }
  // A stored file keeps its inode when it is read and gets another when it is written.
  const stored = () =>
    existsSync(cache)
      ? readdirSync(cache)
          .sort()
          .map((name) => `${name}:${statSync(path.join(cache, name)).ino}`)
      : []

  const uncached = open('read', { BRUMBY_PREPARED_TRANSCRIPTS: '0' })
  assert.deepEqual(stored(), [], 'turned off, it still stored a transcript')
  assert.equal(uncached.raw.length, 60)
  // Made ready before it is opened (the session list's read-ahead): opening it writes nothing.
  open('ahead')
  const ahead = stored()
  assert.equal(ahead.length, 1, 'read-ahead kept nothing')
  open('ahead')
  assert.deepEqual(stored(), ahead, 'read-ahead made a copy it already had')
  assert.deepEqual(open('read'), uncached, 'a session made ready differs from the one read')
  assert.deepEqual(stored(), ahead, 'a session made ready was read again when it was opened')
  rmSync(cache, { recursive: true })
  assert.deepEqual(open('read'), uncached)
  const first = stored()
  assert.equal(first.length, 1, 'the first open stored nothing')
  assert.equal(statSync(cache).mode & 0o777, 0o700)
  assert.equal(statSync(path.join(cache, readdirSync(cache)[0]!)).mode & 0o777, 0o600, 'a conversation is readable by others')

  assert.deepEqual(open('read'), uncached, 'a session opened from disk differs from the one read')
  assert.deepEqual(stored(), first, 'an unchanged session was read and stored again')
  // The first session after a launch names no instance; its row in the list names the default one.
  open('read', { SMOKE_INSTANCE: 'claude' })
  assert.deepEqual(stored(), first, 'the default instance was kept under two names')

  // Everything that changes how cards are drawn is part of the question.
  assert.notDeepEqual(open('dense').cards, undefined)
  assert.equal(stored().length, 2, 'another density was answered with these cards')
  open('read', { BRUMBY_TUI_BUILD_ID: 'two' })
  assert.equal(stored().length, 3, 'another build was answered with these cards')

  assert.deepEqual(open('grow', { SMOKE_LINE: line(60) + line(61) })[0], 62, 'a poll after a reopen missed what was written')
  const grown = open('read')
  assert.equal(grown.raw.length, 62, 'a changed session was shown as it was')
  assert.equal(grown.tail.messages.at(-1).uuid, grown.raw.at(-1).uuid)
  assert.deepEqual(open('read'), grown)

  // A damaged copy is only a slower open.
  for (const name of readdirSync(cache)) {
    chmodSync(path.join(cache, name), 0o600)
    writeFileSync(path.join(cache, name), 'broken')
  }
  assert.deepEqual(open('read'), grown)

  open('delete')
  assert.deepEqual(stored(), [], "a deleted session's conversation stayed on disk")

  // A long session is kept as it was first shown, without its shell diffs, and still gets them.
  for (const diffs of [1, 0]) {
    parent = null
    const row = (type: string, content: unknown, extra = {}) => {
      const entry = JSON.parse(line(0)) as { message: { content: unknown } }
      const uuid = randomUUID()
      const text = `${JSON.stringify({ ...entry, type, uuid, parentUuid: long, message: { ...entry.message, role: type, content }, ...extra })}\n`
      long = uuid
      return text
    }
    let long: string | null = null
    writeFileSync(
      transcript,
      row('user', 'Fix it') +
        row('assistant', [{ type: 'tool_use', id: 'fix', name: 'Bash', input: { command: 'python3 fix.py' } }]) +
        row('user', [{ type: 'tool_result', tool_use_id: 'fix', content: 'ok' }], {
          toolUseResult: {
            stdout: 'ok',
            stderr: '',
            ...(diffs && { bashEditDiff: { files: [{ filePath: `${cwd}/a.ts`, hunks: [{ oldStart: 1, newStart: 1, lines: ['-a', '+b'] }] }] } }),
          },
        }) +
        `${JSON.stringify({ type: 'file-history-snapshot', messageId: 'pad', snapshot: { pad: 'x'.repeat(17_000_000) } })}\n`,
    )
    open('ahead')
    const kept = stored()
    assert.equal(kept.length, 1, 'read-ahead did not keep a long session')
    assert.deepEqual(open('look'), [[true, 0]])
    assert.deepEqual(stored(), kept, 'a long session that was only passed was read again')
    assert.deepEqual(
      open('stay'),
      [
        [true, 0],
        [false, diffs],
      ],
      'the diffs never came',
    )
    const complete = stored()
    assert.notDeepEqual(complete, kept, 'the kept copy still lacks its diffs')
    assert.deepEqual(open('look'), [[false, diffs]], 'the diffs were looked up again')
    assert.deepEqual(stored(), complete)
    open('delete')
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
}
console.log('prepared transcript smoke passed')
