import assert from 'node:assert/strict'
import { buildThreadedMessages, computeTurnDurationsMs } from '../../lib/threading'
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
  const expected = threaded.map(message => formatTranscriptCard(message, density, activeForms, taskRegistry, durations.get(message.uuid)))
  const delivered = await formatTranscriptCardsAsync(session, threaded, density, true)
  const local = formatTranscriptCards(threaded, density)
  for (const cards of [local, delivered]) {
    if (density === 'balanced') {
      const read = cards.findIndex(card => Object.getOwnPropertyDescriptor(card, 'codeBlocks')?.get)
      const bash = cards.findIndex(card => card.toolNames?.includes('Bash') && Object.getOwnPropertyDescriptor(card, 'expandedLines')?.get)
      assert.ok(read >= 0 && bash >= 0, 'tool bodies should still be deferred')
      const unregister = registerTuiToolFormatter(['Read', 'Bash'], { expanded: () => [{ text: 'override', tone: 'tool' }] })
      try {
        assert.deepEqual(cards[read]!.codeBlocks, expected[read]!.codeBlocks)
        assert.equal(cards[bash]!.searchText, expected[bash]!.searchText)
        assert.equal(Object.getOwnPropertyDescriptor(cards[read]!, 'expandedLines')?.get, undefined)
        const custom = formatTranscriptCards([threaded[bash]!], density)
        assert.ok(custom[0]!.expandedLines.some(line => line.text === 'override'))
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
const index = threaded.findIndex((message, i) => i > 100 && message.blocks.some(block =>
  block.type === 'tool_thread' && block.toolUse.name === 'Read' && typeof block.result?.content === 'string' && block.result.content.length > 1024))
assert.ok(index > 100)
const edited = structuredClone(threaded)
const tool = edited[index]!.blocks.find(block => block.type === 'tool_thread')
assert.ok(tool?.result)
tool.result.content = 'edited file content\n'.repeat(100)
const patched = await formatTranscriptCardsAsync(session, edited, 'comfortable', true)
assert.ok(Object.getOwnPropertyDescriptor(patched[index]!, 'expandedLines')?.get)
assert.deepEqual(patched, formatTranscriptCards(edited, 'comfortable'))
release()
console.log('Worker and local tool output match eager cards across all densities')
process.exit(0)
