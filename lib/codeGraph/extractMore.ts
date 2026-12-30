// Python, Go and Rust walkers. Same output as the TypeScript and C# ones; resolution has no import graph for
// these languages yet, so a call resolves by its own file and container first and by name only after that
// (and a name-only link is marked `~`, never presented as scoped).
import { SAFE_QUALIFIER, countNamed, field, named, type Builder, type Scope } from './extractKit'
import type { TsNode } from './parse'
import type { GraphNode, NodeKind } from './types'

const lastSegment = (text: string, separator: RegExp) => text.split(separator).filter(Boolean).pop() ?? ''
/** A receiver (`self`, `this`, a Go receiver variable) means "my own members": no qualifier. */
const receiverOr = (text: string | undefined, receivers: ReadonlySet<string>) => (!text || receivers.has(text) || !SAFE_QUALIFIER.test(text) ? '' : text)

// ───────────────────────────── Python ─────────────────────────────

const PY_SELF = new Set(['self', 'cls', 'super()'])

function pyCalls(b: Builder, node: TsNode, scope: Scope) {
  if (node.type === 'call') {
    const callee = field(node, 'function'),
      args = countNamed(field(node, 'arguments'))
    if (callee?.type === 'identifier') b.ref(scope, node, 'call', callee.text, '', args)
    else if (callee?.type === 'attribute')
      b.ref(scope, node, 'call', field(callee, 'attribute')?.text ?? '', receiverOr(field(callee, 'object')?.text, PY_SELF), args)
  }
  for (const child of named(node)) {
    // A nested def or class is part of the enclosing behaviour, not a symbol of its own here.
    pyCalls(b, child, scope)
  }
}

function pyImport(b: Builder, node: TsNode) {
  const add = (spec: string, alias: string, names: Record<string, string>) =>
    b.imports.push({ path: b.path, spec, alias, names, isStatic: false, resolvedPath: '' })
  if (node.type === 'import_statement') {
    for (const item of named(node)) {
      if (item.type === 'aliased_import') add(field(item, 'name')?.text ?? '', field(item, 'alias')?.text ?? '', Object.create(null))
      else if (item.type === 'dotted_name') add(item.text, '', Object.create(null))
    }
    return
  }
  const module = field(node, 'module_name')?.text ?? ''
  const names: Record<string, string> = Object.create(null)
  for (const item of named(node)) {
    if (item === field(node, 'module_name')) continue
    if (item.type === 'aliased_import') names[field(item, 'alias')?.text ?? ''] = field(item, 'name')?.text ?? ''
    else if (item.type === 'dotted_name' || item.type === 'identifier') names[item.text] = item.text
  }
  add(module, '', names)
}

function pyDefinition(b: Builder, node: TsNode, scope: Scope) {
  const name = field(node, 'name')?.text
  const body = field(node, 'body')
  if (!name) return
  const exported = !name.startsWith('_')
  if (node.type === 'class_definition') {
    const created = b.node(node, {
      kind: 'class',
      name,
      qname: scope.container ? `${scope.container}.${name}` : name,
      container: scope.container,
      ns: '',
      exported,
      body,
    })
    for (const base of named(field(node, 'superclasses'))) {
      const text = base.type === 'attribute' ? field(base, 'attribute')?.text : base.type === 'identifier' ? base.text : ''
      if (text && text !== 'object') b.ref({ id: created.id, container: created.qname, ns: '' }, base, 'extends', text)
    }
    for (const member of named(body)) pyStatement(b, member, { id: created.id, container: created.qname, ns: '' })
    return
  }
  const inClass = scope.container !== ''
  const params = named(field(node, 'parameters')).filter((param) => !(inClass && PY_SELF.has(param.text.split(/[:=]/)[0]!.trim())))
  const created = b.node(node, {
    kind: inClass ? 'method' : 'function',
    name,
    qname: inClass ? `${scope.container}.${name}` : name,
    container: scope.container,
    ns: '',
    arity: params.length,
    exported,
    body,
  })
  if (body) pyCalls(b, body, { id: created.id, container: scope.container, ns: '' })
}

function pyStatement(b: Builder, node: TsNode, scope: Scope) {
  switch (node.type) {
    case 'function_definition':
    case 'class_definition':
      pyDefinition(b, node, scope)
      break
    case 'decorated_definition': {
      const inner = field(node, 'definition')
      if (inner) pyDefinition(b, inner, scope)
      break
    }
    case 'import_statement':
    case 'import_from_statement':
      pyImport(b, node)
      break
    default:
      pyCalls(b, node, scope)
  }
}

export function extractPython(b: Builder, root: TsNode, scope: Scope) {
  for (const node of named(root)) pyStatement(b, node, scope)
}

