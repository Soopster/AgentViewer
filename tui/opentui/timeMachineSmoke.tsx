/** @jsxImportSource @opentui/react */
import { useState } from 'react'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testRender, act } from './testRender'
import { DARK_THEME, LIGHT_THEME } from '../theme'
import { module } from '../../plugins/time-machine/tui'
import { tuiTimeMachine } from './shell/timeMachineService'
import type { TuiPluginKeyHandler, TuiPluginViewProps } from './shell/pluginTypes'
import { createTurnCheckpoint } from '../../lib/checkpoints'
const cwd = mkdtempSync(join(tmpdir(), 'machine-tui-'))
try {
  execFileSync('git', ['init', '-q'], { cwd })
  execFileSync('git', ['-c', 'user.email=a@a.com', '-c', 'user.name=Test', 'commit', '--allow-empty', '-qm', 'base'], {
    cwd,
  })
  for (const label of ['First grouped commit', 'Second grouped commit']) {
    execFileSync('git', ['-c', 'user.email=a@a.com', '-c', 'user.name=Test', 'commit', '--allow-empty', '-qm', label], {
      cwd,
      env: { ...process.env, GIT_COMMITTER_DATE: '2026-01-01T01:00:00Z' },
    })
  }
  await createTurnCheckpoint(cwd, { message: 'Implement playback', provider: 'codex' })
  writeFileSync(join(cwd, 'example.txt'), 'test content')
  for (const width of [286, 110, 48]) {
    const height = width === 286 ? 96 : 30
    const View = module.views['time-machine']!
    let key: TuiPluginKeyHandler | null = null
    const props: TuiPluginViewProps = {
      pluginId: 'time-machine',
      surfaceId: 'time-machine',
      instanceId: 'test',
      target: { cwd, sessionKey: null },
      syntaxStyle: null,
      onDispose: () => () => {},
      runCommand: () => false,
      useState: (_, initial) => useState(initial),
      placement: width >= 110 ? 'overlay' : 'panel',
      services: { repository: { cwd, sessionId: null }, 'time-machine': tuiTimeMachine },
      width,
      height,
      zIndex: 50,
      theme: width >= 110 ? DARK_THEME : LIGHT_THEME,
      accent: DARK_THEME.cyan,
      registerKeys: (fn: TuiPluginKeyHandler | null) => {
        key = fn
      },
      setCapture: () => {},
      close: () => {},
      focused: true,
    }
    const setup = await testRender(<View {...props} />, { width, height })
    async function expect(text: string) {
      for (let i = 0; i < 70; i++) {
        await act(async () => {
          await new Promise((r) => setTimeout(r, 25))
          await setup.flush()
        })
        if (setup.captureCharFrame().includes(text)) return
      }
      throw new Error(text + ' missing\n' + setup.captureCharFrame())
    }
    async function press(name: string) {
      await act(async () => {
        key?.({ name, ctrl: false, shift: false, sequence: name })
      })
    }
    try {
      await expect('Implement playback')
      if (width === 286) {
        await expect('test content')
        if (process.env.TIME_MACHINE_FRAME) console.log(setup.captureCharFrame())
        const mouse = setup.mockMouse
        const row = (label: string) =>
          setup
            .captureCharFrame()
            .split('\n')
            .findIndex((line) => line.includes(label))
        const moments = row('Moments'),
          start = row('A start'),
          end = row('B end'),
          scrub = row('Scrub')
        const lane = row(' codex ')
        assert(lane > moments && lane < end, 'missing provider track')
        await act(async () => {
          await mouse.click(283, lane)
        })
        await expect('History 2/5')
        await act(async () => {
          await mouse.click(11, moments)
        })
        await expect('moments in this interval')
        await press('return')
        await expect('History 4/5')
        await act(async () => {
          await mouse.click(282, scrub)
        })
        await expect('History 1/5')
        await act(async () => {
          await mouse.scroll(45, moments, 'up')
        })
        await expect('Moments')
        assert(!setup.captureCharFrame().split('\n')[moments].includes('◆────'), 'wheel zoom should remove older clusters')
        await act(async () => {
          await mouse.click(11, start)
        })
        await expect('A pinned')
        await act(async () => {
          await mouse.drag(11, end, 283, end)
        })
        await expect('B pinned')
        await press('c')
        await expect('test content')
        await press('d')
        await expect('D Unified')
        await press('c')
        await press('end')
      }
      await press('left')
      await press('a')
      await press('right')
      await press('b')
      await press('c')
      await expect('test content')
      await press('v')
      await expect('File absent')
      await press('left')
      await press('w')
      await expect('Create')
      await press('n')
      await press('f')
      await expect('Failed checks')
      await press('escape')
      await press('?')
      await expect('Zoom')
      assert(key)
    } finally {
      act(() => setup.renderer.destroy())
    }
  }
  console.log('Time Machine OpenTUI passed')
} finally {
  rmSync(cwd, { recursive: true, force: true })
}
