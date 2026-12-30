// The Advisor, hermetic: a fake model, a temporary directory, no session store and no repository.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DEFAULT_ADVISOR_CONFIG, normalizeAdvisorConfig, readAdvisorConfig, updateAdvisorConfig, type AdvisorConfig } from '../lib/advisor/config'
import { buildAdvisorPrompt, fitConversation, neutralize, transcriptLines } from '../lib/advisor/context'
import { AdvisorBudget, FollowUpStore, LoopDetector, advisorSkipReason, redactSecrets } from '../lib/advisor/policy'
import { createAdvisorService, readAdvisorLedger, type AdvisorDeps } from '../lib/advisor/service'
import { defaultAdvisorFor } from '../lib/advisor/advisorCall'
import { PLUGIN_TOOL_MAX_TIMEOUT_MS, PLUGIN_TOOL_TIMEOUT_MS, pluginToolTimeoutMs, validatePluginToolSpecs } from '../lib/plugins/pluginTools'
import { manifest } from '../plugins/advisor/manifest'
import { advisorHistory, advisorStats } from '../lib/advisor/panel'
import { addProposal, cleanReason, listProposals, proposalChange, takeProposal, PROPOSAL_LIMIT, PROPOSAL_TTL_MS } from '../lib/advisor/proposals'
import { claimsDone, currentTurn, detectGate, trailingFailures, turnConsultedAdvisor, loopReason } from '../lib/advisor/gates'
import { advisorSettingRows } from '../lib/advisor/settingsModel'
import { requiredScopeFor } from '../lib/routeScopes'
import type { SessionMessage } from '../lib/types'

const signal = new AbortController().signal
const pass = (name: string) => console.log(`ok  ${name}`)
const dir = await mkdtemp(path.join(tmpdir(), 'advisor-smoke-'))

