import assert from 'node:assert/strict'
import { reportCopilotWarning } from '../lib/copilotWarnings'
import { dismissBrumbyAttention, listBrumbyAttention } from '../lib/brumbyAttention'

const sessionId = `copilot-warning-smoke-${Date.now()}`
const warn = (data: unknown, type = 'session.warning') => reportCopilotWarning(sessionId, { type, data })
assert.equal(warn({ message: 'x' }, 'session.info'), false)
assert.equal(warn({}), false)
assert.equal(warn({ message: 'Plan limit is close', warningType: 'subscription', url: 'https://example.com/plan' }), true)
assert.equal(warn({ message: 'Plan limit is close', warningType: 'subscription' }), false, 'repeated every turn')
assert.equal(warn({ message: 'Blocked by policy', warningType: 'policy', originatingMessageId: 'a' }), true)
assert.equal(warn({ message: 'Blocked by policy', warningType: 'policy', originatingMessageId: 'b' }), true, 'another prompt was blocked')
const notes = listBrumbyAttention().filter((note) => note.sessionId === sessionId)
assert.equal(notes.length, 3)
assert.ok(notes.some((note) => note.detail === 'Plan limit is close\nhttps://example.com/plan' && note.provider === 'copilot'))
for (const note of notes) dismissBrumbyAttention(note.id)
console.log('Copilot warnings passed: said once, every blocked prompt said')
