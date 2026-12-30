// Reference → edge resolution. Pure: the index feeds it a view of the repository.
//
// A reference is resolved by scope first and by name last. An edge found by scope is trusted; one found
// only because a name matched is marked `heuristic`, so a reader (and the impact walk) can tell them apart.
import type { EdgeKind, FileImport, GraphEdge, GraphNode, GraphRef, NodeKind } from './types'

export type ResolveWorld = {
  byName(name: string): readonly GraphNode[]
  node(id: string): GraphNode | undefined
  importsOf(path: string): readonly FileImport[]
  /** Qualified names of the types `qname` derives from, nearest first (best effort). */
  basesOf(qname: string): readonly string[]
}

const TYPE_KINDS = new Set<NodeKind>(['class', 'struct', 'record', 'interface', 'enum'])
const CALLABLE: ReadonlySet<NodeKind> = new Set(['function', 'method', 'constructor', 'class', 'struct', 'record'])
const CONSTRUCTIBLE: ReadonlySet<NodeKind> = new Set(['class', 'struct', 'record'])
const BASEABLE: ReadonlySet<NodeKind> = new Set(['class', 'struct', 'record', 'interface'])
/** Member names every runtime object has: `x.trim()` on an unknown receiver is not evidence of one repository's `trim`. */
const UBIQUITOUS_MEMBERS = new Set([
  'trim',
  'map',
  'filter',
  'forEach',
  'push',
  'pop',
  'slice',
  'splice',
  'join',
  'split',
  'get',
  'set',
  'has',
  'add',
  'delete',
  'clear',
  'keys',
  'values',
  'entries',
  'then',
  'catch',
  'finally',
  'toString',
  'includes',
  'indexOf',
  'find',
  'some',
  'every',
  'reduce',
  'replace',
  'test',
  'exec',
  'match',
  'now',
  'parse',
  'stringify',
  'number',
  'string',
  'boolean',
  'from',
  'of',
  'call',
  'apply',
  'bind',
  'assign',
  'close',
  'on',
  'off',
  'emit',
  'send',
  'write',
  'read',
  'end',
  'log',
  'error',
  'warn',
  'length',
  'next',
  'start',
  'stop',
  'run',
  'open',
  'init',
])
/** Receivers that are the language's own objects: `Date.now()` is never the repository's `now`. */
const GLOBAL_RECEIVERS = new Set([
  'Date',
  'Math',
  'JSON',
  'Object',
  'Array',
  'Promise',
  'Number',
  'String',
  'Boolean',
  'Map',
  'Set',
  'WeakMap',
  'Symbol',
  'Reflect',
  'console',
  'process',
  'Buffer',
  'window',
  'document',
])
/** Name-only matches beyond this many are noise, not a lead. */
export const HEURISTIC_MATCH_LIMIT = 8

