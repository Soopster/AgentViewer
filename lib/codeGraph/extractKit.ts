// What every language walker shares: the node/ref builder and the small helpers over tree-sitter nodes.
import type { TsNode } from './parse'
import type { FileImport, GraphNode, GraphRef, NodeKind, RefKind } from './types'

export const SIGNATURE_MAX = 200
export const SAFE_QUALIFIER = /^[\w$.]{1,60}$/
export const clip = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, SIGNATURE_MAX)
export const field = (node: TsNode, name: string) => node.childForFieldName(name)
/** Named children, without the nulls web-tree-sitter's types allow for. */
export const named = (node: TsNode | null | undefined): TsNode[] => (node ? node.namedChildren.filter((child): child is TsNode => child !== null) : [])

/** The last identifier of a possibly qualified or generic name: `A.B.List<int>` → `List`. */
export function simpleName(node: TsNode | null | undefined): string {
  if (!node) return ''
  switch (node.type) {
    case 'generic_name':
    case 'generic_type':
      return simpleName(named(node)[0] ?? null)
    case 'qualified_name':
    case 'member_expression':
    case 'nested_type_identifier':
    case 'scoped_identifier':
      return simpleName(named(node)[named(node).length - 1] ?? null)
    case 'alias_qualified_name':
      return simpleName(field(node, 'name'))
    default:
      return node.text
  }
}

export const qualifierOf = (node: TsNode | null | undefined) => (node && SAFE_QUALIFIER.test(node.text) ? node.text : '')
export const countNamed = (node: TsNode | null) => named(node).length ?? 0

export type Scope = { id: string; container: string; ns: string }

export class Builder {
  readonly nodes: GraphNode[] = []
  readonly refs: GraphRef[] = []
  readonly imports: FileImport[] = []
  readonly fileId: string
  constructor(
    readonly path: string,
    readonly source: string,
  ) {
    this.fileId = `${path}#file`
  }

  node(
    syntax: TsNode,
    init: { kind: NodeKind; name: string; qname: string; container: string; ns: string; arity?: number; exported?: boolean; body?: TsNode | null },
  ): GraphNode {
    const line = syntax.startPosition.row + 1
    const signatureEnd = init.body && init.body.startIndex > syntax.startIndex ? init.body.startIndex : syntax.endIndex
    const created: GraphNode = {
      id: `${this.path}#${init.qname}#${init.kind}@${line}`,
      path: this.path,
      kind: init.kind,
      name: init.name,
      qname: init.qname,
      container: init.container,
      ns: init.ns,
      line,
      endLine: syntax.endPosition.row + 1,
      signature: clip(this.source.slice(syntax.startIndex, Math.min(signatureEnd, syntax.startIndex + SIGNATURE_MAX * 4))),
      arity: init.arity ?? -1,
      exported: init.exported ?? false,
    }
    this.nodes.push(created)
    return created
  }

  ref(from: Scope, syntax: TsNode, kind: RefKind, name: string, qualifier = '', arity = -1) {
    if (name) this.refs.push({ path: this.path, fromId: from.id, kind, name, qualifier, arity, line: syntax.startPosition.row + 1 })
  }
}
