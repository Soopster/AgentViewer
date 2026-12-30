// Real-app browser check of the Web plugin migrations, against a running app.
// Start one with a fixture mod first, e.g.
//   BRUMBY_PLUGINS_DIR=<dir with an e2e-mod> BRUMBY_PLUGIN_SETTINGS=<tmp file> npx next dev -p 3917
// (the mod: a 'light' widget saying "mod widget is live", a 'hello' command
// noticing "hello from the e2e mod", a toolCard for Bash calls, a 'tally' data
// view, a 'gauge' component view in web.mjs, and an "Echo agent" provider). Use
// `localhost`, not 127.0.0.1: next dev withholds its client assets from an
// origin it does not allow, and the page never hydrates.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
const base = process.env.E2E_URL ?? 'http://localhost:3917'
const shots = process.env.E2E_SHOTS
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
// Switching provider writes the checkout's shared provider.json; put it back.
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
const providerFile = '.brumby-data/provider.json'
const savedProvider = existsSync(providerFile) ? readFileSync(providerFile, 'utf8') : null
process.on('exit', () => {
  if (savedProvider === null) rmSync(providerFile, { force: true })
  else writeFileSync(providerFile, savedProvider)
})
const browser = await chromium.launch({ headless: true, executablePath: existsSync(chrome) ? chrome : undefined })
const results = []
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  page.setDefaultTimeout(30000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(base, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-sidebar], aside, nav', { timeout: 90000 })
  await page.waitForTimeout(4000)
  const shot = async (name) => {
    if (shots) await page.screenshot({ path: `${shots}/${name}.png` })
  }
  const palette = async (query) => {
    await page.keyboard.press('Meta+k')
    const input = page.getByPlaceholder(/Search messages, sessions/)
    await input.waitFor()
    await input.fill(query)
    await page.waitForTimeout(400)
    await page.keyboard.press('Enter')
  }
  // E2E_ONLY=<regex> runs only the checks whose name matches (the rest are skipped, not passed).
  const only = process.env.E2E_ONLY ? new RegExp(process.env.E2E_ONLY, 'i') : null
  const check = async (name, run) => {
    if (only && !only.test(name)) return
    // Each check is capped, so one stuck step reports itself instead of hanging the run.
    let timer
    const cap = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timed out after 90s')), 90_000)
    })
    try {
      await Promise.race([run(), cap])
      results.push(`PASS ${name}`)
    } catch (error) {
      results.push(`FAIL ${name}: ${error.message.split('\n')[0]}`)
      await shot(`fail-${name.replace(/\W+/g, '-')}`).catch(() => {})
    } finally {
      clearTimeout(timer)
    }
    console.log(results.at(-1))
  }

  await check('mod widget in the corner slot', async () => {
    await page.getByText('mod widget is live').waitFor()
    await shot('widget')
  })
  await check('daily summary plugin', async () => {
    await palette('Daily summary of agent work')
    await page.locator('[data-plugin-view="daily-summary"]').waitFor()
    await page.getByRole('button', { name: 'Yesterday' }).click()
    await page.waitForTimeout(500)
    await shot('daily-summary')
    await page.keyboard.press('Escape')
    await page.locator('[data-plugin-view="daily-summary"]').waitFor({ state: 'detached' })
  })
  await check('bookmarks plugin', async () => {
    await palette('Browse all bookmarks')
    await page
      .getByText(/bookmark/i)
      .first()
      .waitFor()
    await shot('bookmarks')
    await page.keyboard.press('Escape')
  })
  await check('provenance plugin', async () => {
    await palette('Code provenance')
    await page
      .getByText(/provenance|blame/i)
      .first()
      .waitFor()
    await shot('provenance')
    await page.keyboard.press('Escape')
  })
  await check('remote access plugin', async () => {
    await palette('Remote access')
    await page
      .getByText(/pair|remote/i)
      .first()
      .waitFor()
    await shot('remote-access')
    await page.keyboard.press('Escape')
  })
  await check('run dashboard tab (plugin dashboard)', async () => {
    await page.getByRole('button', { name: 'Open run dashboard' }).first().click()
    await page.getByRole('tab', { name: /Runs/ }).waitFor()
    await page.getByRole('tab', { name: /Agent Operations/ }).click()
    await page.waitForTimeout(1000)
    await shot('dashboards')
  })
  await check('a repository command with no project says why', async () => {
    await palette('Checkpoints & review')
    await page.getByText('Checkpoints & review needs a project').first().waitFor()
    // The notice reaches the notification center, which the toasts plugin floats at the top right.
    await page.locator('[data-plugin-widget-slot="viewport"] [data-toast]').filter({ hasText: 'needs a project' }).first().waitFor()
    assert.equal(await page.locator('[data-plugin-view="checkpoints"]').count(), 0)
  })
  await check('omni bar: context row above the reader, its segments act, its actions overlay', async () => {
    const bar = page.locator('#omni-bar')
    await bar.waitFor()
    await bar.locator('[data-omni-segment="attention"]').waitFor()
    await bar.locator('[data-omni-segment="commands"]').click()
    await page.getByPlaceholder(/Search messages, sessions/).waitFor()
    await page.keyboard.press('Escape')
    await palette('Omni bar actions')
    const actions = page.locator('[data-plugin-view="omni-bar-actions"]')
    await actions.waitFor()
    await actions.locator('[data-omni-action="commands"]').waitFor()
    await page.keyboard.press('Escape')
    await actions.waitFor({ state: 'detached' })
  })
  await check('toasts: a dismissed toast leaves', async () => {
    const toast = page.locator('[data-plugin-widget-slot="viewport"] [data-toast]').first()
    if (!(await toast.count())) {
      await palette('Checkpoints & review')
      await toast.waitFor()
    }
    const before = await page.locator('[data-plugin-widget-slot="viewport"] [data-toast]').count()
    await toast.getByRole('button', { name: 'Dismiss' }).click()
    await page.waitForFunction((count) => document.querySelectorAll('[data-plugin-widget-slot="viewport"] [data-toast]').length < count, before)
  })
  await check('mod command from the palette', async () => {
    await palette('E2E mod says hello')
    await page.getByText('hello from the e2e mod').first().waitFor()
  })
  await check('plugin manager lists the mod', async () => {
    await palette('Plugins')
    await page.locator('[data-plugin-row="e2e-mod"]').waitFor()
    await page.locator('[data-plugin-row="daily-summary"]').waitFor()
    await shot('plugin-manager')
    await page.keyboard.press('Escape')
  })
  await check('handoff plugin on a session', async () => {
    const row = page.locator('[data-session-row], [data-session-key]').first()
    if (await row.count()) await row.click()
    await page.waitForTimeout(2500)
    await palette('Handoff brief')
    await page.locator('[data-plugin-view="handoff"]').waitFor()
    await shot('handoff')
    await page.keyboard.press('Escape')
  })
  await check('mod tool card in a transcript', async () => {
    const card = page.locator('[data-plugin-tool-card="e2e-mod"]').first()
    await card.waitFor({ timeout: 8000 })
    await card.scrollIntoViewIfNeeded()
    await shot('tool-card')
  })
  await check("checkpoints plugin: turns, a turn's changes, working changes", async () => {
    await palette('Checkpoints & review')
    const view = page.locator('[data-plugin-view="checkpoints"]')
    await view.waitFor()
    await view.getByText(/^Turns · \d+/).waitFor()
    const first = view.locator('[data-checkpoint]').first()
    if (await first.count()) {
      await first.click()
      await view
        .getByText(/Changed since|Nothing has changed/)
        .first()
        .waitFor()
    }
    await view.getByRole('button', { name: /^Working changes/ }).click()
    await view.getByPlaceholder('Commit message').waitFor()
    assert.equal(
      await view
        .locator('[role="status"]')
        .filter({ hasText: /error|failed|unknown/i })
        .count(),
      0,
      'the view reported an error',
    )
    // A changed file's history opens the file-history plugin in its place.
    await view.getByRole('button', { name: /^Turns/ }).click()
    // The first turn with a changed file still on disk; a silent skip would prove nothing.
    const turns = view.locator('[data-checkpoint]')
    const history = view.locator('[data-checkpoint-history]').first()
    for (let index = 0; index < Math.min(await turns.count(), 15) && !(await history.count()); index++) {
      await turns.nth(index).click()
      await view
        .getByText(/Changed since|Nothing has changed/)
        .first()
        .waitFor()
      // Wait for this turn's own changes, not the previous turn's still on screen.
      await view.getByText('Reading…', { exact: true }).waitFor({ state: 'detached' })
    }
    assert.ok(await history.count(), 'no turn among the newest 15 has a changed file to open the history of')
    await history.click()
    const fileView = page.locator('[data-plugin-view="file-history"]')
    await fileView.waitFor()
    await fileView.locator('[data-file-history-step], :text("No turn changed this file")').first().waitFor()
    assert.equal(
      await fileView
        .locator('[role="status"]')
        .filter({ hasText: /outside|error|failed/i })
        .count(),
      0,
      'file history reported an error',
    )
    await shot('file-history')
    await page.keyboard.press('Escape')
    await fileView.waitFor({ state: 'detached' })
  })
  await check('session insights: files touched, tool timing, index search', async () => {
    await palette('Files touched by this session')
    const files = page.locator('[data-plugin-view="changed-files"]')
    await files.waitFor()
    await files
      .getByText(/turns ·|no edits recorded/)
      .first()
      .waitFor()
    await page.keyboard.press('Escape')
    await files.waitFor({ state: 'detached' })
    await palette('Tool timing by turn')
    const timing = page.locator('[data-plugin-view="tool-timing"]')
    await timing.waitFor()
    await timing.locator('[data-timing-turn], :text("No timed tool calls")').first().waitFor()
    await shot('tool-timing')
    await page.keyboard.press('Escape')
    await timing.waitFor({ state: 'detached' })
    await palette('Search the session index')
    const search = page.locator('[data-plugin-view="index-search"]')
    await search.waitFor()
    await search.getByLabel('Search').fill('plugin')
    await search.locator('[data-search-result]').first().waitFor()
    await shot('index-search')
    await search.locator('[data-search-result]').first().click()
    await search.waitFor({ state: 'detached' })
  })
  await check('subagent transcripts plugin on a session', async () => {
    await palette('Subagent transcripts')
    const view = page.locator('[data-plugin-view="subagents"]')
    await view.waitFor()
    await view.locator('[data-subagent], :text("started no subagents")').first().waitFor()
    if (await view.locator('[data-subagent]').count())
      await view
        .getByText(/Asked|Answered|No messages were captured/)
        .first()
        .waitFor()
    assert.equal(await view.locator('[role="status"]').count(), 0, 'the view reported an error')
    await page.keyboard.press('Escape')
    await view.waitFor({ state: 'detached' })
  })
  await check('tab manager plugin: pin, the strip marks it, a pinned tab cannot close', async () => {
    await palette('Manage tabs')
    const view = page.locator('[data-plugin-view="tab-manager"]')
    await view.waitFor()
    const row = view.locator('[data-tab-row]').first()
    await row.waitFor()
    await row.getByRole('button', { name: 'Pin tab' }).click()
    await row.getByRole('button', { name: 'Unpin tab' }).waitFor()
    assert.ok(await row.getByRole('button', { name: 'Close tab' }).isDisabled(), 'a pinned tab offers no close')
    await page.locator('[data-tab-pinned]').first().waitFor()
    await row.getByRole('button', { name: 'Unpin tab' }).click()
    await row.getByRole('button', { name: 'Pin tab' }).waitFor()
    await page.keyboard.press('Escape')
    await view.waitFor({ state: 'detached' })
  })
  await check('desk plugin: panels from the shared model, LAY on the command line', async () => {
    await palette('Bloomberg-style desk')
    const view = page.locator('[data-plugin-view="desk"]')
    await view.waitFor()
    assert.equal(await view.locator('[data-desk-panel]').count(), 4)
    await view.locator('[data-desk-panel="MON"] [data-desk-row]').first().waitFor()
    await view.getByLabel('Desk command').fill('LAY 2')
    await view.getByLabel('Desk command').press('Enter')
    await page.waitForFunction(() => document.querySelectorAll('[data-desk-panel]').length === 2)
    await view.getByLabel('Desk command').fill('HELP')
    await view.getByLabel('Desk command').press('Enter')
    await view.locator('[data-desk-panel="HELP"]').waitFor()
    await shot('desk')
    await view.getByRole('button', { name: 'Close' }).click()
    await view.waitFor({ state: 'detached' })
  })
  await check('editor plugin: open, edit and save a CRLF file without rewriting its line endings; a disk change is a conflict', async () => {
    const fixture = 'e2e-editor-crlf-fixture.txt'
    writeFileSync(fixture, 'one\r\ntwo\r\n')
    try {
      await page.waitForTimeout(5500) // the project file list is cached for 5s
      await palette('Open project editor')
      const view = page.locator('[data-plugin-view="editor"]')
      await view.waitFor()
      await view.getByLabel('Open file').fill('e2e-editor-crlf')
      await view.locator(`[data-editor-result="${fixture}"]`).click()
      const buffer = view.locator(`[data-editor-buffer="${fixture}"]`)
      await buffer.waitFor()
      await view.getByText(/CRLF/).waitFor()
      // The caret at the end of the buffer (End/⌘End differ by platform in a textarea).
      await buffer.click()
      await buffer.evaluate((element) => {
        element.selectionStart = element.selectionEnd = element.value.length
      })
      await buffer.type('three')
      await page.keyboard.press('ControlOrMeta+s')
      await view.getByText(`Saved ${fixture}`).waitFor()
      {
        const written = readFileSync(fixture, 'utf8')
        assert.equal(written, 'one\r\ntwo\r\nthree', `line endings survive the textarea; wrote ${JSON.stringify(written)}`)
      }
      writeFileSync(fixture, 'changed elsewhere\r\n')
      await buffer.type('!')
      await page.keyboard.press('ControlOrMeta+s')
      await view.getByText('This file changed on disk after you opened it.').waitFor()
      assert.equal(readFileSync(fixture, 'utf8'), 'changed elsewhere\r\n', 'a conflicting save wrote nothing')
      // A source file is highlighted, and ⌘F finds in it.
      await view.getByRole('button', { name: /Open file/ }).click()
      await view.getByLabel('Open file').fill('lib/plugins/sessionTabs.ts')
      await view.locator('[data-editor-result="lib/plugins/sessionTabs.ts"]').click()
      await view.locator('[data-editor-buffer="lib/plugins/sessionTabs.ts"]').waitFor()
      await view.locator('[data-editor-highlight="on"]').waitFor()
      // Distinct painted colours, not just styled spans: an undefined CSS variable paints the default.
      const painted = await view
        .locator('[data-editor-highlight="on"] span')
        .evaluateAll((spans) => new Set(spans.map((span) => getComputedStyle(span).color)).size)
      assert.ok(painted >= 3, `the source is highlighted in ${painted} distinct colours`)
      await page.keyboard.press('ControlOrMeta+f')
      await view.getByLabel('Find in file').fill('session')
      await view
        .locator('[data-editor-find-count]')
        .getByText(/^1 of \d+$/)
        .waitFor()
      await view.getByLabel('Find in file').press('Enter')
      await view
        .locator('[data-editor-find-count]')
        .getByText(/^2 of \d+$/)
        .waitFor()
      await view.getByLabel('Find in file').press('Shift+Enter')
      await view
        .locator('[data-editor-find-count]')
        .getByText(/^1 of \d+$/)
        .waitFor()
      const selected = await view
        .locator('[data-editor-buffer="lib/plugins/sessionTabs.ts"]')
        .evaluate((element) => element.value.slice(element.selectionStart, element.selectionEnd))
      assert.equal(selected.toLowerCase(), 'session', 'the match is selected in the buffer')
      await shot('editor')
      // The CRLF buffer is unsaved: closing asks, and accepting discards it.
      let asked = ''
      page.once('dialog', (dialog) => {
        asked = dialog.message()
        void dialog.accept()
      })
      await view.getByRole('button', { name: 'Close', exact: true }).click()
      await view.waitFor({ state: 'detached' })
      assert.match(asked, /Discard unsaved changes/)
    } finally {
      rmSync(fixture, { force: true })
    }
  })
  await check('editor language server: a type error in the gutter, completion on `.`, F8 to the error', async () => {
    const fixture = 'e2e-editor-lsp-fixture.ts'
    writeFileSync(fixture, 'const box = { width: 2, height: 3 }\nconst total: string = 1\nexport { box, total }\n')
    try {
      await page.waitForTimeout(5500) // the project file list is cached for 5s
      await palette('Open project editor')
      const view = page.locator('[data-plugin-view="editor"]')
      await view.waitFor()
      await view.getByLabel('Open file').fill('e2e-editor-lsp')
      await view.locator(`[data-editor-result="${fixture}"]`).click()
      const buffer = view.locator(`[data-editor-buffer="${fixture}"]`)
      await buffer.waitFor()
      await view.locator('[data-editor-lsp="ready"]').waitFor({ timeout: 45000 })
      await view.locator('[data-editor-diagnostic-line="1"]').waitFor({ timeout: 30000 })
      // Completion: a new line `box.` offers the object's members; Enter accepts the highlighted one.
      await buffer.evaluate((element) => {
        element.selectionStart = element.selectionEnd = element.value.length
      })
      await buffer.type('box.')
      await view.locator('[data-editor-completion="width"]').waitFor({ timeout: 20000 })
      await view.locator('[data-editor-completion="height"]').waitFor()
      await buffer.type('wi')
      await page.waitForTimeout(150)
      await view.locator('[data-editor-completion="width"]').click()
      await page.waitForFunction((name) => document.querySelector(`[data-editor-buffer="${name}"]`)?.value.endsWith('box.width'), fixture)
      // F8 jumps to the error and says what it is.
      await buffer.evaluate((element) => {
        element.selectionStart = element.selectionEnd = 0
      })
      await buffer.press('F8')
      await view.getByText(/2:\d+ .*not assignable to type 'string'/).waitFor()
      await shot('editor-lsp')
      // F2 renames the symbol under the caret; the edit lands in the buffer, unsaved.
      await buffer.focus()
      await buffer.evaluate((element) => {
        element.focus()
        element.setSelectionRange(element.value.indexOf('box') + 1, element.value.indexOf('box') + 1)
      })
      await page.keyboard.press('F2')
      const rename = view.getByLabel('Rename symbol')
      await rename.waitFor()
      await rename.fill('crate')
      await rename.press('Enter')
      await view.getByText(/Renamed to crate: changed 1 file, unsaved/).waitFor({ timeout: 20000 })
      const renamedText = await buffer.inputValue()
      // The declaration and its uses are renamed; TypeScript keeps the module's export name (`crate as box`).
      assert.ok(
        renamedText.includes('const crate =') && renamedText.includes('crate.width') && renamedText.includes('crate as box'),
        `the symbol was renamed: ${JSON.stringify(renamedText)}`,
      )
      assert.ok(readFileSync(fixture, 'utf8').includes('const box'), 'a rename does not write the file behind the buffer')
      // ⌘⇧F searches the project and opens a hit.
      await view.getByRole('button', { name: 'Search in project' }).click()
      const searchBox = view.getByRole('textbox', { name: 'Search in project' })
      // Built at run time so the string never appears in the repository (this file included).
      await searchBox.fill(['zq', 'xv', String(Date.now())].join('-'))
      await searchBox.press('Enter')
      await view.locator('[data-editor-project-search-count]').getByText('0 matches').waitFor()
      await searchBox.fill('export function applyTextEdits')
      await searchBox.press('Enter')
      await view.locator('[data-editor-search-result^="plugins/editor/web/index.tsx:"]').first().click()
      await view.locator('[data-editor-buffer="plugins/editor/web/index.tsx"]').waitFor()
      page.once('dialog', (dialog) => {
        void dialog.accept()
      })
      await view.getByRole('button', { name: 'Close', exact: true }).click()
      await view.waitFor({ state: 'detached' })
    } finally {
      rmSync(fixture, { force: true })
    }
  })
  await check('mod view: draw and run an action', async () => {
    await palette('Mod views')
    await page.locator('[data-plugin-view="mod-views"]').waitFor()
    await page.getByText('Fruit tally').waitFor()
    const before = Number(/count (\d+)/.exec(await page.locator('[data-mod-view-item="apples"]').innerText())[1])
    await page.locator('[data-mod-view-item="apples"]').click()
    await page.getByText(`count ${before + 1}`).waitFor()
    await page.getByText('bumped apples').waitFor()
    await shot('mod-views')
    await page.keyboard.press('Escape')
  })
  await check('mod component: its own React UI, state and server action', async () => {
    await palette('Mod views')
    await page.locator('[data-plugin-view="mod-views"]').waitFor()
    await page.getByRole('button', { name: 'Gauge', exact: true }).click()
    await page.getByText('GAUGE level 3').waitFor()
    await page.getByRole('button', { name: 'raise' }).click()
    await page.getByText('GAUGE level 4').waitFor()
    await page.getByRole('button', { name: 'bump on the server' }).click()
    await page.getByText('bumped apples').first().waitFor()
    await page.waitForTimeout(800)
    assert.ok(await page.getByText('GAUGE level 4').isVisible(), 'running a server action remounted the component and lost its state')
    await shot('mod-component')
    await page.keyboard.press('Escape')
  })
  await check('mod view as its own surface: opened by its own palette command', async () => {
    await palette('Gauge')
    await page.locator('[data-plugin-view="mod-view:e2e-mod:gauge"]').waitFor()
    await page.getByText('GAUGE level').first().waitFor()
    assert.equal(await page.getByRole('button', { name: 'Tally', exact: true }).count(), 0, "a pinned view shows no tabs for the mod's other views")
    await shot('mod-view-surface')
    await page.keyboard.press('Escape')
  })
  await check('provider mod: pick it, start a session, stream a reply', async () => {
    await page.getByLabel('Provider').first().selectOption('mod-e2e-mod')
    await page.waitForTimeout(1500)
    await page.getByRole('button', { name: 'Start a new agent session' }).first().click()
    const composer = page.locator('.brumby-web-composer-textarea').first()
    await composer.waitFor({ timeout: 30000 })
    await composer.click()
    await page.keyboard.type('hi mod')
    await page.keyboard.press('Enter')
    await page.getByText('ECHO AGENT SAYS: HI MOD').first().waitFor({ timeout: 30000 })
    // The sidebar lists the mod's session on its next poll.
    await page.getByText('Echo chat').first().waitFor({ timeout: 20000 })
    await shot('provider-mod')
  })
  results.push(errors.length ? `PAGE ERRORS: ${errors.slice(0, 3).join(' | ')}` : 'no page errors')
} finally {
  await browser.close()
  console.log(results.join('\n'))
}
