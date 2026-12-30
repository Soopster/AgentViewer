// Synthetic provider for pinnedTranscriptPerf. Keep the actual worker VM,
// threading, formatting and message cloning in the measurement.
// @ts-ignore Bun-only standalone fixture
import { mock } from 'bun:test'
import { buildInputPerfMessages } from './inputPerfFixture'

// Never forward synthetic reads to an inherited daemon through a subprocess.
delete process.env.BRUMBY_ATTACH
const editLines = Number(process.env.TUI_MEMORY_EDIT_LINES ?? 14)
if (!Number.isSafeInteger(editLines) || editLines < 2) throw new Error('TUI_MEMORY_EDIT_LINES must be an integer of at least 2')
const scope = globalThis as unknown as { onmessage: (event: MessageEvent) => void }
const waiting: MessageEvent[] = []
scope.onmessage = event => { waiting.push(event) }
mock.module('../../lib/tui/reads', () => ({
  readTuiSessionDetailSource: async ({ sessionId }: { sessionId: string }) => ({
    info: process.env.TUI_PARITY_WORKER === '1'
      ? { sessionId, provider: 'claude', currentModel: 'fixture', summary: sessionId }
      : null,
    rawMessages: buildInputPerfMessages('realistic', Number(process.env.TUI_MEMORY_MESSAGES ?? 6000), sessionId, editLines),
  }),
  readTuiTranscriptRevision: async () => null,
  readTuiSessionInfo: async () => null,
  readTuiSessionMetadata: async () => ({}),
  readTuiSessions: async () => [],
  readTuiSlashCommands: async () => [],
  readTuiComposerOptions: async () => ({}),
  readTuiSubagentSummaries: async () => [],
  readTuiSubagentMessages: async () => [],
  wantTuiEarlierHistory: () => {},
  wantedTuiEarlierHistory: () => undefined,
  hasUnloadedEarlierHistory: () => false,
}))
await import('./threadingWorker')
for (const event of waiting.splice(0)) scope.onmessage(event)
