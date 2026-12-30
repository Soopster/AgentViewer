/** @jsxImportSource @opentui/react */
// The Find sessions and Report language panels in the terminal, over the real panel service.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { useState } from 'react'
import { getThemePalette } from '../theme'
import { act, testRender } from './testRender'
import type { TuiPluginViewProps } from './shell/pluginTypes'

const root = await mkdtemp(join(tmpdir(), 'brumby-find-'))
process.env.BRUMBY_ARCHIVE_DIR = root
delete process.env.BRUMBY_LANG
process.chdir(root)
await mkdir(root, { recursive: true })
const { ARCHIVE_VERSION } = await import('../../lib/archive/store')
const row = (sessionId: string, title: string, prompts: number) => ({
  key: sessionId,
  provider: 'claude',
  sessionId,
  title,
  cwd: '/r/shop',
  modified: 0,
  endedAt: Date.now() - 86_400_000,
  prompts,
  health: { archetype: 'standard' },
  vitals: {},
  usage: [],
})
await writeFile(
  join(root, 'records.json'),
  JSON.stringify({ version: ARCHIVE_VERSION, finishedAt: Date.now(), records: { a: row('a', 'Long login fix', 9), b: row('b', 'Quick question', 1) } }),
)
const { panelService } = await import('../../lib/panels')
const { PanelView } = await import('./shell/PanelView')

let handle: ((key: never) => boolean) | null = null
function Harness({ panel }: { panel: 'session-filter' | 'language' }) {
  const [props] = useState(
    () =>
      ({
        theme: getThemePalette('dark'),
        accent: '#ffffff',
        width: 110,
        height: 24,
        placement: 'overlay',
        services: { panels: panelService },
        close: () => {},
        registerKeys: (next: typeof handle) => {
          handle = next
        },
      }) as unknown as TuiPluginViewProps,
  )
  return <PanelView {...props} panel={panel} />
}
const open = async (panel: 'session-filter' | 'language') => {
  const setup = await testRender(<Harness panel={panel} />, { width: 110, height: 24 })
  const settle = async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    await setup.renderOnce()
  }
  const press = async (name: string, sequence = name) => {
    await act(async () => {
      handle?.({ name, sequence } as never)
    })
    await settle()
  }
  for (let attempt = 0; attempt < 50 && !/sessions|English/.test(setup.captureCharFrame()); attempt++) await settle()
  return { frame: () => setup.captureCharFrame(), press }
}

const find = await open('session-filter')
assert.match(find.frame(), /Long login fix/)
assert.match(find.frame(), /Quick question/)
await find.press('/', '/')
for (const letter of 'min:3') await find.press(letter)
await find.press('return', '\r')
assert.match(find.frame(), /Long login fix/)
assert.doesNotMatch(find.frame(), /Quick question/)

const language = await open('language')
await language.press('down')
await language.press('down')
await language.press('u')
assert.match(language.frame(), /Langue|Idioma|Language/)
const { readLanguage } = await import('../../lib/i18n/setting')
assert.equal(await readLanguage(), 'fr')
console.log('Find sessions view smoke: PASS')
process.exit(0)
