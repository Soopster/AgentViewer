import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { writeFileSync } from 'node:fs'

const origin = process.env.WEB_PERF_ORIGIN ?? 'http://127.0.0.1:3107'
assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname), 'performance harness requires localhost')
const size = Number(process.env.WEB_PERF_ROWS ?? 100)
const messageCount = Number(process.env.WEB_PERF_MESSAGES ?? 100)
const contentKind = process.env.WEB_PERF_CONTENT ?? 'text'
const toolLines = Number(process.env.WEB_PERF_TOOL_LINES ?? 100)
const sessions = Array.from({ length: size }, (_, i) => ({
  sessionId: `perf-${i}`,
  provider: 'codex',
  summary: `Performance session ${i}`,
  firstPrompt: `Investigate fixture ${i}`,
  cwd: '/synthetic/performance',
  lastModified: Date.now() - i * 1000,
}))
const messages = Array.from({ length: messageCount }, (_, i) => ({
  type: i % 2 === 0 ? 'user' : 'assistant',
  uuid: `message-${i}`,
  session_id: 'perf-0',
  parent_tool_use_id: null,
  provider: 'codex',
  timestamp: new Date(1_700_000_000_000 + i * 1000).toISOString(),
  message: {
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: [{ type: 'text', text: `Fixture turn ${i}\n\n${'Readable transcript content. '.repeat(20)}` }],
  },
}))
if (contentKind === 'mixed') {
  for (let i = 0; i < messageCount; i++) {
    const message = messages[i]
    if (i % 4 === 1) {
      message.message.content.push({ type: 'tool_use', id: `tool-${i}`, name: 'Bash', input: { command: `cat fixture-${i}.txt` } })
    } else if (i % 4 === 2) {
      message.message.content = [
        { type: 'tool_result', tool_use_id: `tool-${i - 1}`, content: `Fixture output ${i}\n${'tool output line\n'.repeat(toolLines)}` },
      ]
    } else if (i % 4 === 3) {
      message.message.content = [
        {
          type: 'text',
          text: `Fixture turn ${i}\n\n## Result\n\n- First finding\n- Second finding\n\n\`\`\`typescript\n${'const result = calculate(input)\n'.repeat(20)}\`\`\`\n\nCompleted the analysis.`,
        },
      ]
    }
  }
}
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE })
async function run() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' })
  const apiRequests = new Set()
  const inspections = []
  let catalog
  let evicted = false
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    apiRequests.add(url.pathname)
    let data = null
    if (url.pathname === '/api/plugins/inspection') {
      const request = route.request()
      const { app, fields, sessionsToken } = request.postDataJSON()
      if (app) catalog = app.sessions
      else assert.equal(sessionsToken, 'fixture-token')
      inspections.push({ bytes: request.postDataBuffer().length, count: catalog.length, selected: (app ?? fields).selectedKey, compact: !app })
      if (!app && !evicted && process.env.WEB_PERF_EVICT === '1') {
        evicted = true
        return route.fulfill({ status: 409, json: { retry: true } })
      }
      data = { diagnostics: [], sessionsToken: 'fixture-token' }
    } else if (url.pathname === '/api/provider') data = { provider: 'codex', providerInstanceId: 'codex', instances: [] }
    else if (url.pathname === '/api/sessions') data = { sessions }
    else if (url.pathname.endsWith('/messages')) {
      const limit = Number(url.searchParams.get('limit') ?? messageCount)
      const offset = url.searchParams.has('offset')
        ? Number(url.searchParams.get('offset'))
        : url.searchParams.get('tail') === '1'
          ? Math.max(0, messageCount - limit)
          : 0
      const id = url.pathname.split('/')[3]
      data = {
        messages: messages.slice(offset, offset + limit).map((message) =>
          id === 'perf-0'
            ? message
            : {
                ...message,
                uuid: `${id}:${message.uuid}`,
                session_id: id,
              },
        ),
        offset,
        total: messageCount,
      }
    } else if (/^\/api\/sessions\/perf-\d+$/.test(url.pathname)) data = { info: sessions[Number(url.pathname.split('-').at(-1))] }
    if (!data) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) })
  })
  const page = await context.newPage()
  await page.addInitScript(() => {
    window.__webPerfLongTasks = []
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__webPerfLongTasks.push({ start: entry.startTime, duration: entry.duration })
    }).observe({ type: 'longtask', buffered: true })
  })
  if (process.env.WEB_PERF_STICKY === '1') {
    await page.addInitScript(() => localStorage.setItem('brumby:stickyHeaders', 'true'))
  }
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const settle = () => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const report = async (workload, started) => {
    await settle()
    console.log(
      JSON.stringify({
        workload,
        contentKind,
        messages: messageCount,
        durationMs: performance.now() - started,
        mountedTranscriptRows: await page.locator('[data-timeline-key]').count(),
        longTasks: await page.evaluate(() => window.__webPerfLongTasks),
      }),
    )
    await page.evaluate(() => {
      window.__webPerfLongTasks = []
    })
  }
  const start = performance.now()
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  await page.locator('[data-session-key="codex:perf-0"]').waitFor({ timeout: 30_000 })
  const readyMs = performance.now() - start
  console.log(
    JSON.stringify({
      workload: 'browser-sidebar-ready',
      contentKind,
      sessions: size,
      readyMs,
      domNodes: await page.locator('*').count(),
      mountedSessionRows: await page.locator('[data-session-key]').count(),
      longTasks: await page.evaluate(() => window.__webPerfLongTasks),
      errors,
      apiRequests: [...apiRequests],
    }),
  )
  if (process.env.WEB_PERF_PLUGINS === '1') {
    // Time in the page, independent of Playwright locator retry delays.
    await page.waitForTimeout(600)
    const openMs = await page.evaluate(async () => {
      const button = document.querySelector('[aria-label="Open command palette"]')
      const start = performance.now()
      button.click()
      while (!document.querySelector('[role="dialog"][aria-label="Command palette"] input')) {
        if (performance.now() - start > 5000) throw new Error('Palette did not open')
        await new Promise(requestAnimationFrame)
      }
      await new Promise(requestAnimationFrame)
      return performance.now() - start
    })
    const dialog = page.getByRole('dialog', { name: 'Command palette' })
    await dialog.locator('input').fill('Plugins')
    const managerMs = await dialog
      .getByText('Plugins', { exact: true })
      .first()
      .evaluate(async (button) => {
        const start = performance.now()
        button.click()
        while (!document.querySelector('[data-plugin-manager] input')) {
          if (performance.now() - start > 5000) throw new Error('Plugin manager did not open')
          await new Promise(requestAnimationFrame)
        }
        await new Promise(requestAnimationFrame)
        return performance.now() - start
      })
    const manager = page.getByRole('dialog', { name: 'Plugins', exact: true })
    const input = manager.getByRole('searchbox', { name: 'Search plugins' })
    await input.waitFor({ timeout: 5000 })
    const rows = manager.locator('[data-plugin-row]')
    const plugins = await rows.count()
    assert.ok(plugins > 1)
    const filterMs = []
    for (const value of ['toggle activity island', '', 'never-a-plugin', '']) {
      const t = performance.now()
      await input.fill(value)
      await settle()
      assert.equal(await rows.count(), value === '' ? plugins : value === 'never-a-plugin' ? 0 : 1)
      filterMs.push(performance.now() - t)
    }
    await page.keyboard.press('Escape')
    await manager.waitFor({ state: 'detached' })
    await page.locator('[data-session-key="codex:perf-0"]').click()
    await page.locator(`[data-message-id="message-${messageCount - 1}"]`).waitFor()
    await page.waitForTimeout(650)
    assert.ok(inspections.some((item) => item.selected === 'codex:perf-0' && item.count === Math.min(size, 2000)))
    assert.ok(inspections.every((item) => item.count <= 2000))
    if (process.env.WEB_PERF_EVICT === '1') {
      const missed = inspections.findIndex((item) => item.compact)
      assert.ok(evicted && missed >= 0 && inspections[missed + 1]?.compact === false)
    }
    if (process.env.WEB_PERF_HEARTBEAT === '1') {
      const before = inspections.length
      await page.waitForTimeout(12_000)
      assert.ok(inspections.slice(before).some((item) => item.compact && item.selected === 'codex:perf-0'))
    }
    console.log(JSON.stringify({ workload: 'browser-plugins', sessions: size, plugins, openMs, managerMs, filterMs, inspections }))
    assert.deepEqual(errors, [])
    return
  }
  const search = page.getByPlaceholder('Search sessions…')
  const searchStarted = performance.now()
  await search.fill('Performance session 0')
  await page.waitForFunction(() => document.querySelectorAll('[data-session-key]').length === 1)
  console.log(
    JSON.stringify({
      workload: 'browser-sidebar-filter',
      contentKind,
      sessions: size,
      durationMs: performance.now() - searchStarted,
      mountedSessionRows: await page.locator('[data-session-key]').count(),
    }),
  )
  assert.equal(await page.locator('[data-session-key="codex:perf-0"]').count(), 1)
  // The sidebar filter is independent of transcript search; clear it before
  // opening so the selected session's transcript controls can mount.
  const clearStarted = performance.now()
  await search.fill('')
  await page.waitForFunction(() => document.querySelectorAll('[data-session-key]').length >= 2)
  if (process.env.WEB_PERF_SIDEBAR === '1') {
    assert.ok(size >= 6, 'sidebar workload requires at least six sessions')
    const rail = page.locator('[data-slot="sidebar-content"]').first()
    const row = (i) => page.locator(`[data-session-key="codex:perf-${i}"]`)
    const reportRail = async (workload, started) => {
      await settle()
      console.log(
        JSON.stringify({
          workload,
          sessions: size,
          durationMs: performance.now() - started,
          mounted: await rail.locator('[data-session-key]').count(),
          nodes: await rail.locator('*').count(),
        }),
      )
    }
    await reportRail('sidebar-clear', clearStarted)
    const checkWindow = async () => {
      const { count, visible } = await rail.evaluate((el) => {
        const bounds = el.getBoundingClientRect()
        const rows = [...el.querySelectorAll('[data-session-key]')]
        return {
          count: rows.length,
          visible: rows.some((row) => {
            const rect = row.getBoundingClientRect()
            return rect.bottom > bounds.top && rect.top < bounds.bottom
          }),
        }
      })
      assert.ok(visible, 'sidebar should show sessions at the current scroll position')
      if (size >= 500) assert.ok(count < 200, `sidebar mounted ${count} rows`)
    }
    for (const mode of ['project', 'time']) {
      if (mode === 'time') {
        const started = performance.now()
        await page.getByLabel('More filters', { exact: true }).click()
        await page.getByLabel('Sort sessions', { exact: true }).selectOption('time')
        await page.keyboard.press('Escape')
        await reportRail('sidebar-time-sort', started)
      }
      for (const index of [size - 1, 0]) {
        const started = performance.now()
        await rail.evaluate((el, bottom) => {
          el.scrollTop = bottom ? el.scrollHeight : 0
        }, index !== 0)
        await row(index).waitFor({ timeout: 5000 })
        await reportRail(`sidebar-${mode}-jump-${index}`, started)
        await checkWindow()
      }
      for (const index of [0, 1, 0]) {
        const started = performance.now()
        await row(index).click()
        const prefix = index === 0 ? '' : `perf-${index}:`
        await page.locator(`[data-message-id="${prefix}message-${messageCount - 1}"]`).waitFor()
        await reportRail(`sidebar-${mode}-open-${index}`, started)
      }
    }
    await page.getByRole('checkbox', { name: 'Compact', exact: true }).check()
    await settle()
    for (const fraction of [0.25, 0.5, 0.75, 0]) {
      await rail.evaluate((el, fraction) => {
        el.scrollTop = fraction * (el.scrollHeight - el.clientHeight)
      }, fraction)
      await settle()
      await settle()
      await checkWindow()
    }
    const paletteStarted = performance.now()
    await page.getByLabel('Open command palette', { exact: true }).click()
    const query = page.getByPlaceholder('Search messages, sessions, projects, commands, or providers...')
    await query.waitFor()
    await reportRail('palette-open', paletteStarted)
    const dialog = page.getByRole('dialog', { name: 'Command palette' })
    const samplesMs = []
    for (const offset of [1, 2, 3, 4, 5, 1]) {
      const label = `Performance session ${size - offset}`
      const started = performance.now()
      await query.fill(label)
      await dialog.getByText(label, { exact: true }).waitFor({ timeout: 5000 })
      samplesMs.push(performance.now() - started)
    }
    console.log(JSON.stringify({ workload: 'palette-search', sessions: size, samplesMs }))
    await dialog.getByText(`Performance session ${size - 1}`, { exact: true }).click()
    await page.waitForTimeout(250)
    await page.waitForFunction(
      (key) => {
        const row = document.querySelector(`[data-session-key="${key}"].brumby-selected`)
        const bounds = row?.closest('[data-slot="sidebar-content"]')?.getBoundingClientRect()
        return bounds && row.getBoundingClientRect().top < bounds.bottom && row.getBoundingClientRect().bottom > bounds.top
      },
      `codex:perf-${size - 1}`,
      { timeout: 6000 },
    )
    await search.fill(`Performance session ${size - 1}`)
    await page.waitForFunction(() => document.querySelectorAll('[data-session-key]').length === 1)
    await row(size - 1).waitFor()
    assert.equal(await rail.locator('[data-session-key]').count(), 1)
    assert.deepEqual(errors, [])
    return
  }
  await page.evaluate(() => {
    window.__webPerfLongTasks = []
  })
  const profiler = process.env.WEB_PERF_PROFILE ? await context.newCDPSession(page) : null
  if (profiler) {
    await profiler.send('Profiler.enable')
    await profiler.send('Profiler.start')
  }
  const openStarted = performance.now()
  await page.locator('[data-session-key="codex:perf-0"]').click()
  await page.locator(`[data-message-id="message-${messageCount - 1}"]`).waitFor({ timeout: 30_000 })
  if (profiler) {
    const { profile } = await profiler.send('Profiler.stop')
    writeFileSync(process.env.WEB_PERF_PROFILE, JSON.stringify(profile))
    await profiler.detach()
  }
  console.log(
    JSON.stringify({
      workload: 'browser-transcript-open',
      contentKind,
      messages: messageCount,
      durationMs: performance.now() - openStarted,
      mountedTranscriptRows: await page.locator('[data-timeline-key]').count(),
      domNodes: await page.locator('*').count(),
      longTasks: await page.evaluate(() => window.__webPerfLongTasks),
      errors,
    }),
  )
  await page.evaluate(() => {
    window.__webPerfLongTasks = []
  })
  const composer = page.getByRole('textbox', { name: 'Message', exact: true })
  await composer.fill('')
  await composer.focus()
  const typingSamples = []
  for (const key of 'performance') {
    const started = performance.now()
    await page.keyboard.type(key)
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    typingSamples.push(performance.now() - started)
  }
  assert.equal(await composer.innerText(), 'performance')
  console.log(
    JSON.stringify({
      workload: 'browser-composer-type-two-frames',
      contentKind,
      messages: messageCount,
      samplesMs: typingSamples,
      longTasks: await page.evaluate(() => window.__webPerfLongTasks),
    }),
  )
  await page.evaluate(() => {
    window.__webPerfLongTasks = []
  })
  await page.getByRole('button', { name: 'Search and filter this transcript' }).click()
  const transcriptSearch = page.getByPlaceholder('Search turns, tools, paths, commands…')
  const searchTurn = `Fixture turn ${messageCount - 1}`
  let started = performance.now()
  await transcriptSearch.fill(searchTurn)
  await page.waitForFunction(() => document.querySelectorAll('[data-timeline-key]').length === 1)
  assert.equal(await page.locator(`[data-message-id="message-${messageCount - 1}"]`).count(), 1)
  await report('browser-transcript-search', started)
  started = performance.now()
  await transcriptSearch.fill('')
  await page.waitForFunction(() => document.querySelectorAll('[data-timeline-key]').length > 1)
  await report('browser-transcript-search-clear', started)
  const metrics = await context.newCDPSession(page)
  await metrics.send('Performance.enable')
  async function cpuMs() {
    const { metrics: samples } = await metrics.send('Performance.getMetrics')
    const task = samples.find((sample) => sample.name === 'TaskDuration')
    assert.ok(task, 'Chromium reports main-thread task duration')
    return task.value * 1000
  }
  for (const mode of ['STREAM', 'AGENTS', 'CONT', 'FULL']) {
    started = performance.now()
    await page.getByRole('button', { name: 'More actions', exact: true }).click()
    await page.getByRole('button', { name: 'View settings…' }).click()
    await page
      .getByRole('button', { name: new RegExp('^' + mode, 'i') })
      .last()
      .click()
    await page.locator('[data-timeline-key]').first().waitFor()
    await report(`browser-mode-${mode.toLowerCase()}`, started)
    const viewport = page.locator('.brumby-timeline-scroll')
    await page.waitForFunction(() => {
      const node = document.querySelector('.brumby-timeline-scroll')
      return node && node.scrollHeight > node.clientHeight
    })
    const scroller = await viewport.evaluate((node) => {
      node.dataset.perfScroll = 'true'
      node.scrollTop = node.scrollHeight
      const rect = node.getBoundingClientRect()
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, top: node.scrollTop }
    })
    await page.mouse.move(scroller.x, scroller.y)
    await page.waitForTimeout(300)
    await page.evaluate(() => {
      window.__webPerfFrames = []
      window.__webPerfSampling = true
      const node = document.querySelector('[data-perf-scroll]')
      window.__emptyFrames = 0
      window.__samples = 0
      let lastTop = node.scrollTop
      let previous
      const sample = (time) => {
        if (previous !== undefined) window.__webPerfFrames.push(time - previous)
        previous = time
        // A skeleton-only viewport can hit 60fps without displaying any messages.
        if (node.scrollTop !== lastTop) {
          lastTop = node.scrollTop
          window.__samples++
          const viewport = node.getBoundingClientRect()
          const readable = Array.from(node.querySelectorAll('[data-timeline-key]')).some((row) => {
            const rect = row.getBoundingClientRect()
            return rect.bottom > viewport.top && rect.top < viewport.bottom && row.textContent.includes('Fixture')
          })
          if (!readable) window.__emptyFrames++
        }
        if (window.__webPerfSampling) requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
    const cpuStart = await cpuMs()
    for (let scroll = 0; scroll < Number(process.env.WEB_PERF_SCROLL_STEPS ?? 24); scroll++) {
      await page.mouse.wheel(0, -700)
      await settle()
    }
    await page.waitForFunction(
      () => {
        const viewport = document.querySelector('[data-perf-scroll]').getBoundingClientRect()
        return [...document.querySelectorAll('[data-timeline-key]')].some((row) => {
          const rect = row.getBoundingClientRect()
          return rect.bottom > viewport.top && rect.top < viewport.bottom && row.textContent.includes('Fixture')
        })
      },
      undefined,
      { timeout: 10_000 },
    )
    const taskMs = (await cpuMs()) - cpuStart
    const scrollMetrics = await page.evaluate(() => {
      window.__webPerfSampling = false
      const node = document.querySelector('[data-perf-scroll]')
      const top = node.scrollTop
      delete node.dataset.perfScroll
      return {
        top,
        movingFrames: window.__samples,
        emptyFrames: window.__emptyFrames,
        distanceFromBottom: node.scrollHeight - node.clientHeight - top,
        framesMs: window.__webPerfFrames,
        longTasks: window.__webPerfLongTasks,
      }
    })
    // Measured row heights can increase absolute scrollTop while preserving
    // the reading anchor; upward input must leave the tail, not decrease an
    // absolute coordinate whose estimates are still settling.
    assert.ok(scrollMetrics.distanceFromBottom > 100, `${mode}: wheel input must leave the transcript tail (${JSON.stringify(scrollMetrics)})`)
    console.log(
      JSON.stringify({
        workload: `browser-scroll-${mode.toLowerCase()}`,
        contentKind,
        messages: messageCount,
        taskMs,
        ...scrollMetrics,
        historyTicks: await page.locator('.brumby-stream-history-tick').count(),
        mountedTranscriptRows: await page.locator('[data-timeline-key]').count(),
      }),
    )
    assert.ok(
      scrollMetrics.movingFrames > 0 && scrollMetrics.emptyFrames < scrollMetrics.movingFrames / 2,
      `${mode}: most moving frames should display messages`,
    )
    if (mode === 'STREAM' && process.env.WEB_PERF_MEMORY === '1') {
      await metrics.send('HeapProfiler.collectGarbage')
      const { usedSize } = await metrics.send('Runtime.getHeapUsage')
      const dom = await metrics.send('Memory.getDOMCounters')
      console.log(JSON.stringify({ workload: 'browser-stream-memory', usedSize, ...dom }))
    }
    if (mode === 'STREAM' && process.env.WEB_PERF_HISTORY === '1') {
      const ticks = page.locator('.brumby-stream-history-tick')
      assert.ok((await ticks.count()) <= 120)
      await ticks.first().focus()
      await page.keyboard.press('ArrowDown')
      await page.locator('[data-history-index="1"]:focus').waitFor()
      await page.keyboard.press('End')
      await ticks.last().evaluate((node) => {
        if (node !== document.activeElement) throw new Error('End missed tail')
      })
      await page.keyboard.press('Home')
      await page.locator('[data-history-index="0"]:focus').waitFor()
      await page.keyboard.press('Enter')
      await page.locator('[data-message-id="message-0"]').waitFor()
      await page.keyboard.press('End')
      await page.keyboard.press('Enter')
      await page.locator(`[data-message-id="message-${messageCount - 1}"]`).waitFor()
      await page.keyboard.press('Tab')
    }
    if (process.env.WEB_PERF_JUMPS === '1') {
      for (const fraction of [0, 0.5, 1]) {
        await viewport.evaluate((node, fraction) => {
          node.scrollTop = fraction * (node.scrollHeight - node.clientHeight)
        }, fraction)
        await page.waitForTimeout(300)
        const visible = await viewport.evaluate((node) => {
          const bounds = node.getBoundingClientRect()
          return Array.from(node.querySelectorAll('[data-timeline-key]'))
            .filter((row) => {
              const rect = row.getBoundingClientRect()
              return rect.bottom > bounds.top && rect.top < bounds.bottom && row.textContent.includes('Fixture')
            })
            .map((row) => row.dataset.messageId)
        })
        assert.ok(visible.length, `${mode}: no messages visible after jump to ${fraction}`)
        if (fraction === 1) assert.ok(visible.includes(`message-${messageCount - 1}`), `${mode}: jump missed the tail`)
        if (process.env.WEB_PERF_STICKY === '1') {
          assert.equal(await page.locator('[title="Jump to this prompt"]').count(), fraction === 0 ? 0 : 1)
        }
      }
    }
    await page.evaluate(() => {
      window.__webPerfLongTasks = []
    })
  }
  await metrics.detach()
  if (process.env.WEB_PERF_MEMORY === '1') {
    assert.ok(size >= 2, 'memory workload requires two sessions')
    const cdp = await context.newCDPSession(page)
    const snapshots = []
    for (let cycle = 0; cycle < 12; cycle++) {
      const id = `perf-${(cycle + 1) % 2}`
      await search.fill(`Performance session ${(cycle + 1) % 2}`)
      await page.locator(`[data-session-key="codex:${id}"]`).click()
      const uuid = `${id === 'perf-0' ? '' : `${id}:`}message-${messageCount - 1}`
      await page.locator(`[data-message-id="${uuid}"]`).waitFor()
      await settle()
      await cdp.send('HeapProfiler.collectGarbage')
      const heap = await cdp.send('Runtime.getHeapUsage')
      const dom = await cdp.send('Memory.getDOMCounters')
      snapshots.push({ cycle, id, usedBytes: heap.usedSize, ...dom })
    }
    console.log(JSON.stringify({ workload: 'browser-session-switch-retained-memory', contentKind, messages: messageCount, snapshots }))
    await cdp.detach()
  }
  assert.deepEqual(errors, [])
}

try {
  await run()
} finally {
  await browser.close()
}
