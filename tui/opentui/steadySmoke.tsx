/** @jsxImportSource @opentui/react */
// Plugin code renders only when what it is given changes (lib/plugins/steady.ts). A re-render of the host with new
// callbacks and rebuilt, equal services must not reach the view, its callbacks must still be the host's latest, and a
// real change must come through. The real hosts are mounted, because a host that skips the wrapper looks the same.
import assert from 'node:assert/strict'
import { useEffect, useState, type ComponentType } from 'react'
import { act, testRender } from './testRender'
import { DARK_THEME } from '../theme'
import { ComposerAccessoryBoundary } from '../../lib/plugins/ComposerAccessoryBoundary'
import { createComposerAccessoryController } from '../../lib/plugins/composerHost'
import { createPluginStateStore } from '../../lib/plugins/scopedState'
import { modAppStore } from '../../lib/plugins/modApp'
import { sameData, steady, usePolledRead, useSteadyState } from '../../lib/plugins/steady'
import { useAppValue } from '../../lib/plugins/useAppValue'
import { PluginSurfaceHost } from './shell/PluginSurfaceHost'
import type { TuiPluginViewProps } from './shell/pluginTypes'

const wait = async (ms = 30) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}
const show = async (node: React.ReactNode) => {
  let set: (next: React.ReactNode) => void = () => {}
  const Root = () => {
    const [current, setCurrent] = useState(node)
    set = setCurrent
    return <>{current}</>
  }
  const setup = await testRender(<Root />, { width: 60, height: 12 })
  await wait()
  return {
    setup,
    update: async (next: React.ReactNode) => {
      await act(async () => {
        set(next)
      })
      await wait()
    },
    done: async () => {
      await act(async () => {
        setup.renderer.destroy()
      })
    },
  }
}

// Equal data, and what must never count as equal.
assert(sameData({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }))
assert(!sameData({ a: 1 }, { a: 1, b: undefined }) && !sameData([1], [1, 2]) && !sameData({ a: undefined }, { b: undefined }))
assert(!sameData(new Date(1), new Date(2)) && !sameData(new Map(), new Map()) && !sameData({ run() {} }, { run() {} }))
assert(!sameData({ current: 1 }, { current: 1 }), 'two refs are two things, whatever they hold')

{
  // The wrapper itself.
  let renders = 0
  let press = () => {}
  const View = (props: { onPress: () => void; data: { cwd: string }; label: string; draw?: () => string }) => {
    renders++
    press = props.onPress
    return (
      <text>
        {props.label}
        {props.draw?.()}
      </text>
    )
  }
  const Steady = steady(View, ['onPress'])
  assert.equal(steady(View, ['onPress']), Steady, 'a host may call steady() while rendering')
  const calls: string[] = []
  const ui = await show(<Steady onPress={() => calls.push('first')} data={{ cwd: '/a' }} label="one" />)
  const kept = press
  await ui.update(<Steady onPress={() => calls.push('second')} data={{ cwd: '/a' }} label="one" />)
  assert.equal(renders, 1, 'a new callback and an equal record rendered the view')
  kept()
  assert.deepEqual(calls, ['second'], 'the view called a callback the host has replaced')
  await ui.update(<Steady onPress={() => {}} data={{ cwd: '/b' }} label="one" />)
  assert.equal(renders, 2, 'changed data did not reach the view')
  await ui.update(<Steady onPress={() => {}} data={{ cwd: '/b' }} label="one" draw={() => '!'} />)
  await ui.update(<Steady onPress={() => {}} data={{ cwd: '/b' }} label="one" draw={() => '?'} />)
  assert.equal(renders, 4, 'a callback that was not named as an event was hidden from the view')
  await ui.done()
}

{
  // The surface host: every plugin view.
  let renders = 0
  let props!: TuiPluginViewProps
  const View = (next: TuiPluginViewProps) => {
    renders++
    props = next
    return (
      <text>
        {next.target.cwd} {next.width}
      </text>
    )
  }
  const loaded = { views: { terminal: View } }
  const registry = { peek: () => loaded, load: async () => loaded } as never
  const store = createPluginStateStore()
  const log: string[] = []
  let registrations = 0
  const host = (name: string, width = 40, cwd = '/repo') => (
    <PluginSurfaceHost
      surfaceId="terminal"
      placement="window"
      cwd={cwd}
      theme={DARK_THEME}
      width={width}
      height={8}
      focused
      registry={registry}
      store={store}
      onClose={() => log.push(`close ${name}`)}
      onKeyHandlerReady={() => {
        registrations++
      }}
      onCaptureChange={(capture) => log.push(`${capture} ${name}`)}
      runCommand={(id) => {
        log.push(`${id} ${name}`)
        return true
      }}
    />
  )
  const ui = await show(host('a'))
  assert(props, ui.setup.captureCharFrame())
  const first = renders,
    registered = registrations
  await ui.update(host('b'))
  await ui.update(host('c'))
  assert.equal(renders, first, `an open view rendered ${renders - first} times for renders that changed nothing`)
  assert.equal(registrations, registered, 'the key handler was registered again for nothing')
  assert.deepEqual(log, [], 'the view lost its hold on the keyboard to a render that changed nothing')
  props.close()
  props.setCapture('input')
  props.runCommand('x')
  assert.deepEqual(log, ['close c', 'input c', 'x c'], 'the view reached a callback its host has replaced')
  await ui.update(host('c', 50))
  assert.equal(props.width, 50)
  await ui.update(host('c', 50, '/other'))
  assert.equal(props.target.cwd, '/other', 'a new folder did not reach the view')
  await ui.done()
}

