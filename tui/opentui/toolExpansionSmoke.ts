import assert from 'node:assert/strict'
import { buildThreadedMessages, computeTurnDurationsMs, type ThreadedMessage } from '../../lib/threading'
import { buildTranscriptTaskContext, formatTranscriptCard, formatTranscriptCards } from '../format'
import { registerTuiToolFormatter } from '../format/registry'
import { buildInputPerfMessages } from './inputPerfFixture'
import { formatTranscriptCardsAsync, retainTranscriptSession } from './threadingWorkerClient'

const session = { provider: 'claude' as const, sessionId: 'expansion' }
const threaded = buildThreadedMessages(buildInputPerfMessages('realistic', 500, session.sessionId))
const release = retainTranscriptSession(session)
const { activeForms, taskRegistry } = buildTranscriptTaskContext(threaded)
const durations = computeTurnDurationsMs(threaded)
for (const density of ['balanced', 'dense', 'comfortable'] as const) {
  const expected = threaded.map((message) => formatTranscriptCard(message, density, activeForms, taskRegistry, durations.get(message.uuid)))
  const delivered = await formatTranscriptCardsAsync(session, threaded, density, true)
  const local = formatTranscriptCards(threaded, density)
  for (const cards of [local, delivered]) {
    if (density === 'balanced') {
      const read = cards.findIndex((card) => Object.getOwnPropertyDescriptor(card, 'codeBlocks')?.get)
      const bash = cards.findIndex((card) => card.toolNames?.includes('Bash') && Object.getOwnPropertyDescriptor(card, 'expandedLines')?.get)
      assert.ok(read >= 0 && bash >= 0, 'tool bodies should still be deferred')
      const unregister = registerTuiToolFormatter(['Read', 'Bash'], { expanded: () => [{ text: 'override', tone: 'tool' }] })
      try {
        assert.deepEqual(cards[read]!.codeBlocks, expected[read]!.codeBlocks)
        assert.equal(cards[bash]!.searchText, expected[bash]!.searchText)
        assert.equal(Object.getOwnPropertyDescriptor(cards[read]!, 'expandedLines')?.get, undefined)
        const custom = formatTranscriptCards([threaded[bash]!], density)
        assert.ok(custom[0]!.expandedLines.some((line) => line.text === 'override'))
      } finally {
        unregister()
      }
    }
    assert.equal(JSON.stringify(cards) === JSON.stringify(expected), true, 'full card serialization differs')
    assert.deepEqual(cards, expected)
  }
}
// A tool replacement inside a nonzero-offset patch must use its absolute
// transcript index, even when both adjacent cards are unchanged.
const index = threaded.findIndex(
  (message, i) =>
    i > 100 &&
    message.blocks.some(
      (block) =>
        block.type === 'tool_thread' && block.toolUse.name === 'Read' && typeof block.result?.content === 'string' && block.result.content.length > 1024,
    ),
)
assert.ok(index > 100)
const edited = structuredClone(threaded)
const tool = edited[index]!.blocks.find((block) => block.type === 'tool_thread')
assert.ok(tool?.result)
tool.result.content = 'edited file content\n'.repeat(100)
const patched = await formatTranscriptCardsAsync(session, edited, 'comfortable', true)
assert.ok(Object.getOwnPropertyDescriptor(patched[index]!, 'expandedLines')?.get)
assert.deepEqual(patched, formatTranscriptCards(edited, 'comfortable'))
// Native provider aliases and a single text result block follow the same
// lazy path. MCP outputs may contain fenced code and must remain eager.
const aliases: ThreadedMessage[] = ['powershell', 'read_file', 'rg', 'find_files', 'Bash'].map((name, index) => {
  const id = 'alias-' + index
  const mcp = name === 'Bash'
  const text = 'fixture output\r\n  \n'.repeat(42) + 'exit_code: 1\nduration_ms: 16'
  return {
    role: 'assistant',
    uuid: id,
    blocks: [
      {
        type: 'tool_thread',
        toolUse: { type: 'tool_use', id, name, input: mcp ? { server: 'fixture' } : { path: 'sample.ts', command: 'build' } },
        result: { type: 'tool_result', tool_use_id: id, content: mcp ? text : [{ type: 'text', text }] },
      },
    ],
  }
})
const eager = aliases.map((message) => formatTranscriptCard(message, 'balanced'))
for (const cards of [formatTranscriptCards(aliases), await formatTranscriptCardsAsync(session, aliases, 'balanced', true)]) {
  assert.deepEqual(
    cards.map((card) => Boolean(Object.getOwnPropertyDescriptor(card, 'expandedLines')?.get)),
    [true, true, true, true, false],
  )
  assert.ok(Object.getOwnPropertyDescriptor(cards[1]!, 'codeBlocks')?.get)
  assert.deepEqual(cards[1]!.codeBlocks, eager[1]!.codeBlocks)
  assert.match(cards[0]!.compactSummary, /exit 1.*42 lines/)
  assert.match(cards[2]!.compactSummary, /44 lines/)
  assert.deepEqual(cards, eager)
}
release()
console.log('Worker and local tool output match eager cards across all densities')
process.exit(0)
