import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { buildThreadedMessages } from '../../lib/threading'
import type { SessionMessage } from '../../lib/types'
import { formatTranscriptCards } from '../format'

// Full serialized-card oracle from 20b43de2 before the formatter allocation pass, recorded again
// at 0ab454c3, whose only change to it was to stop cutting tool rows at 120 characters.
// Includes hidden-line counts, whitespace/ANSI normalization, code extraction,
// tool previews and expanded output for every density.
const texts = [
  '',
  '   ',
  '\u001b[31m\u001b[0m',
  '\t\r\n',
  'one',
  '  first  \n\n second\t\n\u001b[31mred\u001b[0m\n\u0000\nlast ',
  Array.from({ length: 300 }, (_, i) => `${i}: ${'long text '.repeat(40)}`).join('\n'),
  Array.from({ length: 30 }, (_, i) => `${i}\n\t\n\u001b[0m`).join('\n'),
  'intro\n```typescript\nconst a = 1\n```\nend',
]
const raw: SessionMessage[] = texts.flatMap((text, i): SessionMessage[] => [
  { uuid: `u${i}`, session_id: 'compaction', type: 'user', parent_tool_use_id: null, message: { role: 'user', content: text } },
  {
    uuid: `a${i}`,
    session_id: 'compaction',
    type: 'assistant',
    parent_tool_use_id: null,
    message: {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: text },
        { type: 'text', text },
        { type: 'tool_use', id: `tool${i}`, name: 'Bash', input: { command: text } },
      ],
    },
  },
  {
    uuid: `r${i}`,
    session_id: 'compaction',
    type: 'user',
    parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `tool${i}`, content: text }] },
  },
])
const threaded = buildThreadedMessages(raw)
const result = ['dense', 'balanced', 'comfortable'].map((density) => formatTranscriptCards(threaded, density as 'dense' | 'balanced' | 'comfortable'))
const digest = createHash('sha256').update(JSON.stringify(result)).digest('hex')
assert.equal(digest, '021bbd7997bbf3c4f31f6cd234a4f7b27dfbbbe602509def620fc4eb262e6009')
console.log('Transcript preview compaction: full card parity passed across all densities')
