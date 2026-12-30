import assert from 'node:assert/strict'
import { onPluginRuntimeEvent, type PluginRuntimeEvent } from '../lib/plugins/runtimeEvents'
import { observePluginRuntimeResponse } from '../lib/plugins/runtimeEventStream'
import type { AgentProvider } from '../lib/types'

// Synthetic native payloads. Never load a real account, transcript or provider SDK.
const fixtures = {
  claude: (done: boolean, failed: boolean) => ({
    type: done ? 'user' : 'assistant',
    message: { content: [done ? { type: 'tool_result', tool_use_id: 'tool', is_error: failed } : { type: 'tool_use', id: 'tool', name: 'Bash' }] },
  }),
  codex: (done: boolean, failed: boolean) => ({
    type: done ? 'codex_item_completed' : 'codex_item_started',
    item: { id: 'tool', type: 'commandExecution', status: done ? (failed ? 'failed' : 'completed') : 'inProgress' },
  }),
  copilot: (done: boolean, failed: boolean) => ({
    type: 'copilot_event',
    event: {
      type: done ? 'tool.execution_complete' : 'tool.execution_start',
      data: { toolCallId: 'tool', toolName: 'shell', success: !failed },
    },
  }),
  pi: (done: boolean, failed: boolean) => ({
    type: 'pi_event',
    event: {
      type: done ? 'tool_execution_end' : 'tool_execution_start',
      toolCallId: 'tool',
      toolName: 'bash',
      isError: failed,
    },
  }),
  opencode: (done: boolean, failed: boolean) => ({
    type: 'opencode_event',
    event: {
      type: 'message.part.updated',
      properties: { part: { type: 'tool', callID: 'tool', tool: 'bash', state: { status: done ? (failed ? 'error' : 'completed') : 'running' } } },
    },
  }),
}

export async function replay(provider: AgentProvider, wire: string, stride: number) {
  const target = { provider, providerInstanceId: 'fixture-2', sessionId: 'replay' }
  const events: PluginRuntimeEvent[] = []
  const unsubscribe = onPluginRuntimeEvent((event) => events.push(event))
  const bytes = new TextEncoder().encode(wire)
  try {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += stride) controller.enqueue(bytes.slice(i, i + stride))
        controller.close()
      },
    })
    const output = observePluginRuntimeResponse(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }), target)
    assert.equal(await output.text(), wire, provider + ': observer changed response')
    for (const event of events) assert.deepEqual(event.target, target)
    return events
  } finally {
    unsubscribe()
  }
}

for (const provider of Object.keys(fixtures) as (keyof typeof fixtures)[]) {
  for (const failed of [false, true]) {
    const frame = (done: boolean) => 'data: ' + JSON.stringify(fixtures[provider](done, failed)) + '\r\n\r\n'
    const wire = frame(false).repeat(2) + 'data: {malformed}\n\n: heartbeat ✓\n\n' + 'event: turn-usage\ndata: {"totalTokens":42}\n\n' + frame(true).repeat(2)
    for (const stride of [1, 17, wire.length + 4]) {
      const events = await replay(provider, wire, stride)
      assert.deepEqual(
        events.map((e) => e.type),
        ['tool.started', 'usage.updated', 'tool.completed'],
        provider,
      )
      assert.equal(events[0].tool?.id, 'tool')
      assert.equal(events[1].usage?.totalTokens, 42)
      assert.equal(events[2].tool?.id, 'tool')
      assert.equal(events[2].tool?.failed, failed)
    }
  }
  console.log(provider, 'replay passed: success, error, duplicates, malformed input, byte splits')
}
