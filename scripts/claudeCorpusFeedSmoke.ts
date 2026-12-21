// The change feed behind the 5s session-list poll answers exactly what a sweep would, and
// touches no files while the store is quiet.
//
// Differential on purpose: a missed change renders as a sidebar that is merely out of date.
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const dir = mkdtempSync(path.join(tmpdir(), 'claude-corpus-feed-'))
process.env.CLAUDE_CONFIG_DIR = dir
const root = path.join(dir, 'projects')
const file = (project: string, name: string) => path.join(root, project, `${name}.jsonl`)
for (let project = 0; project < 40; project += 1) {
  mkdirSync(path.join(root, `p${project}`), { recursive: true })
  for (let index = 0; index < 3; index += 1) writeFileSync(file(`p${project}`, `s${index}`), 'x\n')
}

const { readClaudeCorpus } = await import('../lib/claudeSessionListCache')
const { closeCorpusFeeds, readCorpusFeed, CORPUS_RECONCILE_MS } = await import('../lib/claudeCorpusFeed')
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const sorted = (stamps: Map<string, string>) => [...stamps].sort(([a], [b]) => (a < b ? -1 : 1))

async function same(step: string) {
  await sleep(150)
  const swept = await readClaudeCorpus()
  const fed = await readClaudeCorpus({ poll: true })
  assert.ok(swept && fed, step)
  assert.deepEqual(sorted(fed.stamps), sorted(swept.stamps), step)
  assert.equal(fed.token, swept.token, `${step}: token`)
}

try {
  await same('first read')
  appendFileSync(file('p1', 's0'), 'y\n'); await same('append')
  utimesSync(file('p2', 's1'), 1, 1); await same('utimes')
  writeFileSync(file('p3', 'new'), 'x'); await same('new transcript')
  unlinkSync(file('p4', 's2')); await same('removed transcript')
  mkdirSync(path.join(root, 'fresh')); writeFileSync(file('fresh', 'a'), 'x'); await same('new folder')
  rmSync(path.join(root, 'p5'), { recursive: true }); await same('removed folder')
  renameSync(path.join(root, 'p6'), path.join(root, 'p6-moved')); await same('renamed folder')
  writeFileSync(path.join(root, 'p7', 'tmp'), 'zz'); renameSync(path.join(root, 'p7', 'tmp'), file('p7', 's0')); await same('atomic replace')
  symlinkSync(path.join(root, 'p8'), path.join(root, 'linked')); await same('linked folder')
  // Deterministic pseudo-random writes.
  let seed = 7
  const next = (limit: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % limit }
  for (let round = 0; round < 12; round += 1) {
    for (let write = 0; write < 1 + next(8); write += 1) {
      const target = file(`p${10 + next(20)}`, `s${next(4)}`)
      if (next(5) === 0) rmSync(target, { force: true }); else appendFileSync(target, 'z'.repeat(1 + next(9)))
    }
    await same(`random round ${round}`)
  }

  // What each poll costs, counted at the source.
  if (process.platform === 'darwin' || process.platform === 'win32') {
    let sweeps = 0, projects: string[] = [], clock = 0
    const source = {
      sweep: async () => { sweeps += 1; return new Map([['a/1.jsonl', 'v1'], ['b/2.jsonl', 'v1']]) },
      readProject: async (_root: string, project: string) => { projects.push(project); return new Map([[`${project}/1.jsonl`, 'v2']]) },
      toCorpus: (stamps: Map<string, string>) => ({ token: JSON.stringify([...stamps]), stamps }),
    }
    const counted = path.join(dir, 'counted')
    mkdirSync(path.join(counted, 'a', 'deep', 'subagents'), { recursive: true })
    await sleep(150)
    const poll = () => readCorpusFeed(counted, source, () => clock)
    await poll(); await sleep(100)
    projects = []
    for (let index = 0; index < 5; index += 1) await poll()
    assert.deepEqual([sweeps, projects], [1, []], 'a quiet store costs a poll nothing')
    writeFileSync(path.join(counted, 'a', 'deep', 'subagents', 'x.jsonl'), 'x'); await sleep(150)
    await poll()
    assert.deepEqual(projects, [], 'a sub-agent transcript is not a listed change')
    writeFileSync(path.join(counted, 'a', '1.jsonl'), 'x'); await sleep(150)
    const [first, second] = await Promise.all([poll(), poll()])
    assert.deepEqual([sweeps, projects], [1, ['a']], 'one folder moved, one folder read')
    assert.equal(first!.stamps.get('a/1.jsonl'), 'v2')
    assert.equal(second!.token, first!.token, 'a poll beside an unfinished one must not answer with what it is replacing')
    assert.equal(first!.stamps.get('b/2.jsonl'), 'v1')
    clock += CORPUS_RECONCILE_MS
    await poll()
    assert.equal(sweeps, 2, 'the feed is reconciled on schedule')
  }
  console.log('Claude corpus feed smoke passed (feed equals sweep through appends, renames, removals and 12 random rounds; quiet polls read nothing; one changed folder is one read; reconciled on schedule)')
} finally {
  closeCorpusFeeds()
  rmSync(dir, { recursive: true, force: true })
}
