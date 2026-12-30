// Spec Kit: the vendored pack, parsers against its own templates, the repository work upstream's
// scripts do, /speckit through the real send-path hook, guarded edits, the gated pipeline and the team playbook.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'spec-kit-smoke-')))
const origin = process.cwd()
process.chdir(home)
try {
  const { applyPluginBeforeTurn } = await import('../lib/plugins/serverBehaviors')
  const { listPluginComposerSlashCommands, matchPluginComposerSlashCommand } = await import('../lib/plugins/composerSlash')
  const { specKitLibrary } = await import('../lib/specKit/library')
  const { parseChecklist, parseSpec, parseTasks, parseConstitution } = await import('../lib/specKit/parse')
  const { actSpecKit, readSpecArtifact, readSpecKit, settleSpecPipeline, specTeamPlan } = await import('../lib/specKit/service')
  const { contextPipelineId, parseSpecCommand } = await import('../lib/specKit/command')
  const { SPEC_STAGES, specKitSessionKey } = await import('../lib/specKit/types')

  for (const stage of SPEC_STAGES) assert(existsSync(path.join(specKitLibrary.libraryDir(), 'commands', `${stage}.md`)), stage)
  assert(existsSync(path.join(specKitLibrary.libraryDir(), 'LICENSE')))
  const template = (name: string) => readFileSync(path.join(specKitLibrary.libraryDir(), 'templates', name), 'utf8')
  assert(parseSpec(template('spec-template.md')).template)
  assert(parseTasks(template('tasks-template.md')).total > 5)
  assert(parseConstitution('c', template('constitution-template.md')).placeholders.length > 0)
  assert(parseChecklist(template('checklist-template.md')).length > 0)

  assert.deepEqual(parseTasks('## Phase 1\n\n**Goal**: add (FR-001 to FR-003, FR-007)\n\n- [ ] T001 x\n').cites, ['FR-001', 'FR-002', 'FR-003', 'FR-007'])
  assert.equal((parseSpecCommand('/speckit plan') as { stage: string }).stage, 'plan')
  assert.equal((parseSpecCommand('/speckit plan the launch') as { stage: string }).stage, 'specify')
  assert.equal(parseSpecCommand('see /speckit'), null)

  for (const renderer of ['web', 'tui'] as const) {
    assert(
      listPluginComposerSlashCommands(renderer, 'pi').some((item) => item.command === '/speckit'),
      `${renderer} lists /speckit`,
    )
    assert.equal(matchPluginComposerSlashCommand('/speckit add a thing', renderer, 'pi'), undefined)
  }

  const repo = path.join(home, 'repo'),
    nested = path.join(repo, 'src')
  mkdirSync(path.join(repo, '.git'), { recursive: true })
  mkdirSync(nested)
  const target = { provider: 'pi' as const, sessionId: 'spec-smoke' }
  const session = specKitSessionKey(target)
  const send = (message: string) => applyPluginBeforeTurn({ target, body: { message, cwd: nested }, signal: new AbortController().signal })

  await assert.rejects(send('/speckit /implement'), /No Spec Kit feature/)
  const first = (await send('/speckit Add photo albums to the gallery')).message as string
  assert(first.startsWith('Add photo albums') && first.includes('<spec_kit_context stage="specify"'), first.slice(0, 300))
  assert.equal((await send(first)).message, first, 'never expanded twice')
  let state = await readSpecKit(nested, session)
  assert(state.initialized && state.root === repo && state.active?.id.startsWith('001-'), JSON.stringify(state.active?.id))
  const feature = state.active!.id,
    dir = path.join(repo, 'specs', feature)
  await assert.rejects(send('/speckit /plan'), /\/speckit \/specify/)
  await assert.rejects(send('/speckit /tasks'), /\/speckit \//)

  const spec = '# Feature Specification: Albums\n\n## Requirements\n\n- **FR-001**: Users MUST create albums [NEEDS CLARIFICATION: nested albums?]\n'
  writeFileSync(path.join(dir, 'spec.md'), spec.replace(/\n/g, '\r\n'))
  const relative = `specs/${feature}/spec.md`
  const read = await readSpecArtifact(repo, relative)
  await actSpecKit(repo, { action: 'clarify', path: relative, index: 0, answer: 'one level only', sha256: read.sha256 })
  const answered = readFileSync(path.join(dir, 'spec.md'), 'utf8')
  assert(answered.includes('albums one level only\r\n'), JSON.stringify(answered))
  await assert.rejects(actSpecKit(repo, { action: 'save', path: relative, content: 'lost', sha256: read.sha256 }), /changed/i)
  assert.equal(readFileSync(path.join(dir, 'spec.md'), 'utf8'), answered)
  await assert.rejects(readSpecArtifact(repo, 'specs/../../outside.md'))
  writeFileSync(path.join(home, 'outside.md'), 'secret')
  symlinkSync(path.join(home, 'outside.md'), path.join(dir, 'link.md'))
  await assert.rejects(readSpecArtifact(repo, `specs/${feature}/link.md`))

  assert(((await send('/speckit /plan use sqlite')).message as string).includes('IMPL_PLAN'))
  writeFileSync(path.join(dir, 'plan.md'), '# Implementation Plan: Albums\n\n## Technical Context\n\n**Storage**: sqlite\n')
  writeFileSync(
    path.join(dir, 'tasks.md'),
    '# Tasks\n\n## Phase 1: Setup\n\n- [ ] T001 Create src/db.ts\n\n## Phase 2: User Story 1\n\n- [ ] T002 [P] [US1] Albums in src/albums.ts (FR-001)\n\n## Phase 3: User Story 2\n\n- [ ] T003 [US2] Sharing in src/share.ts\n',
  )
  state = await readSpecKit(repo, session)
  assert.equal(state.active!.next.stage, 'implement')
  const tasksPath = `specs/${feature}/tasks.md`
  const tasks = await readSpecArtifact(repo, tasksPath)
  await actSpecKit(repo, { action: 'toggle', path: tasksPath, line: 5, done: true, sha256: tasks.sha256 })
  assert.equal((await readSpecKit(repo, session)).active!.done, 1)

  const playbook = await specTeamPlan(repo, feature)
  assert(playbook.phases.length >= 2 && playbook.phases.at(-1)!.tasks[0]!.role === 'lead', JSON.stringify(playbook.phases.map((phase) => phase.title)))

  // A gated run: specify stops for approval, and an implement turn that ticks nothing pauses.
  const started = (await send('/speckit /run Share albums by link')).message as string
  const id = contextPipelineId(started)!
  assert(id, started)
  state = await readSpecKit(repo, session)
  assert(state.active!.id.startsWith('002-') && state.pipeline?.status === 'running' && state.pipeline.stage === 'specify')
  const second = path.join(repo, 'specs', state.active!.id)
  assert.equal((await settleSpecPipeline(id, session))?.follow, false)
  assert.equal((await readSpecKit(repo, session)).pipeline!.status, 'paused', 'nothing was written')
  await send('/speckit /continue')
  writeFileSync(path.join(second, 'spec.md'), spec.replace(' [NEEDS CLARIFICATION: nested albums?]', ''))
  await settleSpecPipeline(id, session)
  assert.equal((await readSpecKit(repo, session)).pipeline!.status, 'gate')
  const next = (await send('/speckit /next')).message as string
  assert(next.includes('stage="plan"') && contextPipelineId(next) === id, next.slice(0, 300))
  writeFileSync(path.join(second, 'plan.md'), '# Implementation Plan: Links\n')
  await settleSpecPipeline(id, session)
  await send('/speckit /next')
  writeFileSync(path.join(second, 'tasks.md'), '## Phase 1: Setup\n\n- [ ] T001 Create src/link.ts\n')
  await settleSpecPipeline(id, session)
  await send('/speckit /next')
  assert.equal((await readSpecKit(repo, session)).pipeline!.stage, 'implement')
  await settleSpecPipeline(id, session)
  assert.equal((await readSpecKit(repo, session)).pipeline!.status, 'paused', 'no progress pauses')
  const running = (await readSpecKit(repo, session)).pipeline!
  await actSpecKit(repo, { action: 'stop', pipeline: running.id })
  assert.notEqual((await readSpecKit(repo, session)).pipeline?.status, 'paused')

  const { patternBlockParser } = await import('../lib/blockRegistry')
  const { SPEC_KIT_BLOCK } = await import('../lib/specKit/block')
  assert.equal(patternBlockParser('spec-kit.context', SPEC_KIT_BLOCK, 'spec-kit')!.find(first).length, 1)
  const { manifest } = await import('../plugins/spec-kit/manifest')
  assert.deepEqual(manifest.blocks, [SPEC_KIT_BLOCK])
  console.log('specKitSmoke ok')
} finally {
  process.chdir(origin)
  rmSync(home, { recursive: true, force: true })
}
