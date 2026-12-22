// INPUT_COUNT_RENDERS=1: which components render during a perf harness's timed window, and
// which state hooks of the components named in INPUT_COUNT_HOOKS changed (INPUT_COUNT_PROPS
// for props). A fiber rendered in a commit when it was visited after the previous commit and
// its props or hooks are new objects. Install before anything imports React.
type CountFiber = {
  tag: number; type: unknown; child: CountFiber | null; sibling: CountFiber | null; alternate: CountFiber | null
  memoizedProps: unknown; memoizedState: unknown; actualStartTime?: number; actualDuration?: number; _debugHookTypes?: string[] | null
}
const renderCounts = new Map<string, number>()
const hookCounts = new Map<string, number>()
/** Render time spent in each component itself, its host elements included and its child components not. */
const selfTimes = new Map<string, number>()
let countRendersNow = false
let countedCommits = 0
const isComponent = (node: CountFiber) => node.tag === 0 || node.tag === 11 || node.tag === 14 || node.tag === 15
/** Time in the nearest components below, for taking off their parent's. */
function componentTime(fiber: CountFiber | null, since: number): number {
  let total = 0
  for (let node = fiber; node; node = node.sibling) {
    if ((node.actualStartTime ?? -1) < since) continue
    total += isComponent(node) ? node.actualDuration ?? 0 : componentTime(node.child, since)
  }
  return total
}

/** Null unless asked for: the hook itself costs a walk of the tree per commit. */
export function installRenderCounts() {
  if (process.env.INPUT_COUNT_RENDERS !== '1') return null
  const hookNames = new Set((process.env.INPUT_COUNT_HOOKS ?? '').split(',').filter(Boolean))
  const propNames = new Set((process.env.INPUT_COUNT_PROPS ?? '').split(',').filter(Boolean))
  let lastCommitAt = -1
  let traceCommits = Number(process.env.INPUT_COUNT_TRACE ?? 0)
  let traceLine: string[] = []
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
        const shape = Array.isArray(value) ? `array(${value.length})`
          : value instanceof Set ? `set(${value.size})`
          : value instanceof Map ? `map(${value.size})`
          : typeof value === 'object' && value && 'runtime' in value && 'key' in value ? `ws:${String((value as { key: unknown }).key)}`
          : typeof value === 'object' && value ? `{${Object.keys(value).slice(0, 4).join(',')}}`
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
          selfTimes.set(name, (selfTimes.get(name) ?? 0) + (node.actualDuration ?? 0) - componentTime(node.child, lastCommitAt))
          if (alt && hookNames.has(name)) countHooks(name, node)
          // INPUT_COUNT_PROPS=Name: which props of that component changed when it re-rendered.
          if (alt && propNames.has(name) && alt.memoizedProps !== node.memoizedProps) {
            const before = alt.memoizedProps as Record<string, unknown>, after = node.memoizedProps as Record<string, unknown>
            const changed = Object.keys({ ...before, ...after }).filter(key => before?.[key] !== after?.[key])
            const key = `${name} props ${changed.join(',') || '(same values, new object)'}`
            hookCounts.set(key, (hookCounts.get(key) ?? 0) + 1)
          }
        }
      }
      if (visited) walk(node.child)
    }
  }
  ;(globalThis as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown }).__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), inject: () => 1, checkDCE() {},
    onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
    onCommitFiberRoot(_id: number, root: { current: CountFiber }) {
      if (countRendersNow) {
        countedCommits += 1
        traceLine = []
        walk(root.current)
        if (traceCommits > 0) { traceCommits -= 1; console.log(`TRACE commit ${countedCommits}: ${traceLine.join(' | ') || '(no root state changed)'}`) }
      }
      lastCommitAt = performance.now()
    },
  }
  return {
    start() { countRendersNow = true },
    stop() { countRendersNow = false },
    report(count: number, unit: string) {
      console.log(`RENDERS ${countedCommits} commits for ${count} ${unit}s (${(countedCommits / Math.max(count, 1)).toFixed(2)}/${unit})`)
      for (const [name, renders] of [...renderCounts].sort((a, b) => (selfTimes.get(b[0]) ?? 0) - (selfTimes.get(a[0]) ?? 0)).slice(0, Number(process.env.INPUT_COUNT_TOP ?? 30))) console.log(`  ${String(renders).padStart(7)}  ${(selfTimes.get(name) ?? 0).toFixed(1).padStart(8)}ms  ${name}`)
      for (const [key, changes] of [...hookCounts].sort((a, b) => b[1] - a[1])) console.log(`  hook ${String(changes).padStart(6)}  ${key}`)
    },
  }
}
