import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { NextRequest } from 'next/server'
import { EMPTY_MOD_APP } from '../lib/plugins/modApp'

const temp = mkdtempSync(path.join(tmpdir(), 'web-inspection-perf-'))
process.env.AGENT_VIEWER_INSPECTION_DIR = temp
process.env.AGENT_VIEWER_PLUGINS_DIR = path.join(temp, 'mods')
process.env.AGENT_VIEWER_PLUGIN_SETTINGS = path.join(temp, 'settings.json')
try {
  const { POST } = await import('../app/api/plugins/inspection/route')
  const sessions = Array.from({ length: 2000 }, (_, i) => ({
    key: 'codex:' + i, title: 'Performance session ' + i, cwd: '/tmp/demo', activity: 'idle',
    target: { provider: 'codex', providerInstanceId: 'test', sessionId: String(i) },
  }))
  for (const compact of [false, true]) {
    let sessionsToken
    const times = []
    let bytes = 0
    for (let revision = 1; revision <= 35; revision++) {
      const fields = { ...EMPTY_MOD_APP, instanceId: 'web-perf-' + compact, selectedKey: sessions[revision].key, sessions: undefined }
      const body = JSON.stringify(compact && sessionsToken ? { revision, fields, sessionsToken } : { revision, app: { ...fields, sessions } })
      const start = performance.now()
      const response = await POST(new NextRequest('http://localhost/api/plugins/inspection', { method: 'POST', body }))
      assert.equal(response.status, 200)
      sessionsToken = (await response.json()).sessionsToken
      if (revision > 5) times.push(performance.now() - start)
      bytes = Buffer.byteLength(body)
    }
    times.sort((a, b) => a - b)
    console.log({ compact, bytes, medianMs: times[15], p95Ms: times[28] })
    if (!sessionsToken) break
  }
} finally { rmSync(temp, { recursive: true, force: true }) }
