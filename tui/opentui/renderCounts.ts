// INPUT_COUNT_RENDERS=1: which components render during a perf harness's timed window, and
// which state hooks of the components named in INPUT_COUNT_HOOKS changed (INPUT_COUNT_PROPS
// for props). A fiber rendered in a commit when it was visited after the previous commit and
// its props or hooks are new objects. Install before anything imports React.
// INPUT_COUNT_SETS=1 also lists who set state, and whether to an equal value.
import { createRequire } from 'node:module'

type CountFiber = {
  tag: number
  flags?: number
  type: unknown
  child: CountFiber | null
  sibling: CountFiber | null
  alternate: CountFiber | null
  memoizedProps: unknown
  memoizedState: unknown
  actualStartTime?: number
  actualDuration?: number
  _debugHookTypes?: string[] | null
}
const renderCounts = new Map<string, number>()
const hookCounts = new Map<string, number>()
/** Render time spent in each component itself, its host elements included and its child components not. */
const selfTimes = new Map<string, number>()
/** Renders, and their time, after which nothing below the component differed on screen. */
const wasted = new Map<string, { renders: number; ms: number }>()
let countRendersNow = false
let countedCommits = 0
const isComponent = (node: CountFiber) => node.tag === 0 || node.tag === 11 || node.tag === 14 || node.tag === 15
/** Time in the nearest components below, for taking off their parent's. */
function componentTime(fiber: CountFiber | null, since: number): number {
  let total = 0
  for (let node = fiber; node; node = node.sibling) {
    if ((node.actualStartTime ?? -1) < since) continue
    total += isComponent(node) ? (node.actualDuration ?? 0) : componentTime(node.child, since)
  }
  return total
}

const sameValue = (a: unknown, b: unknown, depth = 0): boolean => {
  if (Object.is(a, b) || (typeof a === 'function' && typeof b === 'function')) return true
  if (depth > 3 || !a || !b || typeof a !== 'object' || typeof b !== 'object' || (a as object).constructor !== (b as object).constructor) return false
  const x = a as Record<string, unknown>,
    y = b as Record<string, unknown>,
    keys = Object.keys(x)
  return keys.length === Object.keys(y).length && keys.every((key) => sameValue(x[key], y[key], depth + 1))
}
/** Whether a commit changed any renderable under this fiber: one added, removed, or given a different prop. */
function drewSomething(fiber: CountFiber, since: number): boolean {
  if (!fiber.alternate || (fiber.flags ?? 0) & 2 || (fiber as { deletions?: unknown[] | null }).deletions?.length) return true
  if (typeof fiber.type === 'string') {
    const before = (fiber.alternate.memoizedProps ?? {}) as Record<string, unknown>,
      after = (fiber.memoizedProps ?? {}) as Record<string, unknown>
    if (before !== after)
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) if (key !== 'children' && !sameValue(before[key], after[key])) return true
  } else if (fiber.tag === 6 && fiber.alternate.memoizedProps !== fiber.memoizedProps) return true
  for (let node = fiber.child; node; node = node.sibling) if ((node.actualStartTime ?? -1) >= since && drewSomething(node, since)) return true
  return false
}

