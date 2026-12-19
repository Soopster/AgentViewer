// Synthetic provider for pinnedTranscriptPerf. Keep the actual worker VM,
// threading, formatting and message cloning in the measurement.
// @ts-ignore Bun-only standalone fixture
import { mock } from 'bun:test'
import { buildInputPerfMessages } from './inputPerfFixture'

const scope = globalThis as unknown as { onmessage: (event: MessageEvent) => void }
const waiting: MessageEvent[] = []
scope.onmessage = event => { waiting.push(event) }
mock.module('../../lib/tui/reads', () => ({
  readTuiSessionDetailSource: async ({ sessionId }: { sessionId: string }) => ({
    info: process.env.TUI_PARITY_WORKER === '1'
      ? { sessionId, provider: 'claude', currentModel: 'fixture', summary: sessionId }
      : null,
    rawMessages: buildInputPerfMessages('realistic', Number(process.env.TUI_MEMORY_MESSAGES ?? 6000), sessionId),
  }),
  readTuiSessionMetadata: async () => ({}),
  readTuiSessions: async () => [],
  readTuiSlashCommands: async () => [],
  readTuiComposerOptions: async () => ({}),
  readTuiSubagentSummaries: async () => [],
  readTuiSubagentMessages: async () => [],
  wantTuiEarlierHistory: () => {},
}))
await import('./threadingWorker')
for (const event of waiting.splice(0)) scope.onmessage(event)