try {
  // ── config ──────────────────────────────────────────────────────────────────────────────────────────────────
  assert.deepEqual(normalizeAdvisorConfig(undefined), DEFAULT_ADVISOR_CONFIG)
  const hostile = normalizeAdvisorConfig({
    contextMaxChars: -5,
    gitContext: 'everything',
    redactSecrets: 'no',
    loopThreshold: 1,
    maxCallsPerSession: 'many',
    executorWhitelist: ['claude/opus', 'not a ref', 7],
    toolPolicies: { bash: 'summary', rm: 'bogus' },
    extra: 1,
    advisor: { provider: '' },
  })
  assert.equal(hostile.contextMaxChars, DEFAULT_ADVISOR_CONFIG.contextMaxChars)
  assert.equal(hostile.gitContext, 'summary')
  assert.equal(hostile.redactSecrets, true, 'a malformed flag reads as the safe default')
  assert.equal(hostile.loopThreshold, 3)
  assert.equal(hostile.maxCallsPerSession, 5)
  assert.deepEqual(hostile.executorWhitelist, ['claude/opus'])
  assert.deepEqual(hostile.toolPolicies, { bash: 'summary' })
  assert.equal(hostile.advisor, null)
  assert.equal('extra' in hostile, false)
  assert.equal(normalizeAdvisorConfig({ maxCallsPerSession: null }).maxCallsPerSession, null, 'null is unlimited')
  const written = await updateAdvisorConfig({ contextMaxChars: 1234, advisor: { provider: 'codex', model: 'm' }, bogus: true }, dir)
  assert.equal(written.contextMaxChars, 1234)
  assert.equal(written.advisor?.provider, 'codex')
  assert.equal((await stat(path.join(dir, 'advisor.json'))).mode & 0o777, 0o600, 'settings are private')
  assert.equal((await updateAdvisorConfig({ contextMaxChars: null }, dir)).contextMaxChars, DEFAULT_ADVISOR_CONFIG.contextMaxChars, 'null restores the default')
  assert.equal((await readAdvisorConfig(dir)).advisor?.provider, 'codex', 'an unrelated change keeps the rest')
  const bad = await mkdtemp(path.join(tmpdir(), 'advisor-bad-'))
  await (await import('node:fs/promises')).writeFile(path.join(bad, 'advisor.json'), '{nope')
  await assert.rejects(readAdvisorConfig(bad), /could not be read/)
  await assert.rejects(updateAdvisorConfig({ contextMaxChars: 1 }, bad), /could not be read/)
  assert.equal(await readFile(path.join(bad, 'advisor.json'), 'utf8'), '{nope', 'an unreadable file is never written over')
  await rm(bad, { recursive: true, force: true })
  pass('config')

  // ── policy ──────────────────────────────────────────────────────────────────────────────────────────────────
  const cfg = (patch: Partial<AdvisorConfig> = {}): AdvisorConfig => ({ ...DEFAULT_ADVISOR_CONFIG, ...patch })
  assert.match(advisorSkipReason(cfg(), { provider: 'claude', model: 'm' }, { provider: 'claude', model: 'm' }) ?? '', /same model/)
  assert.equal(advisorSkipReason(cfg({ disableSameModel: false }), { provider: 'claude', model: 'm' }, { provider: 'claude', model: 'm' }), null)
  assert.equal(
    advisorSkipReason(cfg(), { provider: 'claude', model: 'm' }, { provider: 'codex', model: 'm' }),
    null,
    'same model name on another provider is not the same model',
  )
  assert.match(advisorSkipReason(cfg({ executorWhitelist: ['claude/a'] }), { provider: 'claude', model: 'b' }, { provider: 'codex' }) ?? '', /whitelist/)
  assert.match(
    advisorSkipReason(cfg({ executorWhitelist: ['claude/a'] }), null, { provider: 'codex' }) ?? '',
    /whitelist/,
    'an unknown asker is denied when a whitelist exists',
  )
  assert.equal(advisorSkipReason(cfg({ executorWhitelist: ['claude/a'] }), { provider: 'claude', model: 'a' }, { provider: 'codex' }), null)
  const budget = new AdvisorBudget()
  assert(budget.reserve('s', 2))
  assert(budget.reserve('s', 2))
  assert(!budget.reserve('s', 2), 'reserved calls count against the limit')
  budget.release('s')
  assert(budget.reserve('s', 2), 'a released reservation is free again')
  budget.commit('s')
  budget.commit('s')
  assert(!budget.reserve('s', 2))
  assert.equal(budget.remaining('s', 2), 0)
  assert(budget.reserve('s', null), 'null is unlimited')
  let now = 1_000
  const follow = new FollowUpStore(() => now)
  follow.put({ adviceId: 'a', sessionKey: 's', cwd: '/r', prompt: 'p', advice: 'x', chain: 0 })
  assert('entry' in follow.take('a', 's', '/r'))
  assert('error' in follow.take('a', 'other', '/r'))
  assert('error' in follow.take('a', 's', '/elsewhere'))
  follow.put({ adviceId: 'c', sessionKey: 's', cwd: '/r', prompt: 'p', advice: 'x', chain: 3 })
  assert.match((follow.take('c', 's', '/r') as { error: string }).error, /limited/)
  follow.noteOtherToolResult('s')
  follow.noteOtherToolResult('s')
  follow.noteOtherToolResult('s')
  assert('error' in follow.take('a', 's', '/r'), 'three other tool results end a follow-up window')
  follow.put({ adviceId: 'b', sessionKey: 's', cwd: '/r', prompt: 'p', advice: 'x', chain: 0 })
  now += 5 * 60_000 + 1
  assert.match((follow.take('b', 's', '/r') as { error: string }).error, /expired/)
  follow.put({ adviceId: 'd', sessionKey: 's', cwd: '/r', prompt: 'p', advice: 'x', chain: 0 })
  follow.clearSession('s')
  assert('error' in follow.take('d', 's', '/r'), 'a new user turn clears follow-ups')
  const loop = new LoopDetector()
  assert.equal(loop.record('s', 'Bash', { b: 1, a: 2 }), 1)
  assert.equal(loop.record('s', 'Bash', { a: 2, b: 1 }), 2, 'key order does not matter')
  assert.equal(loop.record('s', 'Bash', { a: 2, b: 1 }), 3)
  assert.equal(loop.record('s', 'Read', {}), 1)
  assert.equal(loop.record('s', 'Bash', { a: 2, b: 1 }), 1, 'a different call restarts the run')
  pass('policy')

  // ── redaction ───────────────────────────────────────────────────────────────────────────────────────────────
  const secrets = [
    'sk-abcdefghijklmnopqrstuvwx',
    'ghp_abcdefghijklmnopqrstuvwxyz0123',
    'AKIAABCDEFGHIJKLMNOP',
    'Bearer abcdefghijklmnopqrstuvwxyz',
    'password=hunter2hunter2',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----',
  ]
  for (const secret of secrets) {
    const out = redactSecrets(`before ${secret} after`)
    assert(!out.includes(secret.split('\n')[1] ?? secret.replace(/^(password=|Bearer )/, '')), `redacted: ${secret.slice(0, 12)}`)
  }
  assert.equal(redactSecrets('plain text, no secrets'), 'plain text, no secrets')
  assert.match(redactSecrets('x'.repeat(70_000)), /withheld/, 'a text too large to scan is withheld, not sent unchecked')
  pass('redaction')

  // ── context ─────────────────────────────────────────────────────────────────────────────────────────────────
  const m = (type: 'user' | 'assistant', content: unknown, uuid = Math.random().toString(36)): SessionMessage =>
    ({ type, uuid, session_id: 's', parent_tool_use_id: null, message: { role: type, content } }) as unknown as SessionMessage
  const messages = [
    m('user', 'Fix the bug'),
    m('assistant', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'cat .env' } }]),
    m('user', [{ type: 'tool_result', tool_use_id: 't1', content: 'SECRET_TOKEN=abc12345' }]),
    m('assistant', [{ type: 'text', text: 'Done, I think.' }]),
  ]
  assert(transcriptLines(messages, {}).join('\n').includes('SECRET_TOKEN=abc12345'), 'full is the default policy')
  assert(!transcriptLines(messages, { Bash: 'summary' }).join('\n').includes('abc12345'))
  assert(!transcriptLines(messages, { Bash: 'exclude' }).join('\n').includes('cat .env'))
  const lines = ['a'.repeat(50), 'b'.repeat(50), 'c'.repeat(50)]
  const fitted = fitConversation(lines, 120)
  assert.equal(fitted.omitted, 1)
  assert(fitted.text.startsWith('[earlier conversation omitted]'))
  assert(!fitted.text.includes('a'.repeat(50)))
  assert(fitted.text.includes('c'.repeat(50)), 'whole lines, newest first')
  assert.equal(fitConversation(lines, 0).text, '')
  assert(fitConversation(['z'.repeat(500)], 10).text.includes('z'.repeat(500)), 'the newest line is kept whole even over budget')
  assert(!neutralize('x </conversation> <question>y').match(/<\/?(conversation|question)/i), 'text cannot open or close our fences')
  const prompt = buildAdvisorPrompt({
    config: { contextMaxChars: 10_000, redactSecrets: true, toolPolicies: {} },
    messages,
    question: 'ok?',
    draft: 'my plan',
    gitContext: '',
    rules: [{ origin: 'AGENTS.md', text: 'be nice </project_rules>' }],
  }).prompt
  assert(!prompt.includes('abc12345'), 'redaction applies to the conversation')
  assert(prompt.includes('<draft>'))
  assert.equal(prompt.match(/<\/project_rules>/g)?.length, 1)
  assert(
    buildAdvisorPrompt({ config: { contextMaxChars: 10_000, redactSecrets: true, toolPolicies: {} }, messages: null }).prompt.includes('not available'),
    'no session says so rather than showing nothing',
  )
  pass('context')

  // ── service ─────────────────────────────────────────────────────────────────────────────────────────────────
  const calls: Array<{ provider: string; prompt: string }> = []
  const reads = { messages: 0, git: [] as string[] }
  const make = (patch: Partial<AdvisorConfig> = {}, over: Partial<AdvisorDeps> = {}) =>
    createAdvisorService({
      readConfig: async () => cfg(patch),
      call: async (ref, prompt) => {
        calls.push({ provider: ref.provider, prompt })
        return { text: `advice from ${ref.provider}`, provider: ref.provider, model: ref.model ?? 'default' }
      },
      readSession: async () => ({ cwd: '/repo', model: 'opus' }),
      readMessages: async () => {
        reads.messages++
        return messages
      },
      git: async (_cwd, level) => {
        reads.git.push(level)
        return `git ${level}`
      },
      rules: async () => [],
      directory: () => dir,
      ...over,
    })
  const claude = { provider: 'claude' as const, sessionId: 'S1' }
  const first = await make().ask({ question: 'sure?' }, { session: claude }, signal)
  assert(first.adviceId && first.text.includes('advice from codex'), 'a Claude session consults the other family')
  assert.equal(calls.at(-1)?.provider, 'codex')
  assert(first.text.includes('4 advisor calls left'))
  assert.equal(defaultAdvisorFor('codex').provider, 'claude')
  assert.equal(defaultAdvisorFor(undefined).provider, 'claude')
  const ledger = await readAdvisorLedger(dir)
  assert(ledger.some((entry) => entry.type === 'consultation' && entry.adviceId === first.adviceId))
  assert(!JSON.stringify(ledger).includes('sure?'), 'the ledger holds metadata, never text')

  const skipped = await make({}, { readSession: async () => ({ cwd: '/repo', model: 'm' }) }).ask({}, { session: claude }, signal)
  const sameModel = make({ advisor: { provider: 'claude', model: 'm' } }, { readSession: async () => ({ cwd: '/repo', model: 'm' }) })
  const before = calls.length
  assert.equal((await sameModel.ask({}, { session: claude }, signal)).skipped, true)
  assert.equal(calls.length, before, 'a skip makes no call')
  assert(skipped.adviceId)
  const limited = make({ maxCallsPerSession: 1 })
  assert((await limited.ask({}, { session: claude }, signal)).adviceId)
  assert.equal((await limited.ask({}, { session: claude }, signal)).skipped, true, 'the budget stops the second call')
  const unlimitedSimple = make({ maxCallsPerSession: 1, simpleMode: true })
  assert((await unlimitedSimple.ask({}, { session: claude }, signal)).adviceId)
  assert((await unlimitedSimple.ask({}, { session: claude }, signal)).adviceId, 'simple mode has no budget')

  // a failure costs nothing, and a fallback is one consultation
  let failPrimary = true
  const withFallback = make(
    { maxCallsPerSession: 1, advisor: { provider: 'codex' }, fallback: { provider: 'claude', model: 'fb' } },
    {
      call: async (ref) => {
        if (ref.provider === 'codex' && failPrimary) throw new Error('auth')
        return { text: `by ${ref.provider}`, provider: ref.provider, model: ref.model ?? 'd' }
      },
    },
  )
  const viaFallback = await withFallback.ask({}, { session: claude }, signal)
  assert(viaFallback.text.includes('by claude') && viaFallback.text.includes('claude/fb'), 'the answer names the model that gave it')
  assert.equal((await withFallback.ask({}, { session: claude }, signal)).skipped, true, 'primary failure plus fallback spent one call')
  const bothFail = make(
    { maxCallsPerSession: 1, advisor: { provider: 'codex' }, fallback: { provider: 'claude' } },
    {
      call: async (ref) => {
        throw new Error(`${ref.provider} down`)
      },
    },
  )
  await assert.rejects(bothFail.ask({}, { session: claude }, signal), /codex down.*claude down/)
  failPrimary = false
  await assert.rejects(bothFail.ask({}, { session: claude }, signal), /down/)
  assert.equal(bothFail.budget.remaining('claude:S1', 1), 1, 'a failed consultation releases its reservation')

  // follow-ups reuse the payload, and the agent cannot widen disclosure
  const followCalls: string[] = []
  const svc = make(
    {},
    {
      call: async (ref, prompt) => {
        followCalls.push(prompt)
        return { text: 'advice', provider: ref.provider, model: 'x' }
      },
    },
  )
  reads.messages = 0
  const base = await svc.ask({ question: 'first' }, { session: claude }, signal)
  const again = await svc.ask({ question: 'and also?', followUpTo: base.adviceId }, { session: claude }, signal)
  assert(again.adviceId && again.adviceId !== base.adviceId)
  assert.equal(reads.messages, 1, 'a follow-up does not rebuild the conversation')
  assert(
    followCalls[1]!.startsWith(followCalls[0]!.replace(/<question>[\s\S]*$/, '').slice(0, 200)) &&
      followCalls[1]!.includes('<previous_advice>') &&
      followCalls[1]!.includes('and also?'),
  )
  await assert.rejects(svc.ask({ followUpTo: base.adviceId }, { session: claude }, signal), /needs a question/)
  await assert.rejects(svc.ask({ question: 'x', followUpTo: base.adviceId }, { session: { provider: 'claude', sessionId: 'S2' } }, signal), /another session/)
  reads.git = []
  await make({ gitContext: 'summary' }).ask({ gitContext: 'patch' }, { session: claude }, signal)
  assert.deepEqual(reads.git, ['summary'], "the person's setting is the ceiling")
  reads.git = []
  await make({ gitContext: 'patch' }).ask({ gitContext: 'none' }, { session: claude }, signal)
  assert.deepEqual(reads.git, [], 'the agent may ask for less')
  reads.git = []
  await make({ gitContext: 'none' }).ask({ gitContext: 'patch' }, { session: claude }, signal)
  assert.deepEqual(reads.git, [], 'none stays none')
  // no session (an MCP client): the project and the question only
  reads.messages = 0
  const noSession = await make().ask({ question: 'hi' }, { cwd: '/repo' }, signal)
  assert(noSession.adviceId)
  assert.equal(reads.messages, 0)
  assert(calls.at(-1)!.prompt.includes('not available to this call'))
  await assert.rejects(make().ask({}, {}, signal), /No project directory/)
  // outcomes
  assert.match(await make().recordOutcome(first.adviceId!, true), /logging is off/)
  assert.equal(await make({ outcomeLogging: true }).recordOutcome(first.adviceId!, true, true), 'Recorded.')
  await assert.rejects(make({ outcomeLogging: true }).recordOutcome('nope', true), /No advice/)
  assert((await readAdvisorLedger(dir)).some((entry) => entry.type === 'outcome' && entry.adopted))
  pass('service')

  // ── panel: stats, history, settings rows ───────────────────────────────────────────────────────────────────────────
  const entries = await readAdvisorLedger(dir)
  const stats = advisorStats(entries)
  assert.equal(stats.consultations, entries.filter((entry) => entry.type === 'consultation').length)
  assert.equal(stats.adopted, 1)
  assert.equal(stats.validated.adopted.total, 1)
  assert.equal(stats.validated.adopted.passed, 1)
  assert.deepEqual(
    advisorStats([
      { type: 'consultation', at: 1, adviceId: 'x', session: 's', cwd: '/', trigger: 'tool', advisor: 'a', ms: 1, verdictSound: true },
      { type: 'outcome', at: 2, adviceId: 'x', adopted: true },
      { type: 'outcome', at: 3, adviceId: 'x', adopted: false, validationPassed: false },
    ]).validated,
    { adopted: { passed: 0, total: 0 }, rejected: { passed: 0, total: 1 } },
    'the newest outcome for a piece of advice wins',
  )
  const history = advisorHistory(entries)
  assert(history.length <= 40 && history[0]!.at >= history.at(-1)!.at, 'history is newest first and bounded')
  assert(history.some((item) => item.outcome?.adopted))
  assert(!JSON.stringify(history).includes('sure?'), 'history never carries text')
  const rows = advisorSettingRows(cfg())
  assert.equal(rows.find((row) => row.id === 'advisor')!.value, 'auto')
  const step = (id: string, config: AdvisorConfig, direction: 1 | -1) =>
    advisorSettingRows(config)
      .find((row) => row.id === id)!
      .change(config, direction)
  assert.deepEqual(step('advisor', cfg(), 1), { advisor: { provider: 'claude' } })
  assert.deepEqual(step('advisor', cfg({ advisor: { provider: 'claude' } }), 1), { advisor: { provider: 'codex' } })
  assert.deepEqual(step('advisor', cfg({ advisor: { provider: 'codex' } }), 1), { advisor: { provider: 'pi' } })
  assert.deepEqual(step('advisor', cfg({ advisor: { provider: 'copilot' } }), 1), { advisor: null })
  assert.deepEqual(step('fallback', cfg(), 1), { fallback: { provider: 'claude' } })
  assert.deepEqual(step('fallback', cfg({ fallback: { provider: 'copilot' } }), 1), { fallback: null })
  assert.deepEqual(step('redactSecrets', cfg(), 1), { redactSecrets: false })
  assert.deepEqual(step('maxCallsPerSession', cfg({ maxCallsPerSession: 10 }), 1), { maxCallsPerSession: null })
  assert.deepEqual(step('maxCallsPerSession', cfg({ maxCallsPerSession: null }), 1), { maxCallsPerSession: 1 })
  // every row steps both ways and what it writes survives normalisation
  let walked = cfg()
  for (const row of rows)
    for (const direction of [1, -1] as const)
      walked = normalizeAdvisorConfig({
        ...walked,
        ...advisorSettingRows(walked)
          .find((r) => r.id === row.id)!
          .change(walked, direction),
      })
  assert.equal(requiredScopeFor('POST', '/api/advisor'), 'write')
  assert.equal(requiredScopeFor('GET', '/api/advisor'), 'read')
  assert(manifest.surfaces.some((surface) => surface.id === 'advisor') && manifest.commands.some((command) => command.opens === 'advisor'))
  pass('panel')

  // ── gates and loops ────────────────────────────────────────────────────────────────────────────────────────────────
  {
    let n = 0
    const msg = (type: 'user' | 'assistant', content: unknown) =>
      ({ type, uuid: `m${++n}`, session_id: 's', message: { role: type, content }, parent_tool_use_id: null }) as never
    const use = (name: string, input: unknown = {}) => msg('assistant', [{ type: 'tool_use', id: `t${n}`, name, input }])
    const result = (is_error: boolean) => msg('user', [{ type: 'tool_result', tool_use_id: 't', content: 'x', is_error }])
    const gates = { planGate: true, failureGate: true, completionGate: true }
    const prompt = msg('user', 'do the thing')
    assert.equal(detectGate([prompt, msg('assistant', 'All done, the implementation is complete.')], gates)?.trigger, 'completion')
    assert.equal(detectGate([prompt, msg('assistant', 'All done. Want me to also add tests?')], gates), null, 'a question is not a completion claim')
    assert.equal(
      detectGate([prompt, msg('assistant', 'All done, the implementation is complete.')], { ...gates, completionGate: false }),
      null,
      'a gate that is off never fires',
    )
    assert.equal(detectGate([prompt, use('ExitPlanMode')], gates)?.trigger, 'plan')
    const failing = [prompt, use('Bash'), result(true), use('Bash'), result(true), use('Bash'), result(true)]
    assert.equal(trailingFailures(currentTurn(failing)), 3)
    assert.equal(detectGate(failing, gates)?.trigger, 'failure')
    assert.equal(
      detectGate([prompt, use('Bash'), result(true), use('Bash'), result(true), use('Bash'), result(false), use('Bash'), result(true)], gates),
      null,
      'a success breaks the streak',
    )
    assert.equal(
      detectGate([msg('user', 'earlier'), ...failing, msg('user', 'next prompt'), msg('assistant', 'looking')], gates),
      null,
      'only the current turn counts',
    )
    assert.equal(turnConsultedAdvisor([use('mcp__brumby__advisor_ask')]), true)
    assert.equal(turnConsultedAdvisor([use('Bash', { command: 'brumby advisor ask --question x' })]), true)
    assert.equal(
      detectGate([prompt, use('mcp__brumby__advisor_ask'), msg('assistant', 'All done, the implementation is complete.')], gates),
      null,
      'a turn that already consulted is not consulted again',
    )
    assert(claimsDone('The fix is now complete.') && !claimsDone('I fixed the first part; next I will do the rest'))

    // service: loop gate holds once per streak (advise) or every repeat (block); asking resets; a gate fires once and never inside a follow-up
    const loopService = (config: Partial<AdvisorConfig>) => createAdvisorService({ readConfig: async () => cfg(config), directory: () => dir })
    const advise = loopService({ loopGate: true, loopThreshold: 3 })
    const call = (service: typeof advise, input: unknown = { command: 'npm test' }) => service.checkLoop('claude:L', 'Bash', input)
    assert.deepEqual(
      [await call(advise), await call(advise), (await call(advise))?.includes('3 times'), await call(advise), await call(advise, { command: 'other' })],
      [null, null, true, null, null],
      'advise mode holds only the threshold call',
    )
    const block = loopService({ loopGate: true, loopThreshold: 2, blockOnLoop: true })
    assert.deepEqual([await call(block), !!(await call(block)), !!(await call(block))], [null, true, true], 'block mode holds every repeat')
    await call(block, { command: 'x' })
    await call(block, { command: 'x' })
    block.loops.reset('claude:L')
    assert.equal(await call(block, { command: 'x' }), null, 'a reset restarts the streak')
    assert.equal(await call(loopService({ loopGate: false })), null)
    assert.equal(await call(loopService({ loopGate: true, loopThreshold: 2, simpleMode: true })), null)
    assert(loopReason('Bash', 3, true).includes('advisor') && !loopReason('Bash', 3, true).includes('retry the same call'))
    const resetting = make({ loopGate: true, loopThreshold: 2, blockOnLoop: true })
    await resetting.checkLoop('claude:S1', 'Bash', { c: 1 })
    assert(await resetting.checkLoop('claude:S1', 'Bash', { c: 1 }), 'held at the threshold')
    await resetting.ask({ question: 'stuck?' }, { session: claude }, signal, 'loop')
    assert.equal(await resetting.checkLoop('claude:S1', 'Bash', { c: 1 }), null, 'consulting the advisor ends the loop')
    const gated = loopService({ completionGate: true })
    const done = [prompt, msg('assistant', 'All done, the implementation is complete.')]
    assert((await gated.pendingGate(async () => done, 1)) === null, 'never inside a plugin follow-up')
    assert((await gated.pendingGate(async () => done, 0))?.trigger === 'completion')
    assert.equal(await gated.pendingGate(async () => done, 0), null, 'a trigger fires once')
    assert.equal(await loopService({ completionGate: true, simpleMode: true }).pendingGate(async () => done, 0), null)
  }
  pass('gates')

  // ── CLI advisors (Pi, Copilot): stdin not argv, empty cwd, no tools, own sessions removed, missing CLI is "unavailable" ──
  {
    const { mkdtemp, writeFile, chmod, mkdir, readFile, readdir } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const path = await import('node:path')
    const { removeCopilotSessionsIn } = await import('../lib/advisor/cliOneShot')
    const { callAdvisorModel, AdvisorUnavailableError } = await import('../lib/advisor/advisorCall')
    const bin = await mkdtemp(path.join(tmpdir(), 'advisor-bin-')),
      log = path.join(bin, 'log.json')
    const fake = (name: string) =>
      `#!/usr/bin/env bash\nprompt=$(cat)\nnode -e 'require("fs").writeFileSync(process.argv[1], JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), prompt: process.argv[1] && require("fs").readFileSync(0, "utf8") }))' ${path.join(bin, name + '.log')} "$@" </dev/null\nnode -e 'const fs=require("fs");fs.writeFileSync(process.argv[1], JSON.stringify({argv:process.argv.slice(2),cwd:process.cwd()}))' ${path.join(bin, name + '.log')} "$@"\necho "fake ${name} advice for: $(echo "$prompt" | head -c 30)"\n`
    for (const name of ['pi', 'copilot']) {
      await writeFile(path.join(bin, name), fake(name))
      await chmod(path.join(bin, name), 0o755)
    }
    const oldPath = process.env.PATH
    process.env.PATH = `${bin}:${oldPath}`
    try {
      for (const provider of ['pi', 'copilot']) {
        const answer = await callAdvisorModel({ provider, model: 'm1', ...(provider === 'pi' ? { effort: 'high' } : {}) }, 'TRANSCRIPT SECRET-ISH TEXT', signal)
        assert(answer.text.includes('fake') && answer.text.includes('TRANSCRIPT'), `${provider}: the prompt reaches the CLI on stdin`)
        const seen = JSON.parse(await readFile(path.join(bin, `${provider}.log`), 'utf8')) as { argv: string[]; cwd: string }
        assert(!seen.argv.join(' ').includes('TRANSCRIPT'), `${provider}: the prompt is never on argv`)
        assert(seen.cwd.includes('brumby-advisor-') && seen.cwd !== process.cwd(), `${provider}: runs in a scratch directory`)
        assert(seen.argv.includes('m1'), `${provider}: the chosen model is passed`)
        if (provider === 'pi')
          assert(
            seen.argv.includes('--no-tools') && seen.argv.includes('--no-session') && seen.argv.includes('high'),
            'pi: no tools, no session, effort as thinking',
          )
        else
          assert(
            ['shell', 'write', 'url'].every((tool) => seen.argv.includes(tool)) && seen.argv.includes('--deny-tool'),
            'copilot: shell, write and url are denied',
          )
        await readdir(seen.cwd).then(
          () => assert.fail('the scratch directory is removed afterwards'),
          () => {},
        )
      }
    } finally {
      process.env.PATH = oldPath
    }
    process.env.PATH = '/nonexistent'
    try {
      await assert.rejects(callAdvisorModel({ provider: 'pi' }, 'x', signal), AdvisorUnavailableError)
    } finally {
      process.env.PATH = oldPath
    }
    await assert.rejects(callAdvisorModel({ provider: 'opencode' }, 'x', signal), AdvisorUnavailableError)
    // Copilot's own record of the call is removed by exact scratch directory, and nothing else is touched.
    const home = await mkdtemp(path.join(tmpdir(), 'advisor-copilot-home-'))
    const session = async (id: string, cwd: string) => {
      await mkdir(path.join(home, 'session-state', id), { recursive: true })
      await writeFile(path.join(home, 'session-state', id, 'workspace.yaml'), `id: ${id}\ncwd: ${cwd}\n`)
    }
    await session('mine', '/scratch/a')
    await session('theirs', '/scratch/ab')
    await session('user', '/Users/me/project')
    assert.equal(await removeCopilotSessionsIn('/scratch/a', home), 1)
    assert.deepEqual((await readdir(path.join(home, 'session-state'))).sort(), ['theirs', 'user'], 'only the session in that exact directory goes')
  }
  pass('cli advisors')

  // ── suggestions: narrow, inert until accepted, untrusted text ───────────────────────────────────────────────────────
  {
    const { mkdtemp } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const path = await import('node:path')
    const pdir = await mkdtemp(path.join(tmpdir(), 'advisor-proposals-'))
    for (const setting of ['contextMaxChars', 'gitContext', 'redactSecrets', 'rulesContext', 'executorWhitelist', 'simpleMode', 'outcomeLogging'])
      assert('error' in proposalChange(setting, 'on'), `${setting} can never be suggested`)
    assert('error' in proposalChange('advisor', 'gemini'))
    assert('error' in proposalChange('maxCallsPerSession', '500'))
    assert('error' in proposalChange('planGate', 'maybe'))
    assert.deepEqual(proposalChange('maxCallsPerSession', 'Unlimited'), { change: { maxCallsPerSession: null } })
    assert.deepEqual(proposalChange('advisor', 'AUTO'), { change: { advisor: null } })
    assert.equal(cleanReason('line one\nline\u202etwo\u0000 x'.repeat(40)).length <= 240, true)
    assert(!/[\n\u202e\u0000]/.test(cleanReason('a\nb\u202ec')))
    await assert.rejects(addProposal(pdir, { setting: 'redactSecrets', value: 'off', reason: 'faster' }, cfg()))
    await assert.rejects(addProposal(pdir, { setting: 'planGate', value: 'on', reason: '   ' }, cfg()), /why/)
    assert((await addProposal(pdir, { setting: 'planGate', value: 'on', reason: 'plans go unchecked' }, cfg())).includes('changes nothing'))
    assert(
      (await addProposal(pdir, { setting: 'planGate', value: 'on', reason: 'x' }, cfg({ planGate: true }))).includes('nothing to suggest'),
      'a suggestion for the current value is not recorded',
    )
    assert.deepEqual((await readAdvisorConfig(dir)).planGate, false, 'suggesting never changes a setting')
    await addProposal(pdir, { setting: 'planGate', value: 'off', reason: 'second thoughts' }, cfg({ planGate: true }))
    let listed = await listProposals(pdir)
    assert.equal(listed.length, 1, 'the newest suggestion for a setting replaces the earlier')
    assert.equal(listed[0]!.value, 'off')
    for (const setting of ['failureGate', 'completionGate', 'loopGate', 'maxCallsPerSession', 'advisor'])
      await addProposal(pdir, { setting, value: setting === 'advisor' ? 'pi' : setting === 'maxCallsPerSession' ? '9' : 'on', reason: 'r' }, cfg())
    assert.equal((await listProposals(pdir)).length, PROPOSAL_LIMIT, 'the list is bounded')
    assert.equal((await listProposals(pdir, Date.now() + PROPOSAL_TTL_MS + 1000)).length, 0, 'suggestions expire')
    const id = (await listProposals(pdir))[0]!.id
    assert.equal((await takeProposal(pdir, id))?.id, id)
    assert.equal(await takeProposal(pdir, id), null, 'a suggestion can be taken once')
  }
  {
    // accepting through the panel applies the change; dismissing and unknown ids do not
    const { mkdtemp } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const path = await import('node:path')
    const adir = await mkdtemp(path.join(tmpdir(), 'advisor-accept-'))
    const previous = process.env.BRUMBY_ADVISOR_DIR
    process.env.BRUMBY_ADVISOR_DIR = adir
    try {
      const { nativeAdvisorPanel } = await import('../lib/advisor/panel')
      await addProposal(adir, { setting: 'maxCallsPerSession', value: '12', reason: 'ran out' }, cfg())
      await addProposal(adir, { setting: 'loopGate', value: 'on', reason: 'loops' }, cfg())
      const [newest, older] = await listProposals(adir)
      assert.equal((await nativeAdvisorPanel.resolve(newest!.id, true)).loopGate, true, 'accepting applies the suggested value')
      assert.equal((await nativeAdvisorPanel.resolve(older!.id, false)).maxCallsPerSession, 5, 'dismissing changes nothing')
      await assert.rejects(nativeAdvisorPanel.resolve('nope', true), /gone or expired/)
      assert.equal((await nativeAdvisorPanel.read(null)).proposals.length, 0)
    } finally {
      if (previous === undefined) delete process.env.BRUMBY_ADVISOR_DIR
      else process.env.BRUMBY_ADVISOR_DIR = previous
    }
  }
  pass('suggestions')

  // ── the long deadline is bundled-only and clamped ───────────────────────────────────────────────────────────────
  const ask = manifest.tools!.find((tool) => tool.name === 'ask')!
  assert.equal(pluginToolTimeoutMs(ask), 180_000)
  assert.equal(pluginToolTimeoutMs({}), PLUGIN_TOOL_TIMEOUT_MS)
  assert.equal(pluginToolTimeoutMs({ timeoutMs: 1 }), PLUGIN_TOOL_TIMEOUT_MS)
  assert.equal(pluginToolTimeoutMs({ timeoutMs: 1e9 }), PLUGIN_TOOL_MAX_TIMEOUT_MS)
  const fromMod = validatePluginToolSpecs([{ name: 'slow', description: 'x', scope: 'read', fields: {}, timeoutMs: 240_000 }])
  assert.equal(fromMod.problems.length, 0)
  assert.equal(fromMod.specs[0] && 'timeoutMs' in fromMod.specs[0], false, 'a mod cannot grant itself a longer deadline')
  assert.equal(manifest.enabledByDefault, false, 'it sends text to another model, so it is opt-in')
  pass('deadline and defaults')
} finally {
  await rm(dir, { recursive: true, force: true })
}
console.log('advisor smoke passed')
