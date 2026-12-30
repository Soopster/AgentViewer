// AST → nodes, references and imports. One walker per language family; resolution is a separate
// step (resolve.ts) because it needs the whole repository.
import { Builder, clip, countNamed, field, named, qualifierOf, simpleName, type Scope } from './extractKit'
import { withParsedTree, type TsNode } from './parse'
import { extractGo, extractPython, extractRust } from './extractMore'
import type { CodeGraphLanguage, ExtractedFile, GraphNode, NodeKind, RefKind } from './types'

// ───────────────────────────── TypeScript / JavaScript ─────────────────────────────

const TS_FUNCTION_VALUES = new Set(['arrow_function', 'function_expression', 'function', 'generator_function'])

function tsVisitCalls(b: Builder, node: TsNode, scope: Scope) {
  if (node.type === 'call_expression') {
    const callee = field(node, 'function')
    if (callee?.type === 'identifier') b.ref(scope, node, 'call', callee.text, '', countNamed(field(node, 'arguments')))
    else if (callee?.type === 'member_expression')
      b.ref(scope, node, 'call', simpleName(field(callee, 'property')), qualifierOf(field(callee, 'object')), countNamed(field(node, 'arguments')))
  } else if (node.type === 'new_expression') {
    b.ref(scope, node, 'new', simpleName(field(node, 'constructor')), '', countNamed(field(node, 'arguments')))
  }
  for (const child of named(node)) tsVisitCalls(b, child, scope)
}

function tsHeritage(b: Builder, heritage: TsNode, scope: Scope) {
  let sawClause = false
  for (const clause of named(heritage)) {
    if (clause.type === 'extends_clause') {
      sawClause = true
      const first = named(clause).find((child) => child.type !== 'type_arguments')
      b.ref(scope, clause, 'extends', simpleName(first ?? null))
    } else if (clause.type === 'implements_clause') {
      sawClause = true
      for (const type of named(clause)) if (type.type !== 'type_arguments') b.ref(scope, type, 'implements', simpleName(type))
    }
  }
  // JavaScript has no clauses: the heritage holds the superclass expression directly.
  if (!sawClause && named(heritage)[0]) b.ref(scope, heritage, 'extends', simpleName(named(heritage)[0]))
}

function tsClassMembers(b: Builder, body: TsNode, owner: GraphNode, exported: boolean) {
  const scope: Scope = { id: owner.id, container: owner.qname, ns: '' }
  for (const member of named(body)) {
    if (member.type === 'method_definition' || member.type === 'method_signature' || member.type === 'abstract_method_signature') {
      const name = simpleName(field(member, 'name'))
      if (!name) continue
      const method = b.node(member, {
        kind: name === 'constructor' ? 'constructor' : 'method',
        name,
        qname: `${owner.qname}.${name}`,
        container: owner.qname,
        ns: '',
        arity: countNamed(field(member, 'parameters')),
        exported,
        body: field(member, 'body'),
      })
      const methodBody = field(member, 'body')
      if (methodBody) tsVisitCalls(b, methodBody, { id: method.id, container: owner.qname, ns: '' })
    } else if (member.type === 'public_field_definition' || member.type === 'field_definition' || member.type === 'property_signature') {
      const name = simpleName(field(member, 'name') ?? field(member, 'property'))
      const value = field(member, 'value')
      if (!name) continue
      if (value && TS_FUNCTION_VALUES.has(value.type)) {
        const method = b.node(member, {
          kind: 'method',
          name,
          qname: `${owner.qname}.${name}`,
          container: owner.qname,
          ns: '',
          arity: countNamed(field(value, 'parameters')),
          exported,
          body: field(value, 'body'),
        })
        tsVisitCalls(b, value, { id: method.id, container: owner.qname, ns: '' })
      } else {
        b.node(member, { kind: 'field', name, qname: `${owner.qname}.${name}`, container: owner.qname, ns: '', exported })
        if (value) tsVisitCalls(b, value, scope)
      }
    } else tsVisitCalls(b, member, scope)
  }
}

