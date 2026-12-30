// Looking at a Claude session never starts its CLI to list slash commands: it gets the list its
// project already has, and the whole one is read when the composer is used.
//
// Run with bun, over a hand-written store and the real route; only the CLI is a stand-in.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
// @ts-ignore Bun provides standalone module mocks.
import { mock } from 'bun:test'
import type { NextRequest } from 'next/server'

const directory = mkdtempSync(path.join(tmpdir(), 'known-commands-'))
process.env.CLAUDE_CONFIG_DIR = path.join(directory, 'claude')
function writeSession(cwd: string): string {
  const sessionId = randomUUID()
  const project = path.join(process.env.CLAUDE_CONFIG_DIR!, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(project, { recursive: true })
  writeFileSync(
    path.join(project, `${sessionId}.jsonl`),
    `${JSON.stringify({ isSidechain: false, sessionId, cwd, userType: 'external', version: '2.1.0', parentUuid: null, type: 'user', uuid: randomUUID(), timestamp: new Date().toISOString(), message: { role: 'user', content: 'Hello' } })}\n`,
  )
  return sessionId
}
const [first, second, elsewhere] = [writeSession('/tmp/known-a'), writeSession('/tmp/known-a'), writeSession('/tmp/known-b')]

let started = 0
mock.module('../lib/sdkControlQuery', () => ({
  createSessionControlQuery: () => {
    started += 1
    return { supportedCommands: async () => [{ name: 'deploy', description: 'Ship it', argumentHint: '' }], close() {} }
  },
}))

const home = process.cwd()
process.chdir(directory)
try {
  const { GET } = await import('../app/api/sessions/[sessionId]/commands/route')
  const read = async (sessionId: string, query = '') =>
    (await GET(new Request(`http://localhost/commands?provider=claude${query}`) as NextRequest, { params: Promise.resolve({ sessionId }) })).json()
  const commands = [{ command: '/deploy', description: 'Ship it' }]

  assert.deepEqual(await read(first, '&known=1'), { commands: [], known: true })
  assert.equal(started, 0, 'looking at a session started its CLI')
  assert.deepEqual(await read(first), { commands })
  assert.equal(started, 1)
  assert.deepEqual(await read(second, '&known=1'), { commands, known: true }, 'the project already had a list')
  assert.deepEqual(await read(elsewhere, '&known=1'), { commands: [], known: true }, "another project was given this one's commands")
  assert.equal(started, 1)
  console.log('Known commands smoke passed')
} finally {
  process.chdir(home)
  rmSync(directory, { recursive: true, force: true })
}
process.exit(0)
