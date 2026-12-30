// Compound Engineering: vendored files, commands, documents, every pipeline stage against a real
// git repository, the team layering, the transcript card and the ported helpers.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('..', import.meta.url))
const home = realpathSync(mkdtempSync(path.join(tmpdir(), 'compound-')))
process.chdir(home)
const { compoundLibrary } = await import('../lib/compound/library')
const { parseCeCommand, contextPipelineId } = await import('../lib/compound/command')
const { parsePlan, parseSolution, frontmatterIssues } = await import('../lib/compound/parse')
const { docsRoot, readDocuments } = await import('../lib/compound/project')
const { actCompound, readCompound, readCompoundArtifact, expandCeCommand, settleCePipeline, compoundTeamPlan } = await import('../lib/compound/service')
const { STALE_ARTIFACT } = await import('../lib/skillPacks/artifacts')
const { findingsMechanics } = await import('../lib/compound/findings')
const { reviewScope } = await import('../lib/compound/reviewScope')
const { validateDocClaims } = await import('../lib/compound/docClaims')
const { COMPOUND_BLOCK } = await import('../lib/compound/block')
const { COMPOUND_PACK } = await import('../lib/compound/playbooks')
const { manifest } = await import('../plugins/compound-engineering/manifest')

// Vendored: 21 skills, regular files only, no scripts.
const skills = compoundLibrary.list()
assert.equal(skills.length, 21, String(skills))
assert(compoundLibrary.skills().every((item) => item.description.length > 10))
assert.equal(compoundLibrary.version(), '3.40.0')
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name)
    const info = lstatSync(file)
    assert(!info.isSymbolicLink(), file)
    if (info.isDirectory()) {
      assert(name !== 'scripts', file)
      walk(file)
    }
  }
}
walk(compoundLibrary.libraryDir())
assert.deepEqual({ ...manifest.blocks[0] }, { ...COMPOUND_BLOCK })
assert.equal(COMPOUND_PACK.playbooks[0]!.name, 'ce-review')

// Commands.
assert.deepEqual(parseCeCommand('/ce add albums', skills), { kind: 'skill', skill: 'ce-brainstorm', args: 'add albums' })
assert.deepEqual(parseCeCommand('/ce /plan docs/x.md', skills), { kind: 'skill', skill: 'ce-plan', args: 'docs/x.md' })
assert.deepEqual(parseCeCommand('/ce /ce-code-review', skills), { kind: 'skill', skill: 'ce-code-review', args: '' })
assert.deepEqual(parseCeCommand('/ce /run --no-gates x', skills), { kind: 'run', args: 'x', gates: [] })
assert('error' in parseCeCommand('/ce /lfg', skills)!)
assert.equal(parseCeCommand('/cell', skills), null)

// Documents.
const plan = (units: string) =>
  `---\ntitle: Albums - Plan\ntype: feat\ndate: 2026-12-06\nartifact_contract: ce-unified-plan/v1\nproduct_contract_source: ce-brainstorm\n---\n\n# Albums - Plan\n\n## Product Contract\n\n### Requirements\n\nR1. Albums exist.\nR2. Albums list.\n${units}`
const unitText = `\n## Planning Contract\n\nKTD1. SQLite.\n\n## Implementation Units\n\n### U1. Store\n\n**Files:** \`src/store.ts\`\n\n### U2. List\n\n**Dependencies:** U1\n**Files:** \`src/list.ts\`\n\n\`\`\`\n### U9. not a unit\n\`\`\`\n\n## Verification Contract\n\nRun tests.\n`
const parsed = parsePlan('docs/plans/a-plan.md', plan(unitText))
assert.deepEqual(
  parsed.units.map((unit) => [unit.id, unit.dependsOn, unit.files]),
  [
    ['U1', [], ['src/store.ts']],
    ['U2', ['U1'], ['src/list.ts']],
  ],
)
assert(parsed.requirements === 2 && parsed.decisions === 1 && parsed.ready && !parsePlan('a.md', plan('')).ready)
const solution = parseSolution(
  'docs/solutions/x/a.md',
  '---\ntitle: A\ndate: 2026-12-06\nmodule: m\nproblem_type: bug\ncomponent: c\nseverity: urgent\ntags: [one, two]\n---\n# A\n',
)
assert.deepEqual(solution.tags, ['one', 'two'])
assert(solution.issues.length === 1, String(solution.issues))
assert.equal(frontmatterIssues('---\ntitle: a: b\n---\n').length, 1)

