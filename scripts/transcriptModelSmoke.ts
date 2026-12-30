// A Claude session's model comes from its transcript, so opening one asks for nothing else.
import assert from 'node:assert/strict'
import type { SessionInfo, SessionMessage } from '../lib/types'
import { withTranscriptModel } from '../lib/tui/reads'

const info = (extra: Partial<SessionInfo> = {}) => ({ sessionId: 's', provider: 'claude', ...extra }) as SessionInfo
const row = (type: string, model?: string, parent: string | null = null) =>
  ({
    type,
    uuid: `${type}-${model}`,
    session_id: 's',
    parent_tool_use_id: parent,
    message: { role: type, content: '', model },
  }) as unknown as SessionMessage
const rows = [row('assistant', 'claude-old'), row('user'), row('assistant', 'claude-new'), row('assistant', 'claude-sub', 'tool-1'), row('assistant')]

assert.equal(withTranscriptModel(info(), rows)?.currentModel, 'claude-new', 'the newest reply of the main conversation names it')
assert.equal(withTranscriptModel(info({ currentModel: 'reported' }), rows)?.currentModel, 'reported', 'a reported model wins')
const codex = info({ provider: 'codex' })
assert.equal(withTranscriptModel(codex, rows), codex, "Codex reports its thread's model itself, null until learned")
const plain = info()
assert.equal(withTranscriptModel(plain, [row('user')]), plain, 'no reply yet: unchanged, same identity')
assert.equal(withTranscriptModel(plain, undefined), plain)
assert.equal(withTranscriptModel(null, rows), null)
console.log('transcript model smoke passed')
process.exit(0)
