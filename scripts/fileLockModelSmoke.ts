// Every order in which processes can take the steps of a file lock (`lib/fileLock.ts`), not a sample of them: two are
// never inside at once, and from every point all of them can still finish. One process may die at any step, and may
// have died before. Not covered: a second one dying in the middle of clearing the first one's lock, and a living
// holder that is stopped for over FILE_LOCK_STALE_MS (it cannot renew its lock).
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { FILE_LOCK_STALE_MS, takeLock, withFileLock, withFileLockSync, type LockSteps } from '../lib/fileLock'

type Answer = boolean | null
/** `answers`: what a process has been told since it last began, which is all that it knows. */
type Process = { at: 'taking' | 'inside' | 'finished' | 'dead'; answers: Answer[] }
type State = { files: Record<string, 'held' | 'left'>; owners: Record<string, number>; processes: Process[]; deaths: number }

function check(take: (lock: string) => LockSteps, processes: number, left: boolean, deaths: number): { states: number; fault: string | null } {
  const start: State = {
    files: left ? { L: 'left' } : {},
    owners: {},
    processes: Array.from({ length: processes }, () => ({ at: 'taking', answers: [] })),
    deaths,
  }
  const keyOf = (state: State) => JSON.stringify([Object.entries(state.files).sort(), Object.entries(state.owners).sort(), state.processes, state.deaths])
  const seen = new Map<string, { state: State; from: string[]; how: string; before: string | null }>()
  const queue = [keyOf(start)]
  seen.set(queue[0]!, { state: start, from: [], how: 'start', before: null })
  const story = (key: string | null): string => {
    const steps: string[] = []
    for (; key; key = seen.get(key)!.before) steps.unshift(seen.get(key)!.how)
    return steps.join('\n  ')
  }
  for (let index = 0; index < queue.length; index++) {
    const key = queue[index]!
    const { state } = seen.get(key)!
    const go = (how: string, change: (next: State) => void) => {
      const next = structuredClone(state)
      change(next)
      const to = keyOf(next)
      const known = seen.get(to)
      if (known) known.from.push(key)
      else {
        seen.set(to, { state: next, from: [key], how, before: key })
        queue.push(to)
      }
    }
    if (state.processes.filter((process) => process.at === 'inside').length > 1) return { states: seen.size, fault: `two inside at once:\n  ${story(key)}` }
    state.processes.forEach((process, who) => {
      if (process.at === 'finished' || process.at === 'dead') return
      if (state.deaths > 0)
        go(`${who} dies`, (next) => {
          next.deaths--
          next.processes[who] = { at: 'dead', answers: [] }
          for (const [file, owner] of Object.entries(next.owners))
            if (owner === who) {
              next.files[file] = 'left'
              delete next.owners[file]
            }
        })
      if (process.at === 'inside') {
        go(`${who} is done, and removes L`, (next) => {
          next.processes[who] = { at: 'finished', answers: [] }
          delete next.files.L
          delete next.owners.L
        })
        return
      }
      const steps = take('L')
      let asked = steps.next()
      for (const answer of process.answers) asked = steps.next(answer)
      if (asked.done) throw new Error('a process that is in should be inside')
      const step = asked.value
      const file = step.do === 'wait' ? '' : step.file
      const answer: Answer =
        step.do === 'create' ? !(file in state.files) : step.do === 'dead' ? (file in state.files ? state.files[file] === 'left' : null) : true
      go(`${who}: ${step.do} ${file} -> ${answer}`, (next) => {
        if (step.do === 'create' && answer) {
          next.files[file] = 'held'
          next.owners[file] = who
        } else if (step.do === 'remove') {
          delete next.files[file]
          delete next.owners[file]
        }
        const after = steps.next(answer)
        // Asking for the lock itself is always the start of another go.
        const again = !after.done && after.value.do === 'create' && after.value.file === 'L'
        next.processes[who] = after.done ? { at: 'inside', answers: [] } : { at: 'taking', answers: again ? [] : [...process.answers, answer] }
      })
    })
  }
  const canFinish = new Set(queue.filter((key) => seen.get(key)!.state.processes.every((process) => process.at === 'finished' || process.at === 'dead')))
  for (const key of canFinish) for (const from of seen.get(key)!.from) canFinish.add(from)
  const stuck = queue.find((key) => !canFinish.has(key))
  return { states: seen.size, fault: stuck ? `cannot finish:\n  ${story(stuck)}` : null }
}

/** As it was until December 2026: two processes that find the same dead lock can both get in. */
function* takeLockBefore(lock: string): LockSteps {
  for (;;) {
    if (yield { do: 'create', file: lock }) return
    if (yield { do: 'dead', file: lock }) yield { do: 'remove', file: lock }
    else yield { do: 'wait' }
  }
}
assert.match(check(takeLockBefore, 2, true, 0).fault ?? '', /two inside at once/, 'the check finds the fault it was written for')

let states = 0
for (const [processes, left, deaths] of [
  [3, true, 0],
  [3, false, 1],
  [4, true, 0],
] as const) {
  const result = check(takeLock, processes, left, deaths)
  assert.equal(result.fault, null, `${processes} processes, lock ${left ? 'left behind' : 'free'}, ${deaths} dying`)
  states += result.states
}

// The same steps on a real disk.
const folder = mkdtempSync(path.join(tmpdir(), 'file-lock-'))
try {
  const target = path.join(folder, 'state.json')
  writeFileSync(target, '0')
  writeFileSync(`${target}.lock`, '')
  const old = new Date(Date.now() - 2 * FILE_LOCK_STALE_MS)
  utimesSync(`${target}.lock`, old, old)
  await Promise.all(
    Array.from({ length: 20 }, () =>
      withFileLock(target, async () => {
        const value = Number(readFileSync(target, 'utf8'))
        await new Promise((resolve) => setTimeout(resolve, 1))
        writeFileSync(target, String(value + 1))
      }),
    ),
  )
  assert.equal(readFileSync(target, 'utf8'), '20', 'no write is lost')
  // A holder that takes its time keeps the lock; until December 2026 it was taken from it after three seconds.
  let inside = false
  const slow = withFileLock(target, async () => {
    inside = true
    await new Promise((resolve) => setTimeout(resolve, 4_000))
    inside = false
  })
  await new Promise((resolve) => setTimeout(resolve, 50))
  await withFileLock(target, async () => assert.equal(inside, false, 'a second one waits for a slow first one'))
  await slow
  // On the way out there is no time: it goes ahead without the lock, and leaves the other's where it is.
  await withFileLock(target, async () => {
    const started = Date.now()
    let ran = false
    withFileLockSync(target, () => (ran = true), 60)
    const waited = Date.now() - started
    assert.ok(ran && waited >= 60 && waited < 2_000, `waited ${waited}ms`)
    assert.ok(existsSync(`${target}.lock`), 'the lock of the other is still there')
  })
  // Somewhere that cannot be written says so, and does not wait for ever.
  const nowhere = path.join(folder, 'missing', 'state.json')
  await assert.rejects(
    withFileLock(nowhere, async () => {}),
    /ENOENT/,
  )
  assert.throws(() => withFileLockSync(nowhere, () => {}), /ENOENT/)
  withFileLockSync(target, () => assert.ok(existsSync(`${target}.lock`)))
  assert.ok(!existsSync(`${target}.lock`) && !existsSync(`${target}.lock.takeover`), 'nothing is left behind')
} finally {
  rmSync(folder, { recursive: true, force: true })
}
console.log(`File lock: every order of its steps holds (${states} situations)`)