// A real repository.
const repo = path.join(home, 'repo')
mkdirSync(repo)
const git = (...args: string[]) => {
  const result = spawnSync('git', ['-c', 'user.email=a@b', '-c', 'user.name=a', ...args], { cwd: repo, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}
const write = (file: string, content: string) => {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
  writeFileSync(path.join(repo, file), content)
}
git('init', '-q', '-b', 'main')
write('src/app.ts', 'export const a = 1\n')
git('add', '-A')
git('commit', '-qm', 'one')

const created = (await actCompound(repo, { action: 'init' })) as { created: string[] }
assert(created.created.includes(path.join('.compound-engineering', 'config.yaml')))
assert.deepEqual(((await actCompound(repo, { action: 'init' })) as { created: string[] }).created, [])
assert.equal(docsRoot(repo), 'docs')

// docs_root is validated, never silently replaced.
const config = '.compound-engineering/config.yaml'
for (const bad of ['../out', '/tmp', '.', '.git/x']) {
  write(config, `docs_root: ${bad}\n`)
  assert.throws(() => docsRoot(repo), /must be a directory/, bad)
}
symlinkSync(home, path.join(repo, 'escape'))
write(config, 'docs_root: escape/docs\n')
assert.throws(() => docsRoot(repo))
rmSync(path.join(repo, 'escape'))
write(config, 'docs_root: knowledge # here\n')
assert.equal(docsRoot(repo), 'knowledge')
write(config, '# docs_root: nope\n')
assert.equal(docsRoot(repo), 'docs')

// Artifact reads and writes stay in the artifact root and root documents.
write('STRATEGY.md', '# Strategy\r\nbody\r\n')
assert.equal(readDocuments(repo, 'docs')[0]!.kind, 'strategy')
const strategy = await readCompoundArtifact(repo, 'STRATEGY.md')
await assert.rejects(readCompoundArtifact(repo, 'src/app.ts'), /Not a Compound/)
symlinkSync(path.join(repo, 'src', 'app.ts'), path.join(repo, 'docs', 'link.md'))
await assert.rejects(readCompoundArtifact(repo, 'docs/link.md'), /Not a Compound/)
rmSync(path.join(repo, 'docs', 'link.md'))
await actCompound(repo, { action: 'save', path: 'STRATEGY.md', content: '# Strategy\nnew\n', sha256: strategy.sha256 })
assert.equal(readFileSync(path.join(repo, 'STRATEGY.md'), 'utf8'), '# Strategy\r\nnew\r\n')
await assert.rejects(actCompound(repo, { action: 'save', path: 'STRATEGY.md', content: 'x', sha256: strategy.sha256 }), { message: STALE_ARTIFACT })

// The pipeline: every stage pauses without its evidence and passes with it.
const session = 'claude:one'
const send = async (message: string) => {
  const out = await expandCeCommand({ message, cwd: repo, session })
  assert(out)
  return { out, id: contextPipelineId(out) }
}
const first = await send('/ce /run photo albums')
assert(first.out.startsWith('photo albums\n') && first.out.includes('ce-brainstorm/SKILL.md') && first.id)
const id = first.id!
const settle = async () => (await settleCePipeline(id, session))!
let result = await settle()
assert(result.pipeline.status === 'paused' && result.pipeline.stage === 'brainstorm')
const planPath = 'docs/plans/2026-12-06-0900-feat-albums-plan.md'
await send('/ce /continue')
write(planPath, plan(''))
result = await settle()
assert(result.pipeline.status === 'gate' && result.pipeline.plan === planPath && !result.follow, JSON.stringify(result.pipeline))
assert.equal(await settleCePipeline(id, session), null, 'a gate is not settled again')

// Plan: untouched requirements pause, units pass.
const planning = await send('/ce /next')
assert(planning.out.includes(`ARGUMENTS: ${planPath}`))
assert((await settle()).pipeline.status === 'paused')
await send('/ce /continue')
write(planPath, plan(unitText))
assert((await settle()).pipeline.status === 'gate')
assert.equal((await compoundTeamPlan(repo, planPath)).phases.map((phase) => phase.tasks.map((task) => task.key).join()).join('|'), 'u1|u2|verify')

// Work: no change pauses; a change goes straight to review.
const working = await send('/ce /next')
assert(working.out.includes(`mode:return-to-caller ${planPath}`))
assert((await settle()).pipeline.status === 'paused')
await send('/ce /continue')
write('src/store.ts', 'export const store = 1\n')
git('add', '-A')
git('commit', '-qm', 'work')
result = await settle()
assert(result.follow && result.pipeline.stage === 'review', JSON.stringify(result.pipeline))

// Review: a missing result pauses; actionable findings earn one fix round, then a gate.
const reviewing = await send('/ce /continue')
const reviewFile = reviewing.out.match(/JSON object to (\S+\.json)/)![1]!
assert((await settle()).pipeline.status === 'paused')
await send('/ce /continue')
writeFileSync(
  reviewFile,
  JSON.stringify({
    status: 'complete',
    verdict: 'Ready with fixes',
    findings: [{}],
    actionable_findings: [{ severity: 'P1', title: 't', file: 'src/store.ts', line: 1 }],
  }),
)
result = await settle()
assert(result.follow && result.pipeline.fixing)
const fixing = await send('/ce /continue')
assert(fixing.out.includes('skill="ce-work"') && fixing.out.includes(reviewFile))
result = await settle()
assert(result.pipeline.status === 'gate' && !result.follow)

// Compound: done either way, reporting the learning.
const compounding = await send('/ce /next')
assert(compounding.out.includes('mode:non-interactive') && !existsSync(path.join(repo, 'docs', 'solutions', 'x')))
write('docs/solutions/bug/albums.md', '---\ntitle: Albums\ndate: 2026-12-06\nmodule: m\nproblem_type: bug\ncomponent: c\nseverity: low\n---\n# Albums\n')
result = await settle()
assert(result.pipeline.status === 'done' && result.pipeline.reason === 'Learning recorded: docs/solutions/bug/albums.md', result.pipeline.reason)
await assert.rejects(expandCeCommand({ message: '/ce /next', cwd: repo, session }), /no pipeline/)

// Without gates a run goes straight on; stop retires it.
const free = await send('/ce /run --no-gates x')
write('docs/plans/2026-12-06-1000-feat-x-plan.md', plan(''))
result = (await settleCePipeline(free.id!, session))!
assert(result.follow && result.pipeline.stage === 'plan')
await actCompound(repo, { action: 'stop', pipeline: free.id! })
assert.equal((await readCompound(repo, session)).pipeline?.id, id)

// Ported helpers.
const finding = {
  title: 'T',
  severity: 'P2',
  file: 'a.ts',
  line: 3,
  confidence: 50,
  autofix_class: 'manual',
  owner: 'human',
  requires_verification: false,
  pre_existing: false,
  first_evidence: 'e',
}
const reviewer = (name: string, extra: object = {}, patch: object = {}) => ({
  reviewer: name,
  findings: [{ ...finding, ...patch }],
  residual_risks: [],
  testing_gaps: [],
  ...extra,
})
const kept = findingsMechanics([reviewer('correctness'), reviewer('adversarial-codex', { independence_verified: true })]) as any
assert(kept.findings.length === 1 && kept.findings[0].confidence === 75 && kept.findings[0]['#'] === 1)
assert.equal((findingsMechanics([reviewer('correctness'), reviewer('testing')]) as any).findings.length, 0, 'local reviewers do not corroborate')
assert.equal((findingsMechanics([reviewer('correctness', {}, { confidence: 100, first_evidence: undefined })]) as any).malformed_findings, 1)
assert.equal(findingsMechanics({}).status, 'failed')

const base = git('rev-parse', 'HEAD')
write('db/migrate/1.rb', 'x\ny\n')
git('add', '-A')
git('commit', '-qm', 'migrate')
const scope = reviewScope({ base, head: 'HEAD' }, repo) as any
assert(
  scope.status === 'complete' && scope.exec_nontest_lines === 2 && scope.hard_block_classes.includes('migrations') && scope.declared_packs === null,
  JSON.stringify(scope),
)
assert.equal((reviewScope({ base: '--output=x' }, repo) as any).status, 'unknown')

write('docs/solutions/bug/claims.md', '---\ntitle: x\n---\nSee `src/app.ts:1` and `src/gone.ts`, fixed in 1234abc. [no](missing.md) Learning #3\n')
const claims = validateDocClaims(path.join(repo, 'docs/solutions/bug/claims.md'), repo)
assert(
  claims.code === 1 && ['FLAG path `src/gone.ts`', 'FLAG sha 1234abc', 'FLAG link (missing.md)', 'FLAG scaffold'].every((flag) => claims.output.includes(flag)),
  claims.output,
)
assert(!claims.output.includes('FLAG line'))

// Through the real launcher.
const ce = (args: string[], input = '') =>
  spawnSync(process.execPath, [path.join(source, 'bin/brumby.mjs'), 'ce', ...args], { cwd: repo, encoding: 'utf8', input })
const ok = ce(['validate-frontmatter', 'docs/solutions/bug/albums.md'])
assert(ok.status === 0 && ok.stdout.startsWith('OK: '), ok.stderr)
write('bad.md', '---\ntitle: a #b\n---\n')
assert.equal(ce(['validate-frontmatter', 'bad.md']).status, 1)
assert.equal(ce(['validate-frontmatter']).status, 2)
assert.equal(ce(['findings-mechanics'], '[]').status, 0)
assert.equal(ce(['findings-mechanics'], 'nope').status, 2)

rmSync(home, { recursive: true, force: true })
console.log('compoundSmoke ok')
process.exit(0)