/** Null unless asked for: the hook itself costs a walk of the tree per commit. */
export function installRenderCounts() {
  if (process.env.INPUT_COUNT_RENDERS !== '1') return null
  const hookNames = new Set((process.env.INPUT_COUNT_HOOKS ?? '').split(',').filter(Boolean))
  const propNames = new Set((process.env.INPUT_COUNT_PROPS ?? '').split(',').filter(Boolean))
  let lastCommitAt = -1
  let traceCommits = Number(process.env.INPUT_COUNT_TRACE ?? 0)
  let traceLine: string[] = []
  let traceNames: string[] = []
  const nameOf = (type: unknown): string | null => {
    const t = type as { displayName?: string; name?: string; type?: unknown; render?: unknown } | null
    if (typeof type === 'function') return (t?.displayName ?? t?.name) || null
    if (t && typeof t === 'object') return nameOf(t.type ?? t.render)
    return null
  }
  const countHooks = (name: string, fiber: CountFiber) => {
    type Hook = { memoizedState: unknown; queue: unknown; next: Hook | null } | null
    let hook = fiber.memoizedState as Hook
    let previous = fiber.alternate?.memoizedState as Hook
    for (let index = 0; hook; index += 1) {
      if (hook.queue && previous && hook.memoizedState !== previous.memoizedState) {
        const value = hook.memoizedState
        const shape = Array.isArray(value)
          ? `array(${value.length})`
          : value instanceof Set
            ? `set(${value.size})`
            : value instanceof Map
              ? `map(${value.size})`
              : typeof value === 'object' && value && 'runtime' in value && 'key' in value
                ? `ws:${String((value as { key: unknown }).key)}`
                : typeof value === 'object' && value
                  ? `{${Object.keys(value).slice(0, 4).join(',')}}`
                  : String(JSON.stringify(value)).slice(0, 40)
        const key = `${name}#${index} ${fiber._debugHookTypes?.[index] ?? ''} ${shape}`
        hookCounts.set(key, (hookCounts.get(key) ?? 0) + 1)
        if (traceCommits > 0) traceLine.push(key.replace(`${name}#`, '#'))
      }
      hook = hook.next
      previous = previous?.next ?? null
    }
  }
  const walk = (fiber: CountFiber | null) => {
    for (let node = fiber; node; node = node.sibling) {
      const visited = (node.actualStartTime ?? -1) >= lastCommitAt
      if (visited && (node.tag === 0 || node.tag === 11 || node.tag === 14 || node.tag === 15)) {
        const alt = node.alternate
        if (!alt || alt.memoizedProps !== node.memoizedProps || alt.memoizedState !== node.memoizedState) {
          const name = nameOf(node.type) ?? '(anonymous)'
          renderCounts.set(name, (renderCounts.get(name) ?? 0) + 1)
          if (traceCommits > 0) traceNames.push(name)
          selfTimes.set(name, (selfTimes.get(name) ?? 0) + (node.actualDuration ?? 0) - componentTime(node.child, lastCommitAt))
          if (alt && !drewSomething(node, lastCommitAt)) {
            const entry = wasted.get(name) ?? { renders: 0, ms: 0 }
            entry.renders += 1
            entry.ms += (node.actualDuration ?? 0) - componentTime(node.child, lastCommitAt)
            wasted.set(name, entry)
          }
          if (alt && hookNames.has(name)) countHooks(drewSomething(node, lastCommitAt) ? name : `IDLE ${name}`, node)
          // INPUT_COUNT_PROPS=Name: which props of that component changed when it re-rendered.
          if (alt && propNames.has(name) && alt.memoizedProps !== node.memoizedProps) {
            const before = alt.memoizedProps as Record<string, unknown>,
              after = node.memoizedProps as Record<string, unknown>
            const changed = Object.keys({ ...before, ...after }).filter((key) => before?.[key] !== after?.[key])
            const key = `${name} props ${changed.join(',') || '(same values, new object)'}`
            hookCounts.set(key, (hookCounts.get(key) ?? 0) + 1)
          }
        }
      }
      if (visited) walk(node.child)
    }
  }
  // INPUT_COUNT_SETS=1: who called a state setter, and whether it held an equal value. React often
  // renders the component once more for an equal one before it can tell.
  const setCounts = new Map<string, number>()
  if (process.env.INPUT_COUNT_SETS === '1') {
    type Setter = (action: unknown) => void
    const react = createRequire(import.meta.url)('react') as { useState(initial: unknown): [unknown, Setter] }
    const { useState } = react
    const wrapped = new WeakMap<Setter, { set: Setter; value: unknown }>()
    react.useState = (initial) => {
      const [value, set] = useState(initial)
      let held = wrapped.get(set)
      if (!held) {
        const entry = (held = {
          value,
          set: (action: unknown) => {
            if (countRendersNow) {
              const next = typeof action === 'function' ? (action as (value: unknown) => unknown)(entry.value) : action
              const from = (new Error().stack ?? '')
                .split('\n')
                .slice(2, 6)
                .map((line) =>
                  line
                    .trim()
                    .replace(/^at /, '')
                    .replace(/\(?\/.*\/(?=[^/]+$)/, ''),
                )
                .join(' < ')
              const key = `${Object.is(next, entry.value) ? 'same' : 'new '} ${from}`
              setCounts.set(key, (setCounts.get(key) ?? 0) + 1)
            }
            set(action)
          },
        })
        wrapped.set(set, entry)
      }
      held.value = value
      return [value, held.set]
    }
  }
  ;(globalThis as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown }).__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE() {},
    onScheduleFiberRoot() {},
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onCommitFiberRoot(_id: number, root: { current: CountFiber }) {
      if (countRendersNow) {
        countedCommits += 1
        traceLine = []
        traceNames = []
        walk(root.current)
        if (traceCommits > 0) {
          traceCommits -= 1
          console.log(`TRACE commit ${countedCommits}: ${traceLine.join(' | ') || '(no root state changed)'} [${traceNames.slice(0, 12).join(' ')}]`)
        }
      }
      lastCommitAt = performance.now()
    },
  }
  return {
    start() {
      countRendersNow = true
    },
    stop() {
      countRendersNow = false
    },
    reset() {
      countedCommits = 0
      renderCounts.clear()
      selfTimes.clear()
      wasted.clear()
      hookCounts.clear()
    },
    totals() {
      return { commits: countedCommits, renders: [...renderCounts], self: selfTimes, wasted }
    },
    report(count: number, unit: string) {
      console.log(`RENDERS ${countedCommits} commits for ${count} ${unit}s (${(countedCommits / Math.max(count, 1)).toFixed(2)}/${unit})`)
      for (const [name, renders] of [...renderCounts]
        .sort((a, b) => (selfTimes.get(b[0]) ?? 0) - (selfTimes.get(a[0]) ?? 0))
        .slice(0, Number(process.env.INPUT_COUNT_TOP ?? 30)))
        console.log(
          `  ${String(renders).padStart(7)}  ${(selfTimes.get(name) ?? 0).toFixed(1).padStart(8)}ms  ${name}${wasted.has(name) ? `  (nothing changed ${wasted.get(name)!.renders}, ${wasted.get(name)!.ms.toFixed(1)}ms)` : ''}`,
        )
      for (const [key, changes] of [...hookCounts].sort((a, b) => b[1] - a[1])) console.log(`  hook ${String(changes).padStart(6)}  ${key}`)
      for (const [key, sets] of [...setCounts].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  set ${String(sets).padStart(6)}  ${key}`)
    },
  }
}