function tsImport(b: Builder, node: TsNode) {
  const source = field(node, 'source')
  const spec = named(source).find((child) => child.type === 'string_fragment')?.text ?? source?.text.replace(/^['"]|['"]$/g, '') ?? ''
  if (!spec) return
  const names: Record<string, string> = Object.create(null)
  let alias = ''
  const clause = named(node).find((child) => child.type === 'import_clause')
  for (const part of named(clause) ?? []) {
    if (part.type === 'identifier') alias = part.text
    else if (part.type === 'namespace_import') alias = named(part)[0]?.text ?? alias
    else if (part.type === 'named_imports') {
      for (const specifier of named(part)) {
        const imported = field(specifier, 'name')?.text ?? '',
          local = field(specifier, 'alias')?.text ?? imported
        if (imported) names[local] = imported
      }
    }
  }
  b.imports.push({ path: b.path, spec, alias, names, isStatic: false, resolvedPath: '' })
}

function tsDeclaration(b: Builder, node: TsNode, scope: Scope, exported: boolean) {
  const fileScope = scope.container === ''
  switch (node.type) {
    case 'export_statement':
      for (const child of named(node)) tsDeclaration(b, child, scope, true)
      return
    case 'import_statement':
      tsImport(b, node)
      return
    case 'class_declaration':
    case 'abstract_class_declaration': {
      const name = simpleName(field(node, 'name'))
      if (!name) return
      const body = field(node, 'body')
      const created = b.node(node, { kind: 'class', name, qname: name, container: '', ns: '', exported, body })
      const heritage = named(node).find((child) => child.type === 'class_heritage')
      if (heritage) tsHeritage(b, heritage, { id: created.id, container: '', ns: '' })
      if (body) tsClassMembers(b, body, created, exported)
      return
    }
    case 'interface_declaration': {
      const name = simpleName(field(node, 'name'))
      if (!name) return
      const body = field(node, 'body')
      const created = b.node(node, { kind: 'interface', name, qname: name, container: '', ns: '', exported, body })
      const scopeOfInterface: Scope = { id: created.id, container: '', ns: '' }
      for (const clause of named(node)) {
        if (clause.type === 'extends_type_clause')
          for (const type of named(clause)) if (type.type !== 'type_arguments') b.ref(scopeOfInterface, type, 'extends', simpleName(type))
      }
      if (body) tsClassMembers(b, body, created, exported)
      return
    }
    case 'function_declaration':
    case 'generator_function_declaration': {
      const name = simpleName(field(node, 'name'))
      if (!name) return
      const body = field(node, 'body')
      const created = b.node(node, { kind: 'function', name, qname: name, container: '', ns: '', arity: countNamed(field(node, 'parameters')), exported, body })
      if (body) tsVisitCalls(b, body, { id: created.id, container: '', ns: '' })
      return
    }
    case 'lexical_declaration':
    case 'variable_declaration': {
      if (!fileScope) {
        tsVisitCalls(b, node, scope)
        return
      }
      for (const declarator of named(node)) {
        if (declarator.type !== 'variable_declarator') continue
        const nameNode = field(declarator, 'name'),
          value = field(declarator, 'value')
        if (nameNode?.type !== 'identifier') {
          tsVisitCalls(b, declarator, scope)
          continue
        }
        if (value && TS_FUNCTION_VALUES.has(value.type)) {
          const created = b.node(declarator, {
            kind: 'function',
            name: nameNode.text,
            qname: nameNode.text,
            container: '',
            ns: '',
            arity: countNamed(field(value, 'parameters')),
            exported,
            body: field(value, 'body'),
          })
          tsVisitCalls(b, value, { id: created.id, container: '', ns: '' })
        } else {
          const created = b.node(declarator, { kind: 'constant', name: nameNode.text, qname: nameNode.text, container: '', ns: '', exported })
          if (value) tsVisitCalls(b, value, { id: created.id, container: '', ns: '' })
        }
      }
      return
    }
    case 'type_alias_declaration': {
      const name = simpleName(field(node, 'name'))
      if (name) b.node(node, { kind: 'type_alias', name, qname: name, container: '', ns: '', exported })
      return
    }
    case 'enum_declaration': {
      const name = simpleName(field(node, 'name'))
      if (!name) return
      const created = b.node(node, { kind: 'enum', name, qname: name, container: '', ns: '', exported })
      for (const member of named(field(node, 'body')) ?? []) {
        const memberName = simpleName(member.type === 'enum_assignment' ? field(member, 'name') : member)
        if (memberName) b.node(member, { kind: 'enum_member', name: memberName, qname: `${name}.${memberName}`, container: created.qname, ns: '', exported })
      }
      return
    }
    case 'internal_module':
    case 'module':
    case 'ambient_declaration':
    case 'statement_block':
      for (const child of named(node)) tsDeclaration(b, child, scope, exported)
      return
    default:
      tsVisitCalls(b, node, scope)
  }
}

// ───────────────────────────── C# ─────────────────────────────

const CS_TYPES: Record<string, NodeKind> = {
  class_declaration: 'class',
  struct_declaration: 'struct',
  record_declaration: 'record',
  record_struct_declaration: 'record',
  interface_declaration: 'interface',
  enum_declaration: 'enum',
}

function csModifiers(node: TsNode): string[] {
  return named(node)
    .filter((child) => child.type === 'modifier')
    .map((child) => child.text)
}

function csVisitCalls(b: Builder, node: TsNode, scope: Scope) {
  if (node.type === 'invocation_expression') {
    const callee = field(node, 'function')
    const arity = countNamed(field(node, 'arguments'))
    if (callee?.type === 'identifier' || callee?.type === 'generic_name') b.ref(scope, node, 'call', simpleName(callee), '', arity)
    else if (callee?.type === 'member_access_expression')
      b.ref(
        scope,
        node,
        'call',
        simpleName(field(callee, 'name')),
        qualifierOf(field(callee, 'expression')) || (callee.text.startsWith('this.') ? 'this' : callee.text.startsWith('base.') ? 'base' : ''),
        arity,
      )
    else if (callee?.type === 'conditional_access_expression') {
      const binding = named(callee).find((child) => child.type === 'member_binding_expression')
      b.ref(scope, node, 'call', simpleName(named(binding)[0] ?? null), qualifierOf(named(callee)[0] ?? null), arity)
    }
  } else if (node.type === 'object_creation_expression') {
    b.ref(scope, node, 'new', simpleName(field(node, 'type')), '', countNamed(field(node, 'arguments')))
  }
  for (const child of named(node)) csVisitCalls(b, child, scope)
}

function csUsing(b: Builder, node: TsNode) {
  const parts = named(node).filter((child) => child.type !== 'modifier')
  if (!parts.length) return
  const isStatic = /^(global\s+)?using\s+static\b/.test(node.text)
  const nameField = field(node, 'name')
  const aliased = parts.length > 1 && parts[0].type === 'identifier'
  const targetNode = aliased ? parts[parts.length - 1] : (nameField ?? parts[parts.length - 1])
  const spec = targetNode.text.replace(/<[\s\S]*$/, '')
  if (spec) b.imports.push({ path: b.path, spec, alias: aliased ? parts[0].text : '', names: {}, isStatic, resolvedPath: '' })
}

function csMember(b: Builder, node: TsNode, owner: GraphNode, ns: string) {
  const scope: Scope = { id: owner.id, container: owner.qname, ns }
  const modifiers = csModifiers(node)
  const exported = modifiers.includes('public')
  const base = { container: owner.qname, ns, exported }
  switch (node.type) {
    case 'method_declaration':
    case 'constructor_declaration': {
      const name = simpleName(field(node, 'name'))
      if (!name) return
      const body = field(node, 'body')
      const created = b.node(node, {
        ...base,
        kind: node.type === 'constructor_declaration' ? 'constructor' : 'method',
        name,
        qname: `${owner.qname}.${name}`,
        arity: countNamed(field(node, 'parameters')),
        body,
      })
      csVisitCalls(b, node, { id: created.id, container: owner.qname, ns })
      return
    }
    case 'property_declaration': {
      const name = simpleName(field(node, 'name'))
      if (!name) return
      const created = b.node(node, {
        ...base,
        kind: 'property',
        name,
        qname: `${owner.qname}.${name}`,
        body: named(node).find((child) => child.type === 'accessor_list') ?? null,
      })
      csVisitCalls(b, node, { id: created.id, container: owner.qname, ns })
      return
    }
    case 'field_declaration':
    case 'event_field_declaration': {
      const declaration = named(node).find((child) => child.type === 'variable_declaration')
      for (const declarator of named(declaration) ?? []) {
        if (declarator.type !== 'variable_declarator') continue
        const name = simpleName(named(declarator)[0] ?? null)
        if (!name) continue
        const created = b.node(declarator, { ...base, kind: modifiers.includes('const') ? 'constant' : 'field', name, qname: `${owner.qname}.${name}` })
        csVisitCalls(b, declarator, { id: created.id, container: owner.qname, ns })
      }
      return
    }
    case 'enum_member_declaration': {
      const name = simpleName(named(node)[0] ?? null)
      if (name) b.node(node, { ...base, kind: 'enum_member', name, qname: `${owner.qname}.${name}` })
      return
    }
    default:
      if (CS_TYPES[node.type] || node.type === 'delegate_declaration') csDeclaration(b, node, { id: owner.id, container: owner.qname, ns }, ns)
      else csVisitCalls(b, node, scope)
  }
}

function csDeclaration(b: Builder, node: TsNode, scope: Scope, ns: string) {
  const kind = CS_TYPES[node.type]
  if (node.type === 'delegate_declaration') {
    const name = simpleName(field(node, 'name'))
    if (name)
      b.node(node, {
        kind: 'type_alias',
        name,
        qname: `${scope.container || ns ? `${scope.container || ns}.` : ''}${name}`,
        container: scope.container,
        ns,
        exported: csModifiers(node).includes('public'),
      })
    return
  }
  if (!kind) return
  const name = simpleName(field(node, 'name'))
  if (!name) return
  const prefix = scope.container || ns
  const body = field(node, 'body')
  const created = b.node(node, {
    kind,
    name,
    qname: prefix ? `${prefix}.${name}` : name,
    container: scope.container,
    ns,
    exported: csModifiers(node).includes('public'),
    body,
  })
  const owner: Scope = { id: created.id, container: created.qname, ns }
  // `: Base, IFoo` — every base is an `extends` reference; the resolver says `implements` when the target is an interface.
  for (const list of named(node)) {
    if (list.type !== 'base_list') continue
    for (const baseType of named(list)) {
      const target = baseType.type === 'primary_constructor_base_type' ? (named(baseType)[0] ?? null) : baseType
      b.ref(owner, baseType, 'extends', simpleName(target))
    }
  }
  for (const member of named(body) ?? []) csMember(b, member, created, ns)
  // Record parameters and any other direct children can hold calls (default values); ignore, they are not behaviour.
}

function csNamespace(b: Builder, nodes: readonly TsNode[], scope: Scope, ns: string) {
  let current = ns
  for (const node of nodes) {
    switch (node.type) {
      case 'using_directive':
        csUsing(b, node)
        break
      case 'file_scoped_namespace_declaration': {
        const name = field(node, 'name')?.text ?? named(node)[0]?.text ?? ''
        current = ns ? `${ns}.${name}` : name
        csNamespace(b, named(node), scope, current) // the rest of the file is inside it
        break
      }
      case 'namespace_declaration': {
        const name = field(node, 'name')?.text ?? ''
        const inner = current ? `${current}.${name}` : name
        csNamespace(b, named(field(node, 'body')) ?? [], scope, inner)
        break
      }
      case 'global_statement':
        csVisitCalls(b, node, scope)
        break
      default:
        if (CS_TYPES[node.type] || node.type === 'delegate_declaration') csDeclaration(b, node, { id: scope.id, container: '', ns: current }, current)
    }
  }
}

// ───────────────────────────── entry ─────────────────────────────

/**
 * The vendored TypeScript grammar cannot parse two things this repository writes: `import('x').Type` as a type, and a
 * NUL character inside a template literal. Both are replaced by same-length text that parses, so every offset and line
 * the walkers report stays true and the file is not reported as broken for a construct that is merely newer than the grammar.
 */
const IMPORT_TYPE = /(?<=[:<|&,(]\s*|\b(?:readonly|keyof|typeof|extends|as)\s+)import\((['"])[^'"\n]*\1\)(?=\.[\w$]+(?!\s*\())/g
export function sanitizeForGrammar(language: CodeGraphLanguage, source: string): string {
  if (language !== 'typescript' && language !== 'tsx') return source
  return source.replace(/\u0000/g, ' ').replace(IMPORT_TYPE, (match) => '_'.repeat(match.length))
}

export async function extractFile(relativePath: string, language: CodeGraphLanguage, rawSource: string): Promise<ExtractedFile> {
  const source = sanitizeForGrammar(language, rawSource)
  return withParsedTree(language, source, (root) => {
    const b = new Builder(relativePath, rawSource)
    const file = b.node(root, { kind: 'file', name: relativePath.split('/').pop() ?? relativePath, qname: relativePath, container: '', ns: '' })
    file.id = b.fileId
    file.signature = relativePath
    const scope: Scope = { id: file.id, container: '', ns: '' }
    if (language === 'csharp') csNamespace(b, named(root), scope, '')
    else if (language === 'python') extractPython(b, root, scope)
    else if (language === 'go') extractGo(b, root, scope)
    else if (language === 'rust') extractRust(b, root, scope)
    else for (const node of named(root)) tsDeclaration(b, node, scope, false)
    return { nodes: b.nodes, refs: b.refs, imports: b.imports, hadSyntaxErrors: root.hasError }
  })
}