const isCSharp = (path: string) => path.endsWith('.cs')
/** Languages that can call each other by name. A Rust `helper()` is never a TypeScript `helper`. */
const familyOf = (path: string) => {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  return /^(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(ext) ? 'js' : ext === 'pyi' ? 'py' : ext
}
const lastSegment = (name: string) => name.slice(name.lastIndexOf('.') + 1)

function kindsFor(ref: GraphRef): ReadonlySet<NodeKind> {
  if (ref.kind === 'new') return CONSTRUCTIBLE
  if (ref.kind === 'call') return CALLABLE
  return BASEABLE
}

function narrowByArity(candidates: GraphNode[], arity: number): GraphNode[] {
  if (arity < 0) return candidates
  const exact = candidates.filter((node) => node.arity < 0 || node.arity === arity)
  return exact.length ? exact : candidates
}

/** The simple name a qualifier stands for, following a `using X = A.B.C` alias. */
function qualifierType(qualifier: string, imports: readonly FileImport[]): string {
  const alias = imports.find((entry) => entry.alias === qualifier && !Object.hasOwn(entry.names, qualifier))
  return lastSegment(alias ? alias.spec : qualifier)
}

function ancestorsOf(world: ResolveWorld, qname: string): string[] {
  const seen = new Set<string>(),
    order: string[] = []
  let frontier = [qname]
  for (let depth = 0; depth < 5 && frontier.length; depth++) {
    const next: string[] = []
    for (const current of frontier)
      for (const base of world.basesOf(current))
        if (!seen.has(base)) {
          seen.add(base)
          order.push(base)
          next.push(base)
        }
    frontier = next
  }
  return order
}

function visibleNamespaces(from: GraphNode, imports: readonly FileImport[]): { namespaces: Set<string>; staticTypes: Set<string> } {
  const namespaces = new Set<string>(['', from.ns]),
    staticTypes = new Set<string>()
  // A namespace also sees its parents' members: A.B code sees A's types.
  for (let ns = from.ns; ns.includes('.');) {
    ns = ns.slice(0, ns.lastIndexOf('.'))
    namespaces.add(ns)
  }
  for (const entry of imports) (entry.isStatic ? staticTypes : namespaces).add(entry.spec)
  return { namespaces, staticTypes }
}

type Resolution = { targets: GraphNode[]; heuristic: boolean }

function resolveTargets(ref: GraphRef, from: GraphNode, world: ResolveWorld): Resolution {
  const imports = world.importsOf(ref.path)
  const kinds = kindsFor(ref)
  const family = familyOf(ref.path)
  const all = world.byName(ref.name).filter((node) => kinds.has(node.kind) && node.id !== from.id && familyOf(node.path) === family)
  // An import binds a local name to an exported one: `import { a as b }` makes `b()` a call of `a`.
  // (`hasOwn`: a call named `constructor` or `toString` must not find Object.prototype's.)
  const imported = imports.find((entry) => Object.hasOwn(entry.names, ref.name))
  const wanted = imported ? imported.names[ref.name] : ref.name
  const named = wanted === ref.name ? all : world.byName(wanted).filter((node) => kinds.has(node.kind) && familyOf(node.path) === family)
  if (!named.length) return { targets: [], heuristic: false }
  const settle = (list: GraphNode[], trusted: boolean): Resolution | null => {
    if (!list.length) return null
    const narrowed = narrowByArity(list, ref.arity)
    return { targets: narrowed, heuristic: !trusted || narrowed.length > 1 }
  }

  const memberCall = ref.kind === 'call' && from.container !== ''
  // 1. `this.x()` / `x()` inside a type: its own members, then those it inherits.
  if (ref.kind === 'call' && (ref.qualifier === '' || ref.qualifier === 'this' || ref.qualifier === 'base')) {
    const own = ref.qualifier === 'base' ? [] : named.filter((node) => node.container !== '' && node.container === from.container)
    const hit = settle(own, true)
    if (hit) return hit
    if (memberCall) {
      const inherited = new Set(ancestorsOf(world, from.container))
      const viaBase = settle(
        named.filter((node) => inherited.has(node.container)),
        true,
      )
      if (viaBase) return viaBase
    }
  }

  // 2. `Type.x()`: a member of the named type (statics, enum members, namespace imports).
  if (ref.kind === 'call' && ref.qualifier && ref.qualifier !== 'this' && ref.qualifier !== 'base') {
    const typeName = qualifierType(ref.qualifier, imports)
    const typeQnames = new Set(
      world
        .byName(typeName)
        .filter((node) => TYPE_KINDS.has(node.kind))
        .map((node) => node.qname),
    )
    const members = settle(
      named.filter((node) => typeQnames.has(node.container)),
      true,
    )
    if (members) return members
    const namespaceImport = imports.find((entry) => entry.alias === ref.qualifier && entry.resolvedPath)
    const viaNamespace =
      namespaceImport &&
      settle(
        named.filter((node) => node.path === namespaceImport.resolvedPath),
        true,
      )
    if (viaNamespace) return viaNamespace
    // Reached through an object of unknown type: fall through to name-only.
  } else {
    // 3. What the file can see: its own file, its imports, its namespace and `using`s.
    if (isCSharp(ref.path)) {
      const { namespaces, staticTypes } = visibleNamespaces(from, imports)
      // A type is visible through its namespace; a member only through `using static` of its type.
      const visible = named.filter((node) => (TYPE_KINDS.has(node.kind) ? namespaces.has(node.ns) : staticTypes.has(node.container)))
      const hit = settle(visible, true)
      if (hit) return hit
    } else {
      const paths = new Set<string>([ref.path])
      for (const entry of imports) if (entry.resolvedPath && (imported ? entry === imported : true)) paths.add(entry.resolvedPath)
      const hit = settle(
        named.filter((node) => node.container === '' && paths.has(node.path)),
        true,
      )
      if (hit) return hit
    }
  }

  // 4. Name only. A member call on an unknown receiver is evidence only when the name is distinctive.
  if (
    ref.kind === 'call' &&
    ref.qualifier &&
    ref.qualifier !== 'this' &&
    ref.qualifier !== 'base' &&
    (GLOBAL_RECEIVERS.has(ref.qualifier) || UBIQUITOUS_MEMBERS.has(ref.name))
  )
    return { targets: [], heuristic: true }
  if (named.length > HEURISTIC_MATCH_LIMIT) return { targets: [], heuristic: true }
  const members =
    ref.kind === 'call' && ref.qualifier && ref.qualifier !== 'this' && ref.qualifier !== 'base'
      ? named.filter((node) => node.container !== '' || node.kind === 'class')
      : named
  return { targets: narrowByArity(members, ref.arity), heuristic: true }
}

/** C# does not say which base is a class and which an interface; the target does. */
function edgeKindFor(ref: GraphRef, from: GraphNode, target: GraphNode): EdgeKind {
  if (ref.kind === 'call' || ref.kind === 'new') return 'calls'
  if (ref.kind === 'implements') return 'implements'
  return target.kind === 'interface' && from.kind !== 'interface' ? 'implements' : 'extends'
}

export function resolveRef(ref: GraphRef, world: ResolveWorld): GraphEdge[] {
  const from = world.node(ref.fromId)
  if (!from) return []
  const { targets, heuristic } = resolveTargets(ref, from, world)
  const seen = new Set<string>(),
    edges: GraphEdge[] = []
  for (const target of targets) {
    // A partial type has one declaration per file; a reference to it is one edge, to the first, not one per half.
    // Overloads share a qname too but differ in arity, so they stay apart.
    const key = `${target.qname}|${target.arity}|${edgeKindFor(ref, from, target)}`
    if (seen.has(key) || target.id === from.id) continue
    seen.add(key)
    edges.push({ fromId: from.id, toId: target.id, kind: edgeKindFor(ref, from, target), heuristic, line: ref.line })
  }
  return edges
}
