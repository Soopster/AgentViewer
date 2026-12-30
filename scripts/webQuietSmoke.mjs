import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'
const origin = process.env.WEB_COMPOSER_ORIGIN ?? 'http://127.0.0.1:3000'
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname))
const cwd = '/synthetic/brumby'
const session = { sessionId: 'alpha', provider: 'claude', summary: 'Poem collaboration', firstPrompt: 'Poem collaboration', cwd, lastModified: Date.now() }
const sessions = [
  session,
  ...['Refine stream rail', 'Project status', 'Review changes', 'General conversation'].map((summary, i) => ({
    ...session,
    summary,
    firstPrompt: summary,
    sessionId: 's' + i,
    lastModified: Date.now() - (i + 1) * 3600000,
  })),
]
sessions.at(-1).inbox = { settledAt: Date.now() - 3600000 }
session.inbox = { linkedPr: { repo: 'example/project', number: 1, url: 'https://github.com/example/project/pull/1' } }
const reset = Date.now() + 600000
const schedules = []
let snoozedUntil
const messages = Array.from({ length: 2 }, (_, i) => ({
  type: i % 2 ? 'assistant' : 'user',
  uuid: `m-${i}`,
  session_id: 'alpha',
  parent_tool_use_id: null,
  provider: 'claude',
  message: { role: i % 2 ? 'assistant' : 'user', content: [{ type: 'text', text: `message ${i}. ${'Some words to fill the row. '.repeat(i ? 12 : 1)}` }] },
}))
messages[0].message.content[0].text = '[local image] /tmp/codex-clipboard-sample.png\n\n' + messages[0].message.content[0].text
messages.push(
  {
    ...messages[1],
    uuid: 'thinking',
    message: {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Inspect the project files.' },
        { type: 'tool_use', id: 'tool1', name: 'Bash', input: { command: 'ls app' } },
      ],
    },
  },
  { ...messages[0], uuid: 'result', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool1', content: 'layout.tsx' }] } },
  ...[2, 3, 4].flatMap((i) => [
    {
      ...messages[1],
      uuid: 'cmd' + i,
      message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tool' + i, name: 'Bash', input: { command: i === 2 ? 'ls app' : 'npm test ' + i } }] },
    },
    { ...messages[0], uuid: 'result' + i, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool' + i, content: 'success' }] } },
  ]),
  {
    ...messages[1],
    uuid: 'edit',
    message: {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'file-edit',
          name: 'Edit',
          input: {
            file_path: 'example.ts',
            old_string: 'old',
            new_string: Array.from({ length: 10 }, (_, i) => 'const line' + i + ' = test(' + i + ')').join('\n'),
          },
        },
      ],
    },
  },
  { ...messages[0], uuid: 'edit-result', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'file-edit', content: 'success' }] } },
  {
    ...messages[0],
    uuid: 'task',
    message: {
      role: 'user',
      content: '<task-notification><task-id>check</task-id><status>failed</status><summary>Background command failed</summary></task-notification>',
    },
  },
  { ...messages[1], uuid: 'answer', message: { role: 'assistant', content: [{ type: 'text', text: 'The layout is in **app/layout.tsx**.' }] } },
)
if (process.env.WEB_CODEX_SMOKE) {
  messages.splice(
    -1,
    0,
    ...[5, 6].flatMap((i) => [
      {
        ...messages[1],
        uuid: 'cmd' + i,
        message: { role: 'assistant', content: [{ type: 'tool_use', id: 'tool' + i, name: 'Bash', input: { command: 'check ' + i } }] },
      },
      {
        ...messages[0],
        uuid: 'result' + i,
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool' + i, is_error: i === 6, content: i === 6 ? 'exit code 1' : 'ok' }] },
      },
    ]),
  )
  messages.at(-1).message.content[0].text += '\n\n- Run `check`\n- Review output\n\n| Step | Time |\n| --- | --- |\n| Build | 3s |'
  const start = Date.now() - 18000
  messages[0].timestamp = new Date(start).toISOString()
  messages.at(-1).timestamp = new Date(start + 18000).toISOString()
}
if (process.env.WEB_PHONE_SMOKE) {
  const call = (id, name, input, result, is_error = false) => [
    { ...messages[1], uuid: 'call-' + id, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } },
    { ...messages[0], uuid: 'result-' + id, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error, content: result }] } },
  ]
  messages.splice(
    -1,
    0,
    ...call('read', 'Read', { file_path: 'example.ts' }, 'const a = 1'),
    ...call('edit-again', 'Edit', { file_path: 'example.ts', old_string: 'a', new_string: 'b' }, 'success'),
    ...call('fails', 'Bash', { command: 'npm run build' }, 'exit code 1', true),
    ...call('agent', 'Agent', { description: 'Check the tests', prompt: 'Check the tests' }, 'All tests pass.'),
  )
  messages.at(-1).message.content[0].text +=
    '\n\n```ts\nexport const answer = 42\n```\n\n| Step | Time |\n| --- | --- |\n| Build | 3s |\n| Test | 12s |' +
    '\n\n| Provider | What it reads | How it resumes | Where it keeps history | What it cannot do yet |\n| --- | --- | --- | --- | --- |' +
    '\n| Claude | sessions through its own SDK | with the folder it started in | in its own store on this computer | list the sessions of another machine |' +
    '\n| Codex | threads from the app server | from a thread it keeps loaded | in its own store on this computer | |'
}
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? (existsSync(chrome) ? chrome : undefined),
})
async function run() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' })
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    if (route.request().resourceType() === 'eventsource') return route.fulfill({ status: 204 })
    if (url.pathname.endsWith('/coordination'))
      return route.fulfill({
        json: {
          interactive: { enabled: false },
          snapshot: null,
          permissions: [],
          recoveries: [],
          settledExecutions: [],
        },
      })
    if (url.pathname === '/api/github/watch') return route.fulfill({ json: { watch: null } })
    if (url.pathname === '/api/github/prs')
      return route.fulfill({
        json: {
          pr: {
            ...session.inbox.linkedPr,
            title: 'Refine stream rail',
            state: 'OPEN',
            isDraft: false,
            author: 'example',
            headRefName: 'rail',
            baseRefName: 'main',
            updatedAt: new Date().toISOString(),
            reviewDecision: '',
            labels: [],
            checks: 'none',
            body: '',
            additions: 1,
            deletions: 1,
            changedFiles: 1,
            mergeable: 'MERGEABLE',
            mergeStateStatus: 'CLEAN',
            reviewRequests: [],
            assignees: [],
            reviews: [],
            checkRuns: [],
            commits: [],
            files: [],
            comments: [],
            threads: [],
          },
        },
      })
    if (url.pathname === '/api/views') return route.fulfill({ json: { views: [], builtins: {} } })
    if (url.pathname === '/api/schedules') {
      if (route.request().method() === 'POST') schedules.push(route.request().postDataJSON().schedule)
      return route.fulfill({ json: { schedules } })
    }
    if (url.pathname.endsWith('/inbox') && route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      if (body.action === 'snooze') snoozedUntil = body.snoozedUntil
      return route.fulfill({ json: { inbox: session.inbox } })
    }
    if (url.pathname.endsWith('/plan-limits')) return route.fulfill({ json: { limits: { windows: [{ label: '5h', utilization: 100, resetsAt: reset }] } } })
    if (url.pathname === '/api/git' && url.searchParams.get('action') === 'summary')
      return route.fulfill({ json: { summary: { branch: 'main', modified: 1, untracked: 0, stashes: 0 } } })
    if (url.pathname === '/api/review')
      return route.fulfill({
        json: {
          version: 1,
          sequence: 0,
          source: 'working',
          document: { revision: '', files: [], hunks: [] },
          notes: [],
          decisions: [],
          views: [],
          receipts: [],
        },
      })
    if (url.pathname === '/api/git/content') {
      const file = route.request().postDataJSON().selectedFilePath
      return route.fulfill({ json: { content: `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-old value\n+new value\n` } })
    }
    const data =
      url.pathname === '/api/provider'
        ? { provider: 'claude', providerInstanceId: 'claude', instances: [] }
        : url.pathname === '/api/sessions'
          ? { sessions: sessions }
          : url.pathname === '/api/git'
            ? {
                data: {
                  branch: 'main',
                  upstream: null,
                  ahead: 0,
                  behind: 0,
                  status: ['app/layout.tsx', 'app/view-presentation.css'].map((path) => ({ path, x: ' ', y: 'M' })),
                  unstaged: '',
                  staged: '',
                  branches: [],
                  commits: [],
                  commitGraph: [],
                },
              }
            : url.pathname === '/api/files'
              ? {
                  kind: 'directory',
                  path: cwd,
                  parent: '/',
                  parentEntries: [],
                  entries: [{ name: 'app', kind: 'directory', path: cwd + '/app', size: 0, modified: 0 }],
                  truncated: false,
                }
              : url.pathname === '/api/github/pr'
                ? { workspace: { repo: 'example/brumby', branch: 'main', pullRequests: [], selected: null } }
                : url.pathname.endsWith('/models')
                  ? { models: ['Sonnet', 'Haiku'].map((value) => ({ value, displayName: value, supportsEffort: true })) }
                  : url.pathname === '/api/bridge-messages'
                    ? { messages: [] }
                    : url.pathname.endsWith('/messages')
                      ? { messages, offset: 0, total: messages.length }
                      : url.pathname.startsWith('/api/sessions/')
                        ? { info: sessions.find((item) => item.sessionId === url.pathname.split('/').at(-1)) }
                        : null
    await route.fulfill({ status: data ? 200 : 404, contentType: 'application/json', body: JSON.stringify(data ?? { error: 'Not available in fixture' }) })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) errors.push(msg.text().slice(0, 700))
  })
  page.on('pageerror', (error) => errors.push(String(error)))
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-session-key="claude:alpha"]').first().click()
  const choose = async (name) => {
    await page.getByRole('button', { name: 'More actions', exact: true }).first().click()
    await page.getByText('View settings…').click()
    await page.getByRole('button', { name }).click()
  }
  const shot = async (name) => {
    await page.waitForTimeout(500)
    if (process.env.QUIET_SHOTS) await page.screenshot({ path: process.env.QUIET_SHOTS + '/' + name + '.png' })
  }
  await page.getByText('message 1.').first().waitFor()
  if (process.env.WEB_PHONE_SMOKE) {
    await choose(/^Phone/)
    const summary = page.locator('.brumby-activity-summary summary')
    await summary.first().waitFor()
    assert.equal(await summary.first().innerText(), 'Listed 2 directories, ran 2 shell commands, edited 1 file', 'edits fold with commands')
    assert.equal(await summary.nth(1).innerText(), 'Read 1 file, edited 1 file, ran 1 shell command · 1 failed', 'a failure is counted, not hidden')
    assert.equal(
      await page
        .locator('.brumby-notice-row')
        .innerText()
        .then((text) => text.replace(/\s+/g, ' ')),
      '● Background command failed',
      'a notice is not drawn as a prompt',
    )
    await summary.first().scrollIntoViewIfNeeded()
    await shot('phone')
    const edges = (selector) =>
      page
        .locator(selector)
        .first()
        .evaluate((node) => node.getBoundingClientRect().left)
    assert.ok(Math.abs((await edges('.brumby-activity-summary')) - (await edges('.brumby-web-composer-card'))) < 2, 'the composer sits under the text column')
    const code = page.locator('.brumby-fenced-code').first()
    await code.scrollIntoViewIfNeeded()
    assert.equal(await code.locator('.brumby-fenced-code-language > span').innerText(), 'ts')
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await code.getByRole('button', { name: 'Copy' }).click()
    await code.getByRole('button', { name: 'Copied' }).waitFor()
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'export const answer = 42')
    const tables = page.locator('.brumby-table')
    assert.equal(await tables.nth(0).getAttribute('data-records'), null, 'a table that fits stays a grid')
    assert.equal(await tables.nth(1).getAttribute('data-records'), 'true', 'a wide table is stacked')
    assert.equal(
      await tables
        .nth(1)
        .locator('td')
        .nth(1)
        .evaluate((cell) => getComputedStyle(cell, '::before').content),
      '"What it reads"',
    )
    await tables.nth(1).scrollIntoViewIfNeeded()
    await shot('phone-reply')
    const editor = page.locator('.brumby-web-composer-textarea').first()
    const send = page.locator('.brumby-web-composer-send').first()
    const sameRow = async () => {
      const [text, button] = [await editor.boundingBox(), await send.boundingBox()]
      return Math.abs(text.y + text.height / 2 - button.y - button.height / 2) < 12
    }
    assert.ok(await sameRow(), 'an empty draft shares its row with the controls')
    await editor.fill('A longer message that no longer fits beside the controls, so it takes the whole width.')
    await page.waitForFunction(() => !document.querySelector('[data-one-row]'))
    assert.ok(!(await sameRow()), 'a long draft moves the controls below it')
    await shot('phone-draft')
    await editor.fill('')
    await page.waitForFunction(() => document.querySelector('[data-one-row]') && document.querySelector('.brumby-context-editor:empty'))
    await page.evaluate(() => {
      localStorage.setItem('theme', 'light')
    })
    await page.reload()
    await page.locator('.brumby-activity-search input').fill('Poem')
    await page.locator('[data-session-key="claude:alpha"]').first().click()
    await page.locator('.brumby-fenced-code').first().waitFor()
    await shot('phone-light')
    await page.setViewportSize({ width: 420, height: 860 })
    await shot('phone-narrow')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing overflows a narrow window')
    assert.deepEqual(errors, [])
    return
  }
  if (process.env.WEB_CODEX_SMOKE) {
    const globalTheme = await page.evaluate(() => localStorage.getItem('theme'))
    await choose(/^Codex/)
    await page.mouse.move(700, 650)
    const checkPrompt = async (name) => {
      const editor = page.locator('.brumby-web-composer-textarea').first()
      const goal = page.getByRole('button', { name: 'Make this a goal' })
      const aligned = async () => {
        const prompt = await page.locator('.brumby-terminal-prompt').boundingBox()
        const text = await editor.boundingBox()
        assert.ok(
          prompt && text && Math.abs(prompt.y - text.y) < 2 && prompt.x + prompt.width <= text.x,
          name + ' prompt should align with the first line of the draft',
        )
      }
      await aligned()
      await editor.fill('First line')
      await goal.waitFor()
      await shot(name + '-draft')
      await aligned()
      await editor.press('Shift+Enter')
      await page.keyboard.insertText('Second line')
      assert.equal(await editor.innerText(), 'First line\nSecond line')
      await page.waitForFunction(() =>
        Object.keys(localStorage).some(
          (key) => key.startsWith('brumby:composerDraft:') && JSON.parse(localStorage.getItem(key)).text === 'First line\nSecond line',
        ),
      )
      await aligned()
      await editor.fill('')
      await goal.waitFor({ state: 'hidden' })
      await aligned()
      await editor.blur()
    }
    await shot('codex')
    await checkPrompt('codex')
    const timing = page.locator('.brumby-stream-turn-rule').filter({ hasText: 'Worked for 18s' })
    await timing.waitFor({ timeout: 5000 })
    const reply = page.getByText('The layout is in', { exact: false }).last()
    assert.ok((await timing.boundingBox()).y < (await reply.boundingBox()).y)
    assert.equal(await page.locator('.brumby-stream-turn-footer').count(), 0)
    await page.locator('[data-slot="sidebar"][data-state="expanded"]').waitFor()
    await page.locator('.brumby-session-tab[aria-current]').waitFor()
    assert.equal(await page.locator('.brumby-stream-message--user .brumby-stream-marker').first().innerText(), '›')
    assert.match(await page.locator('.brumby-terminal-strip').innerText(), /Poem collaboration/)
    const summary = page.locator('.brumby-command-summary')
    await summary.filter({ hasText: '3 tool calls · Ran npm test 4' }).click()
    await page.getByText('npm test 3', { exact: true }).first().waitFor()
    await summary.filter({ hasText: '3 tool calls · Ran npm test 4' }).click()
    await page.getByRole('button', { name: 'More actions', exact: true }).first().click()
    await page.getByText('View settings…').click()
    await page.getByTestId('open-view-studio').click()
    await page
      .getByRole('button', { name: /^Codex/i })
      .first()
      .locator('..')
      .getByTitle('Customise this view')
      .click()
    const studio = page.getByTestId('web-view-studio')
    const tab = (name) => studio.locator('nav').getByRole('button', { name, exact: true })
    for (const [name, label] of [
      ['Scroll', 'Scrollbar'],
      ['Text', 'Terminal code blocks'],
      ['Diffs', 'Diff layout'],
      ['Activity', 'Working animation'],
      ['Stats', 'Strip cost'],
    ]) {
      await tab(name).click()
      await studio.getByLabel(label, { exact: true }).waitFor()
    }
    const checkHistoryGutter = async () => {
      const rail = await page.locator('.brumby-stream-history').first().boundingBox()
      const message = await page.locator('.brumby-stream-message').first().boundingBox()
      assert.ok(rail && message && rail.x + rail.width <= message.x, 'history controls must clear the transcript')
    }
    await tab('Scroll').click()
    const scrollbar = studio.getByLabel('Scrollbar', { exact: true })
    const savedScrollbar = await scrollbar.inputValue()
    await scrollbar.selectOption(JSON.stringify('markers'))
    await checkHistoryGutter()
    await shot('markers')
    await scrollbar.selectOption(JSON.stringify('plain'))
    await page.locator('.brumby-stream-history').waitFor({ state: 'detached' })
    await scrollbar.selectOption(savedScrollbar)
    await tab('Behaviour').click()
    const webOnly = studio.getByLabel('web only')
    await webOnly.check()
    assert.equal(await tab('Behaviour').count(), 0)
    assert.equal(await tab('Layout').getAttribute('aria-pressed'), 'true')
    await webOnly.uncheck()
    await tab('Layout').click()
    const theme = page.getByLabel('View theme', { exact: true })
    assert.equal(await theme.inputValue(), JSON.stringify('canvas-slate'))
    await theme.selectOption(JSON.stringify('light'))
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
    await theme.selectOption('null')
    assert.equal(await page.locator('html').getAttribute('data-theme'), globalTheme || 'dark')
    await theme.selectOption(JSON.stringify('canvas-slate'))
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'canvas-slate')
    assert.equal(await page.evaluate(() => localStorage.getItem('theme')), globalTheme)
    await page.locator('nav').getByRole('button', { name: 'Panels', exact: true }).click()
    const inset = page.getByLabel('Inset borderless panels', { exact: true })
    const railStyle = () =>
      page
        .locator('[data-slot="sidebar"]')
        .first()
        .evaluate((el) => {
          const style = getComputedStyle(el)
          return [style.borderRightColor, style.boxShadow, el.clientWidth]
        })
    const flush = await railStyle()
    assert.deepEqual(flush.slice(0, 2), ['rgba(0, 0, 0, 0)', 'none'])
    await inset.selectOption('true')
    assert.match((await railStyle())[1], /inset/)
    await inset.selectOption('false')
    assert.deepEqual(await railStyle(), flush)
    await page.locator('nav').getByRole('button', { name: 'Strip', exact: true }).click()
    const title = page.getByLabel('Terminal session name', { exact: true })
    await title.selectOption('false')
    assert.doesNotMatch(await page.locator('.brumby-terminal-strip').innerText(), /Poem collaboration/)
    await title.selectOption('true')
    assert.match(await page.locator('.brumby-terminal-strip').innerText(), /Poem collaboration/)
    const close = page.getByTestId('web-view-studio').getByLabel('Close', { exact: true })
    await close.click()
    await close.click()
    await choose(/^Claude\s*CLI/)
    await shot('claude')
    await checkPrompt('claude')
    assert.equal(await page.locator('.brumby-stream-history').count(), 0)
    assert.equal(
      await page
        .locator('.brumby-web-composer-shell')
        .first()
        .evaluate((el) => getComputedStyle(el).borderTopWidth),
      '0px',
    )
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'canvas-graphite')
    await page.locator('.brumby-session-tab[aria-current]').waitFor()
    await page.locator('[data-slot="sidebar"][data-state="expanded"]').waitFor()
    assert.equal(await page.locator('.brumby-terminal-prompt').innerText(), '❯')
    assert.equal(await page.locator('html').getAttribute('data-view-composer-border'), 'rules')
    await page.getByText('Background command failed', { exact: true }).waitFor()
    assert.equal(await page.locator('.brumby-stream-diff-line').count(), 11)
    await page.locator('.brumby-stream-diff-line [data-token="keyword"]').first().waitFor()
    assert.equal(
      await page
        .locator('.brumby-stream-message--user')
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgb(104, 104, 104)',
    )
    await page
      .locator('.brumby-stream-file-heading')
      .filter({ hasText: /Updated\s*example.ts\s*\+10\s*-1/ })
      .waitFor()
    const failed = summary.filter({ hasText: 'Ran 2 shell commands · 1 failed' })
    await failed.click()
    await page.getByText('check 6', { exact: true }).first().waitFor()
    await failed.click()
    assert.equal(
      await page
        .locator('.brumby-message-prose li code')
        .first()
        .evaluate((el) => getComputedStyle(el).paddingLeft),
      '0px',
    )
    assert.equal(
      await page
        .locator('.brumby-message-prose th')
        .first()
        .evaluate((el) => getComputedStyle(el).textAlign),
      'center',
    )
    await summary.filter({ hasText: 'Listed 1 directory, ran 2 shell commands' }).click()
    await page.getByText('npm test 3', { exact: true }).first().waitFor()
    await choose(/^Antigravity/)
    await page.locator('.brumby-activity-log').first().waitFor()
    assert.equal(await page.locator('.brumby-terminal-prompt').innerText(), '>')
    const reader = page.locator('.brumby-timeline-scroll').first()
    await reader.focus()
    assert.match(await reader.evaluate((el) => getComputedStyle(el).boxShadow), /2px 0px/)
    assert.equal(await page.locator('html').getAttribute('data-view-terminal-code'), 'true')
    await shot('antigravity')
    await checkPrompt('antigravity')
    assert.equal(await page.locator('.brumby-web-composer-textarea').first().getAttribute('data-placeholder'), '')
    assert.equal(await page.locator('.brumby-stream-history').count(), 0)
    await page.locator('.brumby-web-composer-textarea').first().focus()
    await page.waitForFunction(() =>
      /2px 0px/.test(getComputedStyle(document.querySelector('.brumby-web-composer-card:focus-within') ?? document.body).boxShadow),
    )
    assert.doesNotMatch(await reader.evaluate((el) => getComputedStyle(el).boxShadow), /2px 0px/)
    await page.locator('.brumby-activity-log').filter({ hasText: 'npm test 3' }).click()
    await page.getByText('npm test 3', { exact: true }).first().waitFor()
    await choose(/^Full\s*all cards/)
    await page.locator('.brumby-terminal-strip').waitFor({ state: 'detached' })
    assert.equal(await page.locator('html').getAttribute('data-theme'), globalTheme || 'dark')
    assert.equal(await page.evaluate(() => localStorage.getItem('theme')), globalTheme)
    assert.deepEqual(errors, [])
    console.log('Codex, Claude and Antigravity web navigation, prompt, composer and expandable commands passed')
    return
  }
  await choose(/^Quiet/)
  await page.mouse.move(1, 1)
  await shot('rail')
  const prompt = page.locator('.msg--user .msg-blocks').first()
  assert.match(await prompt.innerText(), /Image attachment/)
  assert.equal(await prompt.evaluate((el) => getComputedStyle(el).maxWidth.includes('75%')), true)
  await page.getByRole('button', { name: 'More actions', exact: true }).first().click()
  await page.getByText('View settings…').click()
  await page.getByTestId('open-view-studio').click()
  await page
    .getByRole('button', { name: /^Quiet/i })
    .first()
    .locator('..')
    .getByTitle('Customise this view')
    .click()
  for (const [section, field, selector] of [
    ['Rail', 'Session cards', '.brumby-compact-session-project'],
    ['Rail', 'Activity sidebar', '.brumby-activity-search'],
    ['Composer', 'Compact composer', '.brumby-compact-model'],
    ['Text', 'System typography', '[data-system-typography="true"]'],
    ['Tools', 'Group successful tools', '.brumby-activity-summary'],
    ['Panels', 'Review tabs', '[data-review-tabs="true"]'],
  ]) {
    await page.locator('nav').getByRole('button', { name: section, exact: true }).click()
    const select = page.getByLabel(field, { exact: true })
    assert.equal(await select.inputValue(), 'true')
    await select.selectOption('false')
    await page.locator(selector).first().waitFor({ state: 'hidden' })
    await select.selectOption('true')
    await page.locator(selector).first().waitFor()
  }
  const change = async (section, label, value) => {
    await page.locator('nav').getByRole('button', { name: section, exact: true }).click()
    await page.getByLabel(label, { exact: true }).selectOption(JSON.stringify(value))
  }
  const css = (selector, prop) =>
    page
      .locator(selector)
      .first()
      .evaluate((el, prop) => getComputedStyle(el)[prop], prop)
  await change('Cards', 'Folding', 'tools-open')
  await page.locator('.brumby-activity-summary[open] .brumby-stream-expanded-tool').first().waitFor()
  await change('Cards', 'Folding', 'default')
  await page.locator('.brumby-activity-summary:not([open])').first().waitFor()
  await change('Messages', 'Attachment labels', false)
  assert.match(await prompt.innerText(), /codex-clipboard-sample/)
  await change('Messages', 'Attachment labels', true)
  const history = page.locator('.brumby-activity-history')
  const bottom = await history.boundingBox()
  await change('Rail', 'History at bottom', false)
  assert.ok((await history.boundingBox()).y < bottom.y)
  await change('Rail', 'History at bottom', true)
  await change('Layout', 'Centered width', '840')
  assert.equal(await css('.brumby-timeline-content', 'maxWidth'), '840px')
  assert.equal(await css('.brumby-web-composer-card', 'width'), '840px')
  await change('Layout', 'Centered width', '736')
  await change('Rail', 'Session cards', false)
  const metadata = page.getByTestId('web-view-studio').getByLabel('Card metadata', { exact: true })
  assert.ok(await metadata.isDisabled())
  assert.equal(await metadata.getAttribute('aria-describedby'), 'reason-cardMetadata')
  assert.equal(await page.locator('#reason-cardMetadata').innerText(), 'Turn on Session cards.')
  await change('Rail', 'Session cards', true)
  assert.ok(await metadata.isEnabled())
  assert.equal(await metadata.inputValue(), JSON.stringify('all'))
  await change('Rail', 'Card metadata', 'project')
  await page.locator('.brumby-session-card-footer').first().waitFor({ state: 'hidden' })
  await change('Rail', 'Card metadata', 'all')
  await page.locator('.brumby-activity-footer').waitFor({ state: 'hidden' })
  await change('Rail', 'Sidebar actions', 'all')
  await page.locator('.brumby-activity-footer').waitFor({ state: 'visible' })
  await change('Rail', 'Sidebar actions', 'hidden')
  await page.locator('.brumby-activity-footer').waitFor({ state: 'hidden' })
  await change('Rail', 'Expand Recent', true)
  assert.equal(await page.getByRole('button', { name: /^Recent/ }).getAttribute('aria-expanded'), 'true')
  await change('Rail', 'Expand Recent', false)
  await change('Rail', 'Expand Settled', false)
  assert.equal(await page.getByRole('button', { name: /^Settled/ }).getAttribute('aria-expanded'), 'false')
  await change('Rail', 'Expand Settled', true)
  await change('Text', 'Prose size', '18')
  await change('Text', 'Line spacing', '1.5')
  assert.equal(await css('.brumby-message-prose', 'fontSize'), '18px')
  assert.equal(await css('.brumby-message-prose', 'lineHeight'), '27px')
  await change('Messages', 'Prompt shape', 'compact')
  assert.equal(await css('.msg--user .msg-blocks', 'borderRadius'), '7px')
  await change('Composer', 'Composer corners', '6')
  assert.equal(await css('.brumby-web-composer-card', 'borderRadius'), '6px')
  await change('Composer', 'Dock height', 'tall')
  assert.equal(await css('.brumby-web-composer-textarea', 'minHeight'), '150px')
  await change('Tabs', 'Selected tab', 'text')
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.brumby-session-tab[aria-current]')).boxShadow === 'none')
  const closeStudio = page.getByTestId('web-view-studio').getByLabel('Close', { exact: true })
  await closeStudio.click()
  await page
    .getByRole('button', { name: /^Quiet/i })
    .first()
    .locator('..')
    .getByTitle('Start a new view from this one')
    .click()
  await change('Layout', 'View theme', null)
  assert.equal(await page.locator('html').getAttribute('data-view-theme'), null)
  await change('Layout', 'View theme', 'canvas-black')
  assert.equal(await css('.brumby-timeline-content', 'maxWidth'), '736px')
  await page.locator('.brumby-activity-search').waitFor()
  await closeStudio.click()
  await closeStudio.click()
  await page.getByText('VIEW STUDIO', { exact: true }).waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: /^Settled/ }).click()
  await page.getByRole('button', { name: /^Recent/ }).click()
  await page.locator('.brumby-session-card-footer').getByText('main').first().waitFor()
  const activity = page.locator('.brumby-activity-summary summary').first()
  await activity.click()
  await page.getByText('npm test 3', { exact: false }).first().waitFor()
  await activity.click()
  const activeTab = page.locator('.brumby-session-tab[aria-current="page"]')
  for (const item of [sessions[1], sessions[2], session]) {
    await page.locator(`[data-session-key="claude:${item.sessionId}"]`).first().click()
    await activeTab.filter({ hasText: item.summary }).waitFor()
  }
  await page.mouse.move(1, 1)
  await shot('chat')
  const background = (el) => getComputedStyle(el).backgroundColor
  assert.notEqual(await activeTab.evaluate(background), await page.locator('.brumby-session-tab:not([aria-current])').first().evaluate(background))
  const card = page.locator('.brumby-web-composer-card')
  const transcript = page.locator('.brumby-timeline-content')
  const checkWidth = async (centered) => {
    const chat = await transcript.boundingBox()
    const composer = await card.boundingBox()
    assert.ok(Math.abs(chat.width - composer.width) <= 16, JSON.stringify({ chat, composer }))
    if (centered) assert.equal(chat.width, 736)
    else {
      const pane = await page.locator('.brumby-timeline-scroll').boundingBox()
      assert.ok(chat.width > 736 && chat.width >= pane.width - 80, JSON.stringify({ chat, pane }))
    }
  }
  await checkWidth(true)
  await choose(/^Full width/)
  await checkWidth(false)
  await page.setViewportSize({ width: 2048, height: 900 })
  await page.locator('.brumby-stream-tool-row').first().click()
  await page.locator('.brumby-stream-collapse').first().click()
  await page.locator('.brumby-compact-thought summary').click()
  await page.getByText('Inspect the project files.').waitFor()
  await page.locator('.brumby-compact-thought summary').click()
  await page.getByRole('button', { name: 'Model and reasoning' }).click()
  const search = page.getByPlaceholder('Search models')
  await search.fill('Son')
  await page.getByRole('button', { name: 'High', exact: true }).click()
  await shot('picker')
  await page.keyboard.press('Escape')
  await page.getByTitle('Open Git diff panel').click()
  await page.locator('[data-right-panel]').waitFor()
  const changed = page.getByLabel('Changed file', { exact: true })
  await changed.selectOption('app/view-presentation.css')
  await page.getByText('new value', { exact: false }).first().waitFor()
  await shot('panel')
  await page.getByRole('button', { name: 'Review tools', exact: true }).click()
  await page.getByTitle('Hide file pane').waitFor()
  await page.getByRole('button', { name: 'Back to diff' }).click()
  assert.equal(await changed.inputValue(), 'app/view-presentation.css')
  await checkWidth(false)
  await choose(/^Centered/)
  await checkWidth(true)
  const add = page.getByLabel('Open a surface', { exact: true })
  await add.click()
  await shot('menu')
  await page.keyboard.press('f')
  await page.getByPlaceholder('Filter files…').waitFor()
  await shot('files')
  await add.click()
  await page.keyboard.press('p')
  await shot('pr')
  await page.getByText('Select an open pull request.').first().waitFor()
  await page.locator('.brumby-panel-strip').getByTitle('Files', { exact: true }).click()
  await page.getByPlaceholder('Filter files…').waitFor()
  await page.getByLabel('Hide panel').click()
  await checkWidth(true)
  await page.setViewportSize({ width: 440, height: 780 })
  await page.locator('.brumby-session-tab').last().click()
  await shot('small')
  assert.ok(
    await activeTab.evaluate((el) => {
      const strip = el.parentElement.getBoundingClientRect()
      const tab = el.getBoundingClientRect()
      return tab.left >= strip.left - 1 && tab.right <= strip.right + 1
    }),
  )
  assert.ok((await card.boundingBox()).width > 380)
  await page.getByRole('button', { name: 'Show sessions', exact: true }).click()
  await page.locator('[data-session-key="claude:alpha"]').first().waitFor()
  await page.getByRole('button', { name: 'Dismiss sessions' }).click({ position: { x: 415, y: 390 } })
  await page.setViewportSize({ width: 1440, height: 900 })
  messages.push({
    ...messages[1],
    uuid: 'limit',
    message: { role: 'assistant', content: 'Turn failed\n\nYou’ve hit your usage limit. Upgrade to Pro or try again later.' },
  })
  await page.reload()
  await page.locator('.brumby-activity-search input').fill('Poem')
  await page.locator('[data-session-key="claude:alpha"]').first().click()
  await page.getByText('Usage limit reached', { exact: true }).first().waitFor()
  await shot('limited')
  await page.getByRole('button', { name: 'Resume at reset' }).click()
  await page.getByText('Resume scheduled').waitFor()
  assert.equal(schedules.length, 1)
  assert.equal(schedules[0].trigger.at, reset)
  assert.equal(schedules[0].action.sessionId, 'alpha')
  await page.getByRole('button', { name: 'Snooze until reset' }).click()
  await page.locator('.brumby-usage-banner').waitFor({ state: 'hidden' })
  assert.equal(snoozedUntil, reset)
  messages.length = 0
  await page.reload()
  await page.locator('.brumby-activity-search input').fill('Poem')
  await page.locator('[data-session-key="claude:alpha"]').first().click()
  await page.locator('.brumby-compact-welcome').waitFor()
  await shot('start')
  assert.ok((await card.boundingBox()).y < 550)
  await choose(/^Full\s*all cards/)
  await page.locator('.brumby-session-welcome').waitFor()
  assert.deepEqual(errors, [])
}
try {
  await run()
} finally {
  await browser.close()
}
