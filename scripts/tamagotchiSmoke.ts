import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import path from 'node:path'
import { GET, POST } from '../app/api/tamagotchi/route'
import { POST as reportInteractions } from '../app/api/plugins/ui-interaction/route'
import { DEFAULT_PLUGIN_SETTINGS, withPluginEnabled } from '../lib/plugins/enablement'
import { writePluginSettingsFile } from '../lib/plugins/settingsFile'
import { CARE_COOLDOWN, PAT_WINDOW, companionCheckIn, companionSpriteFrame, petPresentation } from '../lib/tamagotchi/model'
import { createPetStore, petStore } from '../lib/tamagotchi/store'
import type { ApiMessage, SessionMessage, ToolResultBlock } from '../lib/types'
import { behavior } from '../plugins/tamagotchi/server'
import { classifyCheck, observeTurn } from '../plugins/tamagotchi/signals'

const root = await mkdtemp(path.join(tmpdir(), 'tamagotchi-'))
process.env.BRUMBY_TAMAGOTCHI_DIR = root
process.env.BRUMBY_PLUGIN_SETTINGS = path.join(root, 'plugins.json')
process.env.BRUMBY_PLUGINS_DIR = path.join(root, 'mods')
const target = { provider: 'codex', providerInstanceId: 'work', sessionId: 'same-session' } as const
const signal = new AbortController().signal

function transcript(startedAt: number, id: string, exit?: number, meta?: ToolResultBlock['tool_result_meta']): SessionMessage[] {
  const row = (uuid: string, type: 'user' | 'assistant', content: ApiMessage['content']): SessionMessage => ({
    uuid,
    type,
    session_id: target.sessionId,
    parent_tool_use_id: null,
    turnId: id,
    timestamp: new Date(startedAt).toISOString(),
    message: { role: type, content },
  })
  return [
    row('prompt', 'user', 'private prompt'),
    row('tool', 'assistant', [{ type: 'tool_use', id: 'shell', name: 'Bash', input: { command: 'npm test' } }]),
    row('output', 'user', [{ type: 'tool_result', tool_use_id: 'shell', shellExitCode: exit, tool_result_meta: meta, content: 'private output' }]),
    row('reply', 'assistant', 'Done'),
  ]
}

