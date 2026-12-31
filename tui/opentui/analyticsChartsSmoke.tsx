/** @jsxImportSource @opentui/react */
import assert from 'node:assert/strict'
import { AnalyticsPopover } from '../../plugins/analytics/tui/AnalyticsView'
import { disposeAnalyticsWorker } from '../../plugins/analytics/tui/analyticsWorkerClient'
import { DARK_THEME, LIGHT_THEME } from '../theme'
import { act, testRender } from './testRender'

const detail = {
  info: null,
  rawMessages: [],
  contextUsage: null,
  threadedMessages: [0, 60].map((seconds, index) => ({
    uuid: String(index),
    role: 'assistant' as const,
    blocks: [],
    timestamp: new Date(1700000000000 + seconds * 1000).toISOString(),
    usage: { input_tokens: 0, output_tokens: index ? 80 : 10 },
  })),
}
for (const width of [86, 42, 110]) {
  let press: (key: { name: string; sequence: string; ctrl: boolean; shift: boolean }) => void = () => {}
  const t = await testRender(
    <AnalyticsPopover
      detail={detail}
      width={width}
      height={32}
      docked={width !== 110}
      theme={width === 110 ? LIGHT_THEME : DARK_THEME}
      onClose={() => {}}
      onKeyHandlerReady={(handler) => {
        press = handler
      }}
    />,
    { width, height: 32 },
  )
  const key = async (name: string) => {
    await act(async () => {
      press({ name, sequence: name, ctrl: false, shift: false })
    })
    await t.renderOnce()
  }
  try {
    await key('4')
    for (let i = 0; i < 50 && !t.captureCharFrame().includes('Messages per bucket'); i++)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 15))
      })
    const frame = t.captureCharFrame()
    assert.ok(frame.includes('80 out'), frame)
    await key('left')
    assert.ok(t.captureCharFrame().includes('0 msg · 0 out'), t.captureCharFrame())
    await key('right')
    assert.ok(t.captureCharFrame().includes('1 msg · 80 out'), t.captureCharFrame())
    const chart = t.renderer.root.findDescendantById('analytics-messages')!
    await act(async () => {
      await t.mockMouse.click(chart.x + 8, chart.y + 1)
    })
    assert.ok(t.captureCharFrame().includes('10 out'), t.captureCharFrame())
    const output = t.renderer.root.findDescendantById('analytics-output')!
    await act(async () => {
      await t.mockMouse.click(output.x + output.width - 1, output.y + 1)
    })
    assert.ok(t.captureCharFrame().includes('1 msg · 80 out'), t.captureCharFrame())
    await key('1')
    const tokens = t.captureCharFrame()
    assert.ok(tokens.includes('80') && tokens.includes('▆'), tokens)
    const input = tokens.split('Input tokens · peak per column')[1]!.split('Cumulative output tokens')[0]!
    assert.ok(
      !/[▁▂▃▄▅▆▇█]/.test(
        input
          .split('\n')
          .map((line) => line.slice(0, -5))
          .join(''),
      ),
      input,
    )
    await key('0')
    assert.ok(t.captureCharFrame().includes('Output tokens · peak per column'), t.captureCharFrame())
  } finally {
    await act(async () => t.renderer.destroy())
    disposeAnalyticsWorker()
  }
}