// ───────────────────────────── Go ─────────────────────────────

const exportedGo = (name: string) => /^\p{Lu}/u.test(name)

function goCalls(b: Builder, node: TsNode, scope: Scope, receivers: ReadonlySet<string>) {
  if (node.type === 'call_expression') {
    const callee = field(node, 'function'),
      args = countNamed(field(node, 'arguments'))
    if (callee?.type === 'identifier') b.ref(scope, node, 'call', callee.text, '', args)
    else if (callee?.type === 'selector_expression')
      b.ref(scope, node, 'call', field(callee, 'field')?.text ?? '', receiverOr(field(callee, 'operand')?.text, receivers), args)
  } else if (node.type === 'composite_literal') {
    const type = field(node, 'type')
    const name = type?.type === 'qualified_type' ? field(type, 'name')?.text : type?.type === 'type_identifier' ? type.text : ''
    if (name) b.ref(scope, node, 'new', name)
  }
  for (const child of named(node)) goCalls(b, child, scope, receivers)
}

function goImports(b: Builder, node: TsNode) {
  for (const spec of node.descendantsOfType('import_spec')) {
    if (!spec) continue
    const path = field(spec, 'path')?.text.replace(/^["`]|["`]$/g, '') ?? ''
    if (path)
      b.imports.push({
        path: b.path,
        spec: path,
        alias: field(spec, 'name')?.text ?? lastSegment(path, /\//),
        names: Object.create(null),
        isStatic: false,
        resolvedPath: '',
      })
  }
}

export function extractGo(b: Builder, root: TsNode, scope: Scope) {
  for (const node of named(root)) {
    if (node.type === 'import_declaration') goImports(b, node)
    else if (node.type === 'function_declaration') {
      const name = field(node, 'name')?.text
      if (!name) continue
      const body = field(node, 'body')
      const created = b.node(node, {
        kind: 'function',
        name,
        qname: name,
        container: '',
        ns: '',
        arity: countNamed(field(node, 'parameters')),
        exported: exportedGo(name),
        body,
      })
      if (body) goCalls(b, body, { id: created.id, container: '', ns: '' }, new Set())
    } else if (node.type === 'method_declaration') {
      const name = field(node, 'name')?.text
      if (!name) continue
      const receiver = named(field(node, 'receiver'))[0]
      const owner =
        field(receiver ?? node, 'type')
          ?.text.replace(/^\*/, '')
          .replace(/\[.*$/, '') ?? ''
      const receiverName = field(receiver ?? node, 'name')?.text
      const body = field(node, 'body')
      const created = b.node(node, {
        kind: 'method',
        name,
        qname: owner ? `${owner}.${name}` : name,
        container: owner,
        ns: '',
        arity: countNamed(field(node, 'parameters')),
        exported: exportedGo(name),
        body,
      })
      if (body) goCalls(b, body, { id: created.id, container: owner, ns: '' }, new Set(receiverName ? [receiverName] : []))
    } else if (node.type === 'type_declaration') {
      for (const spec of named(node)) {
        if (spec.type !== 'type_spec' && spec.type !== 'type_alias') continue
        const name = field(spec, 'name')?.text
        if (!name) continue
        const type = field(spec, 'type')
        const kind: NodeKind = type?.type === 'struct_type' ? 'struct' : type?.type === 'interface_type' ? 'interface' : 'type_alias'
        b.node(spec, { kind, name, qname: name, container: '', ns: '', exported: exportedGo(name) })
      }
    }
  }
}

// ───────────────────────────── Rust ─────────────────────────────

const RUST_SELF = new Set(['self', 'Self'])

function rustCalls(b: Builder, node: TsNode, scope: Scope) {
  if (node.type === 'call_expression') {
    const callee = field(node, 'function'),
      args = countNamed(field(node, 'arguments'))
    if (callee?.type === 'identifier') b.ref(scope, node, 'call', callee.text, '', args)
    else if (callee?.type === 'scoped_identifier')
      b.ref(scope, node, 'call', field(callee, 'name')?.text ?? '', receiverOr(lastSegment(field(callee, 'path')?.text ?? '', /::/), RUST_SELF), args)
    else if (callee?.type === 'field_expression')
      b.ref(scope, node, 'call', field(callee, 'field')?.text ?? '', receiverOr(field(callee, 'value')?.text, RUST_SELF), args)
  } else if (node.type === 'method_call_expression') {
    b.ref(
      scope,
      node,
      'call',
      field(node, 'name')?.text ?? '',
      receiverOr(field(node, 'value')?.text ?? field(node, 'receiver')?.text, RUST_SELF),
      countNamed(field(node, 'arguments')),
    )
  } else if (node.type === 'struct_expression') {
    const name = lastSegment(field(node, 'name')?.text ?? '', /::/)
    if (name) b.ref(scope, node, 'new', name)
  }
  for (const child of named(node)) rustCalls(b, child, scope)
}

function rustUse(b: Builder, argument: TsNode | null, prefix: string) {
  if (!argument) return
  const join = (tail: string) => (prefix ? `${prefix}::${tail}` : tail)
  switch (argument.type) {
    case 'use_list':
      for (const item of named(argument)) rustUse(b, item, prefix)
      break
    case 'scoped_use_list':
      rustUse(b, field(argument, 'list'), join(field(argument, 'path')?.text ?? ''))
      break
    case 'use_as_clause': {
      const full = join(field(argument, 'path')?.text ?? '')
      b.imports.push({
        path: b.path,
        spec: full.slice(0, full.lastIndexOf('::') + 1 ? full.lastIndexOf('::') : 0),
        alias: '',
        names: Object.assign(Object.create(null), { [field(argument, 'alias')?.text ?? '']: lastSegment(full, /::/) }),
        isStatic: false,
        resolvedPath: '',
      })
      break
    }
    default: {
      const full = join(argument.text),
        leaf = lastSegment(full, /::/)
      if (leaf && leaf !== '*')
        b.imports.push({
          path: b.path,
          spec: full.includes('::') ? full.slice(0, full.lastIndexOf('::')) : '',
          alias: '',
          names: Object.assign(Object.create(null), { [leaf]: leaf }),
          isStatic: false,
          resolvedPath: '',
        })
    }
  }
}

function rustFunction(b: Builder, node: TsNode, owner: string, exported: boolean): GraphNode | null {
  const name = field(node, 'name')?.text
  if (!name) return null
  const params = named(field(node, 'parameters')).filter((param) => param.type !== 'self_parameter')
  const body = field(node, 'body')
  const created = b.node(node, {
    kind: owner ? 'method' : 'function',
    name,
    qname: owner ? `${owner}.${name}` : name,
    container: owner,
    ns: '',
    arity: params.length,
    exported,
    body,
  })
  if (body) rustCalls(b, body, { id: created.id, container: owner, ns: '' })
  return created
}

function rustItems(b: Builder, nodes: readonly TsNode[], scope: Scope) {
  for (const node of nodes) {
    const exported = named(node).some((child) => child.type === 'visibility_modifier')
    switch (node.type) {
      case 'use_declaration':
        rustUse(b, field(node, 'argument'), '')
        break
      case 'function_item':
        rustFunction(b, node, '', exported)
        break
      case 'struct_item':
      case 'enum_item':
      case 'union_item': {
        const name = field(node, 'name')?.text
        if (name) b.node(node, { kind: node.type === 'enum_item' ? 'enum' : 'struct', name, qname: name, container: '', ns: '', exported })
        break
      }
      case 'trait_item': {
        const name = field(node, 'name')?.text
        if (!name) break
        const trait = b.node(node, { kind: 'interface', name, qname: name, container: '', ns: '', exported })
        for (const member of named(field(node, 'body')))
          if (member.type === 'function_item' || member.type === 'function_signature_item') rustFunction(b, member, trait.qname, exported)
        break
      }
      case 'type_item': {
        const name = field(node, 'name')?.text
        if (name) b.node(node, { kind: 'type_alias', name, qname: name, container: '', ns: '', exported })
        break
      }
      case 'impl_item': {
        const typeNode = field(node, 'type')
        const owner = lastSegment(typeNode?.type === 'generic_type' ? (field(typeNode, 'type')?.text ?? '') : (typeNode?.text ?? ''), /::/)
        if (!owner) break
        const traitNode = field(node, 'trait')
        const trait = traitNode ? lastSegment(traitNode.type === 'generic_type' ? (field(traitNode, 'type')?.text ?? '') : traitNode.text, /::/) : ''
        const target = b.nodes.find((candidate) => candidate.qname === owner && (candidate.kind === 'struct' || candidate.kind === 'enum'))
        if (trait && target) b.ref({ id: target.id, container: '', ns: '' }, node, 'implements', trait)
        for (const member of named(field(node, 'body')))
          if (member.type === 'function_item')
            rustFunction(b, member, owner, named(member).some((child) => child.type === 'visibility_modifier') || trait !== '')
        break
      }
      case 'mod_item':
        rustItems(b, named(field(node, 'body')), scope)
        break
      default:
        rustCalls(b, node, scope)
    }
  }
}

export function extractRust(b: Builder, root: TsNode, scope: Scope) {
  rustItems(b, named(root), scope)
}