const request = (body?: object) => new Request('http://localhost/api/tamagotchi', body ? { method: 'POST', body: JSON.stringify(body) } : undefined)
try {
  assert.equal(classifyCheck('npx tsc --noEmit'), 'typecheck')
  assert.equal(classifyCheck('bun run lint'), 'lint')
  assert.equal(classifyCheck('cargo test'), 'test')
  assert.equal(classifyCheck('npm run build'), 'build')
  for (const command of ['echo npm test', 'npm test && npm run build', 'npm test | cat', 'npm test --help', 'git diff --check', 'npm run toString']) {
    assert.equal(classifyCheck(command), undefined, command)
  }

  const file = path.join(root, 'fixture.json')
  let now = 10_000
  const store = createPetStore(file, () => now)
  assert.equal(await store.read(), null)
  await Promise.all([store.act('hatch'), createPetStore(file, () => now).act('hatch')])
  const hatched = (await store.read())!
  const profile = petPresentation(hatched, false, now)
  assert.notEqual(hatched.profileSeed, undefined)
  assert(profile.species && profile.rarity && profile.speech)
  const ordinary = petPresentation({ ...hatched, profileSeed: 94 << 8 }, false, now)
  const iridescent = petPresentation({ ...hatched, profileSeed: (94 << 8) | (42 << 2) }, false, now)
  assert.equal(iridescent.iridescent, true)
  assert.equal(ordinary.iridescent, false)
  assert.equal(iridescent.species, ordinary.species)
  assert.equal(iridescent.rarity, ordinary.rarity)
  assert.deepEqual(companionSpriteFrame(profile, 0), profile.art)
  assert(companionSpriteFrame(profile, 9).some((row) => row.includes('–ᴗ–')))
  assert(companionSpriteFrame(petPresentation(hatched, true, now), 5).some((row) => row.includes('›ᴗ›')))
  assert.equal((await store.act('hatch'))?.profileSeed, hatched.profileSeed)
  assert.equal(petPresentation({ ...hatched, profileSeed: 94 << 8 }, false, now).rarity, 'Starlit')
  assert.equal(new Set([0, 1, 2, 3].map((profileSeed) => petPresentation({ ...hatched, profileSeed }, false, now).art.join())).size, 4)
  assert.equal(petPresentation({ ...hatched, xp: 20 }, false, now).accessory, 'Ribbon')
  assert.equal(petPresentation({ ...hatched, xp: 60 }, false, now).accessory, 'Star pin')
  await store.act('pat')
  const patted = (await store.read())!
  assert.equal(patted.xp, 0)
  assert.equal(patted.lastReaction.kind, 'hatch')
  assert.equal(petPresentation(patted, false, now).affection, true)
  assert(companionSpriteFrame(petPresentation(patted, false, now), 1)[0].includes('♥'))
  assert.equal(patted.traits?.bond ?? 0, 0)
  assert.equal(petPresentation(patted, false, now + PAT_WINDOW).affection, false)
  await store.act('mute')
  assert.equal(petPresentation(await createPetStore(file).read(), false, now).speech, '')
  await store.act('unmute')
  assert(petPresentation(await store.read(), false, now).speech)
  const legacyFile = path.join(root, 'legacy.json')
  const { profileSeed, muted, lastPatAt, traits, lastCheck, ...legacy } = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(legacyFile, JSON.stringify({ ...legacy, xp: 63 }))
  const legacyPet = (await createPetStore(legacyFile, () => now).act('hatch'))!
  assert.equal(legacyPet.xp, 63)
  assert.equal(petPresentation(legacyPet, false, now).species, 'Puffball')
  await Promise.all([store.act('feed'), createPetStore(file, () => now).act('feed'), store.act('play')])
  assert.equal((await store.read())?.xp, 4)
  now += CARE_COOLDOWN
  await store.act('feed')
  await store.interaction(now, signal)
  await store.interaction(now + 1, signal)
  assert.equal((await store.read())?.xp, 7)
  assert.equal(petPresentation(await store.read(), false, now + 20 * 60_000).mood, 'Napping')
  assert.equal(petPresentation(await store.read(), true, now + 20 * 60_000).mood, 'Watching')

  const old = transcript(now - 10_000, 'earlier', 1)
  assert.equal(observeTurn(old, now, 'codex'), undefined)
  assert.equal(observeTurn(transcript(now, 'missing'), now, 'codex')?.checks.length, 0)
  assert.equal(observeTurn(transcript(now, 'interrupted', 130), now, 'codex')?.checks.length, 0)
  assert.equal(observeTurn(transcript(now, 'denied', 1, { denied: true }), now, 'codex')?.checks.length, 0)

  const failed = observeTurn([...old, ...transcript(now, 'fail', 1)], now, 'codex')!
  assert.deepEqual(failed.checks, [{ command: 'npm test', kind: 'test', passed: false }])
  await store.turn(target, failed, signal)
  assert.equal(petPresentation(await store.read(), false, now).mood, 'Worried')
  await store.turn(target, failed, signal)
  assert.equal((await store.read())?.xp, 8)
  const passed = observeTurn(transcript(now, 'pass', 0), now, 'codex')!
  await store.turn({ ...target, providerInstanceId: 'personal' }, passed, signal)
  assert.equal((await store.read())?.lastReaction.kind, 'pass')
  await store.turn(target, passed, signal)
  assert.equal((await store.read())?.lastReaction.kind, 'recovery')
  assert.equal((await store.read())?.xp, 15)
  const repeated = { ...passed, id: 'repeat-checks', checks: [...passed.checks, ...passed.checks] }
  await store.turn(target, repeated, signal)
  assert.equal((await store.read())?.xp, 18)
  assert.equal(petPresentation({ ...(await store.read())!, xp: 20 }, false, now).stage, 'Buddy')
  assert.equal(petPresentation({ ...(await store.read())!, xp: 60 }, false, now).stage, 'Veteran')
  await store.turn(
    target,
    {
      id: 'mixed',
      startedAt: now,
      checks: [
        { kind: 'test', command: 'npm test', passed: false },
        { kind: 'lint', command: 'bun run lint', passed: true },
      ],
    },
    signal,
  )
  assert.equal((await store.read())?.lastReaction.kind, 'fail')
  assert.equal((await store.read())?.xp, 21)
  const trained = (await store.read())!
  assert.deepEqual(trained.traits, { company: 5, curiosity: 1, craft: 4, grit: 1, bond: 3 })
  assert.match(companionCheckIn(trained), /needs another look · Tests/)
  const afterCare = (await store.act('pat'))!
  assert.equal(afterCare.lastCheck?.kind, 'fail')
  assert.deepEqual(afterCare.traits, trained.traits)
  const disk = await readFile(file, 'utf8')
  assert(!/private prompt|private output|npm test|same-session/.test(disk))
  assert.deepEqual(await createPetStore(file).read(), await store.read())

  assert.equal((await GET(request())).status, 409)
  writePluginSettingsFile(withPluginEnabled(DEFAULT_PLUGIN_SETTINGS, 'tamagotchi', true))
  assert.equal((await (await GET(request())).json()).pet, null)
  assert.equal((await POST(request({ action: 'reset' }))).status, 400)
  assert.equal((await (await POST(request({ action: 'hatch' }))).json()).pet.xp, 0)
  const startedAt = Date.now()
  await behavior.afterTurn!({ target, startedAt, signal, followUps: 0, readMessages: async () => transcript(startedAt, 'hook', 0) })
  assert.equal((await petStore().read())?.xp, 3)
  await reportInteractions(
    new Request('http://localhost/api/plugins/ui-interaction', {
      method: 'POST',
      body: JSON.stringify({ reports: [{ target, action: 'expand', subject: 'Bash', count: 50 }] }),
    }),
  )
  for (let attempt = 0; attempt < 50 && (await petStore().read())?.xp !== 4; attempt++) await delay(10)
  assert.equal((await petStore().read())?.xp, 4)
  writePluginSettingsFile(DEFAULT_PLUGIN_SETTINGS)
  assert.equal((await POST(request({ action: 'feed' }))).status, 409)
  assert.equal((await petStore().read())?.xp, 4)
  console.log('Tamagotchi: PASS (checks, recovery, cooldowns, deduplication, persistence, route and interaction hook)')
} finally {
  await rm(root, { recursive: true, force: true })
}
