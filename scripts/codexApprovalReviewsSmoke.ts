import assert from 'node:assert/strict'
import { codexReviewNotice, reportCodexDecision } from '../lib/codexApprovalReviews'
import { dismissBrumbyAttention, listBrumbyAttention } from '../lib/brumbyAttention'
import type { CodexNotification } from '../lib/codexProtocol'
import type { ItemGuardianApprovalReviewCompletedNotification } from '../lib/codex-schema/v2'

const sessionId = `codex-review-smoke-${Date.now()}`
const review = (
  status: 'approved' | 'denied' | 'timedOut' | 'aborted',
  action: ItemGuardianApprovalReviewCompletedNotification['action'],
): ItemGuardianApprovalReviewCompletedNotification => ({
  threadId: sessionId,
  turnId: 'turn',
  startedAtMs: 1,
  completedAtMs: 2,
  reviewId: 'r',
  targetItemId: null,
  decisionSource: 'agent',
  review: { status, riskLevel: 'high', userAuthorization: null, rationale: 'It deletes files outside the project.' },
  action,
})
const command = {
  type: 'command',
  source: 'shell',
  command: 'rm -rf ../other\u202e',
  cwd: '/repo',
} as ItemGuardianApprovalReviewCompletedNotification['action']

assert.equal(codexReviewNotice(review('approved', command)), null, 'an approval stops nothing')
assert.equal(codexReviewNotice(review('aborted', command)), null, 'the person interrupted it')
const denied = codexReviewNotice(review('denied', command))!
assert.match(denied.title, /refused/)
assert.match(denied.detail, /rm -rf \.\.\/other\\u202e\nRisk: high\nIt deletes files/, 'a direction override is shown as text')
assert.match(codexReviewNotice(review('timedOut', { type: 'applyPatch', cwd: '/repo', files: ['a.ts', 'b.ts'] } as never))!.detail, /^edit a\.ts, b\.ts/)
assert.match(codexReviewNotice(review('denied', { type: 'somethingNew' } as never))!.detail, /^an action/)

const send = (method: string, params: unknown) => reportCodexDecision(sessionId, { method, params } as CodexNotification)
assert.equal(send('item/autoApprovalReview/completed', review('approved', command)), false)
assert.equal(send('item/completed', {}), false)
assert.equal(send('item/autoApprovalReview/completed', review('denied', command)), true)
assert.equal(send('model/rerouted', { threadId: sessionId, turnId: 'turn', fromModel: 'big', toModel: 'small', reason: 'x' }), true)
const notes = listBrumbyAttention().filter((note) => note.sessionId === sessionId)
assert.deepEqual(notes.map((note) => note.title).sort(), ['Codex answered with small', 'Codex’s reviewer refused an action'])
assert.ok(notes.every((note) => note.provider === 'codex'))
for (const note of notes) dismissBrumbyAttention(note.id)
console.log('Codex approval reviews passed: refusals and reroutes noted, approvals quiet')