{
  // Composer accessories.
  let renders = 0
  const View = (() => {
    renders++
    return <text>accessory</text>
  }) as ComponentType<never>
  const spec = { pluginId: 'goals', id: 'goal', services: [] } as never
  const module = { accessories: { goal: View } }
  const controller = createComposerAccessoryController([spec])
  const isCurrent = () => true
  const element = (draft: string) => (
    <ComposerAccessoryBoundary
      spec={spec}
      controller={controller}
      isCurrent={isCurrent}
      Failure={() => null}
      registry={{ peek: () => module, load: async () => module } as never}
      props={{ draft, visible: true, disabled: false, services: {}, session: { sessionId: 's', provider: 'claude' } } as never}
    />
  )
  const ui = await show(element('a'))
  const first = renders
  assert(first > 0, 'the accessory was not mounted')
  await ui.update(element('a'))
  assert.equal(renders, first, 'an accessory rendered with nothing changed')
  await ui.update(element('b'))
  assert.equal(renders, first + 1, 'the draft did not reach the accessory')
  await ui.done()
}

{
  // Data read again and again.
  let renders = 0,
    reads = 0,
    answer = { rows: [1] },
    slow = 0,
    active = 0,
    overlapped = false,
    fail = false
  let poll!: ReturnType<typeof usePolledRead<{ rows: number[] }>>
  const signals: AbortSignal[] = []
  const Poller = ({ enabled = true, id = 'a' }) => {
    poll = usePolledRead(
      async (signal) => {
        reads++
        signals.push(signal)
        overlapped ||= active > 0
        active++
        await new Promise((resolve) => setTimeout(resolve, slow))
        active--
        if (fail) throw new Error('down')
        return { rows: [...answer.rows] }
      },
      { every: 10, enabled, key: id },
    )
    renders++
    return (
      <text>
        {poll.value?.rows.join()}
        {poll.error}
      </text>
    )
  }
  const ui = await show(<Poller />)
  await wait(120)
  const settled = renders
  await wait(120)
  assert(reads > 5, `polled only ${reads} times`)
  assert.equal(renders, settled, 'equal answers rendered the view')
  answer = { rows: [1, 2] }
  await wait(40)
  assert.equal(renders, settled + 1)
  assert.deepEqual(poll.value, { rows: [1, 2] })
  slow = 40
  await wait(150)
  await act(async () => {
    await poll.refresh()
  })
  assert(!overlapped, 'a slow read was overlapped')
  slow = 0
  fail = true
  await wait(80)
  assert.equal(poll.error, 'down')
  assert.deepEqual(poll.value, { rows: [1, 2] }, 'a failed read dropped the last answer')
  fail = false
  await wait(40)
  assert.equal(poll.error, null)
  await ui.update(<Poller enabled={false} />)
  assert(signals.at(-1)!.aborted, 'hiding the view left its read running')
  const hidden = reads
  await wait(80)
  assert.equal(reads, hidden, 'a hidden view kept polling')
  slow = 60
  await act(async () => {
    poll.refresh()
  })
  await ui.update(<Poller id="b" />)
  assert.equal(poll.value, null, "one key was shown another key's answer")
  await ui.done()
}

{
  // State that holds data, and one part of the app snapshot.
  let renders = 0
  let set!: (value: { a: number } | ((previous: { a: number }) => { a: number })) => void
  const Holder = () => {
    const [value, setValue] = useSteadyState({ a: 1 })
    set = setValue
    renders++
    return <text>{value.a}</text>
  }
  let folder: string | null = null,
    folderRenders = 0
  const Folder = () => {
    folder = useAppValue((app) => app.cwd)
    folderRenders++
    useEffect(() => {}, [])
    return <text>{folder}</text>
  }
  const ui = await show(
    <>
      <Holder />
      <Folder />
    </>,
  )
  const first = renders
  await act(async () => {
    set({ a: 1 })
    set((previous) => ({ ...previous }))
  })
  assert.equal(renders, first, 'equal state rendered')
  await act(async () => {
    set((previous) => ({ a: previous.a + 1 }))
    set((previous) => ({ a: previous.a + 1 }))
  })
  assert(ui.setup.captureCharFrame().includes('3'), 'two updates in a row lost one')
  const snapshot = modAppStore.getSnapshot(),
    before = folderRenders
  await act(async () => {
    modAppStore.publish({ ...snapshot, selectedKey: 'other' })
  })
  assert.equal(folderRenders, before, 'a selection rendered a widget that shows only the folder')
  await act(async () => {
    modAppStore.publish({ ...snapshot, cwd: '/elsewhere' })
  })
  assert.equal(folder, '/elsewhere')
  await ui.done()
}
console.log("Steady plugins: views, accessories and polled data render only for a change, with the host's latest callbacks.")
process.exit(0)
