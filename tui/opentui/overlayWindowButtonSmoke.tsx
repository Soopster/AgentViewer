/** @jsxImportSource @opentui/react */
// Every plugin popover gets the `⧉ window` button: a view that draws its own keeps exactly one, any other has the
// host's put on its top border, and a click offers the window placement.
import assert from 'node:assert/strict'
import { PluginSurfaceHost } from './shell/PluginSurfaceHost'
import { getPluginSurface, type PluginSurfaceId } from '../../lib/plugins/catalog'
import { AUTO_DETACH_BUTTON_ID, DETACH_BUTTON_ID } from './shell/overlayDetach'
import { testRender, act } from './testRender'
import { DARK_THEME } from '../theme'

let detached = 0
const services = (id: string) =>
  (
    ({
      'chief-of-staff': {
        'chief-of-staff': {
          read: async () => ({ repoRoot: '/p', rulesFile: '', session: null, rules: [], ruleList: [], problems: [], board: null, report: null }),
          start: async () => ({ sessionId: 's', provider: 'claude', created: true }),
          saveRules: async () => ({}),
        },
      },
      schedules: { schedules: { list: async () => [] } },
      'workflow-packs': { playbooks: {} },
    }) as Record<string, object>
  )[id] ?? {}

async function checkButton(surfaceId: PluginSurfaceId, buttonId: string, title: string, titleInBorder: boolean) {
  assert(getPluginSurface(surfaceId).placements.includes('window'))
  const setup = await testRender(
    <box position="absolute" top={1} left={2} width={138} height={43} flexDirection="column">
      <box height={1} flexShrink={0}>
        <text>header row above the host</text>
      </box>
      <PluginSurfaceHost
        surfaceId={surfaceId}
        placement="overlay"
        cwd="/p"
        repositorySessionId={null}
        theme={DARK_THEME}
        width={140}
        height={44}
        focused
        provided={services(surfaceId) as never}
        onClose={() => {}}
        onDetach={() => {
          detached++
        }}
        onKeyHandlerReady={() => {}}
      />
    </box>,
    { width: 140, height: 44 },
  )
  const frame = () => setup.captureCharFrame().split('\n')
  try {
    for (let i = 0; i < 40 && !frame().some((line) => line.includes('⧉ window')); i++) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 40))
        await setup.flush()
      })
    }
    const button = setup.renderer.root.findDescendantById(buttonId)
    assert(button, `${surfaceId} window button is mounted\n${frame().join('\n')}`)
    const lines = frame()
    const titleRow = lines.findIndex((line) => line.includes(title))
    assert(titleRow >= 0, `${surfaceId} title is visible`)
    if (titleInBorder) assert.equal(button.y, titleRow, `${surfaceId} button shares the title row`)
    else assert(button.y < titleRow, `${surfaceId} button is above the content title`)
    assert.match(lines[button.y]!, /[┌┏╭].*⧉ window.*[┐┓╮]/, `${surfaceId} window button is painted inside a top border`)
    assert.equal(lines.join('\n').match(/⧉ window/g)?.length, 1)
    const before = detached
    await act(async () => {
      await setup.mockMouse.click(button.x + 1, button.y)
      await setup.mockMouse.moveTo(0, 0)
      await setup.flush()
    })
    assert.equal(detached, before + 1, `${surfaceId} offers window placement on click`)
  } finally {
    await act(async () => {
      setup.renderer.destroy()
    })
  }
}

await checkButton('chief-of-staff', AUTO_DETACH_BUTTON_ID, 'CHIEF OF STAFF', false)
await checkButton('schedules', AUTO_DETACH_BUTTON_ID, 'SCHEDULES', false)
for (const [surface, title] of [
  ['adaptive-ui', 'Adaptive UI'],
  ['corrections', 'Correction Memory'],
  ['plan-review', 'Plan Review'],
  ['project-memory', 'Shared Project Memory'],
  ['skills-manager', 'Skills Manager'],
  ['workflow-packs', 'Workflow Packs'],
] as const) {
  await checkButton(surface, DETACH_BUTTON_ID, title, true)
}

{
  const { readOverlayDetachAnchor } = await import('./shell/overlayDetach')
  const frame = { x: 10, y: 3, width: 80, height: 20, border: true }
  // The button, when a view drew one, is a descendant of its frame (the host reads a bounded depth, not the whole tree).
  const wrapper = (found: unknown, root: Record<string, unknown> = frame) => ({
    x: 0,
    y: 0,
    width: 140,
    height: 44,
    getChildren: () => [{ ...root, getChildren: () => (found ? [{ id: DETACH_BUTTON_ID, getChildren: () => [] }] : []) }],
  })
  assert.deepEqual(readOverlayDetachAnchor(wrapper(null)), { left: 10, top: 3, width: 80 })
  assert.equal(readOverlayDetachAnchor(wrapper({})), null, 'a view with its own button gets no second')
  assert.equal(readOverlayDetachAnchor(wrapper(null, { ...frame, border: false })), null, 'a borderless view has no anchor')
  assert.deepEqual(readOverlayDetachAnchor(wrapper(null, { ...frame, x: 0, width: 140 })), { left: 0, top: 3, width: 140 }, 'a frame can span the screen')
  assert.equal(readOverlayDetachAnchor({ getChildren: () => [] }), null, 'nothing drawn yet, nothing to anchor to')
  assert.deepEqual(readOverlayDetachAnchor({ ...wrapper(null), x: 2, y: 1 }), { left: 8, top: 2, width: 80 }, 'the anchor is relative to the wrapper')
}
console.log('overlayWindowButtonSmoke ok')
process.exit(0)
