/** @jsxImportSource @opentui/react */
import React from 'react'
import assert from 'node:assert/strict'
import { act, testRender } from './testRender'
import { applyPluginSettings, DEFAULT_PLUGIN_SETTINGS, withPluginEnabled } from '../../lib/plugins/enablement'
import type { HerdrService } from '../../lib/herdr/types'
import { DARK_THEME } from '../theme'
import { PluginSurfaceHost } from './shell/PluginSurfaceHost'

const { mock } = await (0, eval)('import("bun:test")')
const endpoint = '000000000000000000000001'
const second = '000000000000000000000002'
const worktree = '/fixture/worktree'
const focused: string[] = []
const opened: string[] = []
let offline = false
const service: HerdrService = {
  sessions: async () => [
    { endpoint, name: 'default', running: true },
    { endpoint: second, name: 'alternate', running: !offline },
  ],
  agents: async (id) => {
    if (id === second && offline) throw new Error('Session offline')
    return [
      {
        endpoint: id,
        pane: 'w1:p1',
        terminal: id,
        title: id === endpoint ? 'Blocked agent' : 'Other agent',
        state: 'blocked',
        workspace: 'Workspace A',
        cwd: worktree,
      },
    ]
  },
  repository: async () => worktree,
  preview: async (target) => `Preview for ${target.terminal}`,
  detail: async () => ({
    cwd: worktree,
    conversations: [{ provider: 'codex', providerInstanceId: 'work', sessionId: 'thread', instanceLabel: 'Work', runId: 'run-1' }],
  }),
  focus: async (target) => {
    focused.push(target.endpoint)
  },
  launch: async () => {
    throw new Error('A read-only smoke must never launch')
  },
}
mock.module('../../lib/herdr/server', () => ({ createHerdrService: () => service }))

for (const [width, height] of [
  [110, 34],
  [44, 24],
] as const) {
  applyPluginSettings(withPluginEnabled(DEFAULT_PLUGIN_SETTINGS, 'herdr', true))
  let handleKey: ((key: { name: string; sequence: string; ctrl: boolean; shift: boolean }) => void) | null = null
  const result = await testRender(
    <PluginSurfaceHost
      surfaceId="herdr"
      placement="overlay"
      theme={DARK_THEME}
      width={width}
      height={height}
      focused
      onClose={() => {}}
      onKeyHandlerReady={(handler) => {
        handleKey = handler
      }}
      provided={{
        'session-navigation': {
          open: (session) => {
            opened.push(`transcript ${session.providerInstanceId}/${session.sessionId}`)
          },
        },
        'workspace-navigation': {
          openGit: (cwd) => {
            opened.push(`git ${cwd}`)
          },
          openRun: (id) => {
            opened.push(`team ${id}`)
          },
          openWorkflow: () => assert.fail('unexpected team creation'),
        },
      }}
    />,
    { width, height },
  )
  const waitFor = async (value: string) => {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (result.captureCharFrame().includes(value)) return
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20))
      })
    }
    assert.fail(`Missing "${value}" at ${width}×${height}\n${result.captureCharFrame()}`)
  }
  const key = async (name: string) => {
    assert.ok(handleKey)
    await act(async () => {
      handleKey?.({ name, sequence: name, ctrl: false, shift: false })
      await new Promise((resolve) => setTimeout(resolve, 25))
    })
  }
  try {
    await waitFor('Blocked agent')
    await key('g')
    assert.equal(opened.at(-1), `git ${worktree}`)
    await key('right')
    await waitFor('Open transcript')
    await key('return')
    assert.equal(opened.at(-1), 'transcript work/thread')
    await key('right')
    await waitFor('Open team')
    await key('return')
    assert.equal(opened.at(-1), 'team run-1')
    await key('f')
    assert.equal(focused.at(-1), endpoint)
    if (width < 78) await key('escape')
    await key('s')
    await waitFor('Other agent')
    offline = true
    await key('r')
    await waitFor('Session offline')
    const focusCount = focused.length
    await key('f')
    assert.equal(focused.length, focusCount)
    await act(async () => applyPluginSettings(DEFAULT_PLUGIN_SETTINGS))
    await waitFor('turned off')
  } finally {
    await act(async () => result.renderer.destroy())
    offline = false
  }
}
console.log('Herdr OpenTUI smoke passed (wide and narrow layouts, transcript, Git, team, focus, stale and disabled states)')
process.exit(0)
