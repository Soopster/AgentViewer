// The Coordinator's board against a small model of it: whatever a team does, in any order, every step is taken
// or refused as the model says, and the rules below hold after each one.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import * as fc from 'fast-check'
import { rule } from './properties'

const cwd = realpathSync(mkdtempSync(path.join(tmpdir(), 'coord-rules-')))
process.chdir(cwd)
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.test', ...args], { cwd })
git('init', '-q')
writeFileSync('.gitignore', '.brumby-data/\n')
git('add', '.')
git('commit', '-qm', 'fixture')
const coord = await import('../lib/agentCoordination')
const { lockPathsOverlap } = await import('../lib/coordinatorLockPaths')

const PATHS = ['src', 'src/a.ts', 'src/b.ts', 'src/*.ts', 'docs', 'docs/x.md']
const who = fc.integer({ min: 0, max: 2 })
const step = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.record({ do: fc.constant('create' as const), paths: fc.subarray(PATHS, { maxLength: 2 }), after: fc.array(fc.nat(5), { maxLength: 2 }) }),
  },
  { weight: 5, arbitrary: fc.record({ do: fc.constant('claim' as const), who, task: fc.nat(5) }) },
  { weight: 3, arbitrary: fc.record({ do: fc.constant('lock' as const), who, path: fc.constantFrom(...PATHS) }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant('release' as const), who, task: fc.nat(5) }) },
  { weight: 3, arbitrary: fc.record({ do: fc.constant('complete' as const), who, task: fc.nat(5) }) },
)
type Task = { id: string; paths: string[]; after: string[]; owner: number | null; done: boolean }

let refused = 0
let taken = 0
await rule(
  'the board does what the model says',
  [fc.array(step, { minLength: 5, maxLength: 25 })],
  async (steps) => {
    const { participant: lead } = await coord.createExternalProtocolRun({
      prompt: 'rules',
      provider: 'codex',
      baseCwd: cwd,
      participantName: 'lead',
      maxAgents: 4,
    })
    const team: (typeof lead)[] = []
    for (const name of ['one', 'two', 'three'])
      team.push((await coord.joinExternalProtocolRun({ runId: lead.runId, provider: 'codex', cwd, participantName: name })).participant)
    const tasks: Task[] = []
    /** What each teammate holds: the paths of its task, and those it asked for since. */
    const held: string[][] = [[], [], []]
    const free = (target: string, me: number) => held.every((paths, other) => other === me || paths.every((one) => !lockPathsOverlap(one, target)))

    for (const item of steps) {
      const task = 'task' in item && tasks.length ? tasks[item.task % tasks.length] : undefined
      let allowed = true
      let act: () => Promise<unknown>
      let then = () => {}
      if (item.do === 'create') {
        const after = [...new Set(item.after.map((index) => tasks[index]?.id).filter((id) => id !== undefined))]
        act = async () => {
          const made = await coord.createExternalProtocolTask(lead, {
            title: `t${tasks.length}`,
            detail: 'work',
            paths: item.paths,
            dependsOn: after,
            targetRole: 'teammate',
          })
          tasks.push({ id: made.task!.id, paths: item.paths, after, owner: null, done: false })
        }
      } else if (item.do === 'lock') {
        const mine = tasks.some((one) => one.owner === item.who && !one.done)
        if (!mine) allowed = false
        act = async () => {
          const { granted } = await coord.requestExternalProtocolLocks(team[item.who]!, [item.path])
          assert.equal(granted.length === 1, free(item.path, item.who), `lock on ${item.path}`)
          if (granted.length) held[item.who]!.push(item.path)
        }
      } else if (!task) continue
      else if (item.do === 'claim') {
        const busy = tasks.some((one) => one.owner === item.who && !one.done)
        const ready = task.after.every((id) => tasks.find((one) => one.id === id)!.done)
        allowed = !busy && ready && !task.done && task.owner === null && task.paths.every((one) => free(one, item.who))
        act = () => coord.claimExternalProtocolTask(team[item.who]!, task.id)
        then = () => {
          task.owner = item.who
          held[item.who] = [...task.paths]
        }
      } else {
        allowed = task.owner === item.who && !task.done
        if (item.do === 'release') act = () => coord.releaseExternalProtocolTask(team[item.who]!, { taskId: task.id })
        else
          act = async () => {
            const result = await coord.completeExternalProtocolTask(team[item.who]!, { taskId: task.id, summary: 'done' })
            assert.equal(result.accepted, true, JSON.stringify(result).slice(0, 400))
          }
        then = () => {
          if (item.do === 'complete') task.done = true
          else task.owner = null
          held[item.who] = []
        }
      }
      if (allowed) {
        await act()
        then()
        taken++
      } else {
        await assert.rejects(act, (error) => !(error instanceof assert.AssertionError), `${JSON.stringify(item)} should be refused`)
        refused++
      }

      const { snapshot } = await coord.readExternalProtocolStatus(lead)
      const now = Date.now()
      const locks = snapshot!.locks.filter((lock) => lock.status === 'active' && Date.parse(lock.leaseExpiresAt) > now)
      for (const [index, lock] of locks.entries()) {
        for (const other of locks.slice(index + 1))
          if (other.agentId !== lock.agentId) assert.ok(!lockPathsOverlap(lock.path, other.path), `${lock.path} and ${other.path} are held by two teammates`)
        const owner = snapshot!.tasks.find((one) => one.id === lock.taskId)
        assert.ok(owner && owner.ownerAgentId === lock.agentId && owner.status !== 'completed', `a lock on ${lock.path} outlived its task`)
      }
      for (const one of tasks) {
        const shown = snapshot!.tasks.find((entry) => entry.id === one.id)!
        assert.equal(shown.status === 'completed', one.done, one.id)
        if (!one.done) assert.equal(shown.ownerAgentId ?? null, one.owner === null ? null : team[one.owner]!.agentId, one.id)
      }
    }
  },
  25,
)
assert.ok(taken > 100 && refused > 100, 'both answers are tried')
console.log(`Coordinator rules: ${taken} steps taken and ${refused} refused, all as the model says`)
process.exit(0)
