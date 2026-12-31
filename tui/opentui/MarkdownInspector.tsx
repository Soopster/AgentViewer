/** @jsxImportSource @opentui/react */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { stripVTControlCharacters } from 'node:util'
import type { ScrollBoxRenderable } from '@opentui/core'
import { useRenderer } from '@opentui/react'
import { writeClipboard } from './app/clipboard'
import { ensureTuiMermaidRenderer, renderMermaidForTui } from '../format/mermaid'
import type { InspectorProps } from './inspection'
import { InspectorActions } from './InspectorActions'
import { actionPointer } from './pointer'

type Block = { kind: string; source: string }
const task = /^([ \t]*[-*+] +)\[([ xX])\] /
function blocks(text: string) {
  const result: Block[] = []
  text = stripVTControlCharacters(text).replace(/[\p{Cc}]/gu, (char) => ('\r\n\t'.includes(char) ? char : ''))
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (task.test(line)) {
      const start = i
      while (task.test(lines[i + 1] ?? '')) i++
      result.push({ kind: 'tasks', source: lines.slice(start, i + 1).join('\n') })
      continue
    }
    const match = /^ {0,3}(`{3,}|~{3,})\s*([\w-]*)/.exec(line)
    if (!match) continue
    const marker = match[1]!,
      lang = match[2]!.toLowerCase(),
      start = ++i
    while (i < lines.length) {
      const end = lines[i]!.trim()
      if (end.startsWith(marker) && /^(`+|~+)$/.test(end)) break
      i++
    }
    if (!/^(json|diff|patch|csv|mermaid|mmd|bash|sh|shell|zsh|powershell|fish)$/.test(lang)) continue
    result.push({ kind: lang === 'patch' ? 'diff' : lang === 'mmd' ? 'mermaid' : lang, source: lines.slice(start, i).join('\n') })
  }
  return result.length ? result : [{ kind: 'source', source: text }]
}

export function parseCsv(source: string) {
  const rows: string[][] = []
  let quoted = false,
    field = '',
    row: string[] = []
  for (let i = 0; i < source.length; i++) {
    const char = source[i]
    if (char === '"' && quoted && source[i + 1] === '"') {
      field += '"'
      i++
    } else if (char === '"' && (quoted || !field)) quoted = !quoted
    else if (!quoted && (char === ',' || char === '\n' || char === '\r')) {
      row.push(field)
      field = ''
      if (char !== ',') {
        rows.push(row)
        row = []
        if (char === '\r' && source[i + 1] === '\n') i++
      }
    } else field += char
  }
  if (quoted) throw new Error('Unclosed CSV field')
  if (field || row.length || source.endsWith('"')) rows.push([...row, field])
  return rows
}

type Row = { text: string; id?: string; cells?: string[] }
function tree(value: unknown, expanded: Set<string>) {
  const rows: Row[] = []
  function visit(item: unknown, label: string, id: string, depth: number) {
    const prefix = '  '.repeat(depth)
    if (!item || typeof item !== 'object') {
      rows.push({ text: prefix + '  ' + label + JSON.stringify(item) })
      return
    }
    const entries = Object.entries(item)
    const open = id === '' ? !expanded.has(id) : expanded.has(id)
    const summary = Array.isArray(item) ? '[' + entries.length + ']' : '{' + entries.length + '}'
    rows.push({ text: prefix + (open ? '▾ ' : '▸ ') + label + summary, id })
    if (open) entries.forEach(([key, child], i) => visit(child, JSON.stringify(key) + ': ', id + '/' + i, depth + 1))
  }
  visit(value, '', '', 0)
  return rows
}

function parseBlock({ kind, source }: Block) {
  if (source.length > 128 * 1024) return { warning: 'Large block · source only' }
  try {
    if (kind === 'json') return { json: JSON.parse(source) as unknown }
    if (kind === 'csv') return { csv: parseCsv(source) }
    if (kind === 'tasks') return { tasks: source.split('\n') }
    if (kind === 'diff') {
      if (source.split(/^--- /m).length > 2) return { warning: 'Multiple files · source only' }
      if (/^@@ /m.test(source)) return { patch: source }
      // Replies often omit the file and hunk header. Give only the renderer
      // a local line range, leaving the source and clipboard untouched.
      const lines = source.split('\n')
      if (!lines.some((line) => /^[+-]/.test(line)) || lines.some((line) => line && !/^[ +\-]/.test(line)) || /^--- /m.test(source))
        return { warning: 'Incomplete patch · source only' }
      const old = lines.filter((line) => !line.startsWith('+')).length
      const added = lines.filter((line) => !line.startsWith('-')).length
      return { patch: '@@ -1,' + old + ' +1,' + added + ' @@\n' + source }
    }
  } catch {
    return { warning: 'Invalid ' + kind + ' · source only' }
  }
  return {}
}

export function MarkdownInspector({ source, ...props }: InspectorProps & { source: string }) {
  const items = useMemo(() => blocks(source), [source])
  const [index, setIndex] = useState(0)
  const choices = useMemo(() => new Map<number, Set<string>>(), [items])
  const item = items[index]!
  return (
    <BlockViewer
      choices={choices}
      index={index}
      key={index}
      {...props}
      item={item}
      position={index + 1 + '/' + items.length}
      move={items.length > 1 ? (delta) => setIndex((i) => (i + delta + items.length) % items.length) : undefined}
    />
  )
}

function BlockViewer({
  choices,
  index,
  theme,
  keys,
  width,
  height,
  item,
  position,
  move,
}: InspectorProps & { choices: Map<number, Set<string>>; index: number; item: Block; position: string; move?: (delta: number) => void }) {
  const renderer = useRenderer()
  const { kind, source } = item
  const parsed = useMemo(() => parseBlock(item), [item])
  const [changed, setChanged] = useState(() => choices.get(index) ?? new Set<string>())
  useLayoutEffect(() => {
    choices.set(index, changed)
  }, [choices, index, changed])
  const [raw, setRaw] = useState(false)
  const [split, setSplit] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [column, setColumn] = useState(0)
  const [notice, setNotice] = useState('')
  const [diagram, setDiagram] = useState('Rendering diagram…')
  const scroll = useRef<ScrollBoxRenderable | null>(null)
  useEffect(() => {
    if (kind !== 'mermaid' || parsed.warning) return
    let active = true
    void ensureTuiMermaidRenderer()
      .then(() => {
        if (active) setDiagram(renderMermaidForTui(source).split('\n[source: mermaid]')[0]!)
      })
      .catch(() => {
        if (active) setDiagram('Diagram unavailable · r Source')
      })
    return () => {
      active = false
    }
  }, [kind, parsed, source])
  const rows = useMemo<Row[]>(() => {
    if (parsed.csv) return parsed.csv.map((cells) => ({ cells, text: '' }))
    if (parsed.tasks)
      return parsed.tasks.map((line, i) => ({
        id: String(i),
        text: changed.has(String(i)) ? line.replace(task, (_, bullet, mark) => bullet + (mark === ' ' ? '[x] ' : '[ ] ')) : line,
      }))
    if ('json' in parsed) return tree(parsed.json, changed)
    return []
  }, [parsed, changed])
  const count = Math.max(1, height - 2)
  const selected = Math.min(cursor, Math.max(0, rows.length - 1))
  const start = Math.max(0, selected - count + 1)
  const cellWidth = Math.max(1, Math.min(width, 22))
  const visible = Math.max(1, Math.floor(width / cellWidth))
  const left = Math.max(0, column - visible + 1)
  const interactive = !raw && rows.length > 0
  const diff = !raw && !parsed.warning && kind === 'diff'
  const active = rows[selected]
  const toggle = (index: number) => {
    const id = rows[index]?.id
    setCursor(index)
    if (id !== undefined)
      setChanged((prev) => {
        const next = new Set(prev)
        if (!next.delete(id)) next.add(id)
        return next
      })
  }
  const navigate = (delta: number) => {
    if (!interactive) {
      scroll.current?.scrollBy(delta)
      return
    }
    const next = Math.min(rows.length - 1, Math.max(0, selected + delta))
    setCursor(next)
    setColumn((c) => Math.min(c, (rows[next]?.cells?.length ?? 1) - 1))
  }
  useLayoutEffect(() => {
    keys.current = (name) => {
      setNotice('')
      switch (name) {
        case '[':
        case ']':
          move?.(name === '[' ? -1 : 1)
          break
        case 'r':
          setRaw((r) => !r)
          break
        case 's':
          if (diff) setSplit((s) => !s)
          break
        case ' ':
        case 'space':
        case 'return':
          if (interactive) toggle(selected)
          else navigate(count)
          break
        case 'up':
        case 'down':
          navigate(name === 'up' ? -1 : 1)
          break
        case 'pageup':
        case 'pagedown':
          navigate(name === 'pageup' ? -count : count)
          break
        case 'left':
        case 'right': {
          const delta = name === 'left' ? -1 : 1
          if (interactive && active?.cells) setColumn((c) => Math.min(active.cells!.length - 1, Math.max(0, c + delta)))
          else scroll.current?.scrollBy({ x: delta * 6, y: 0 })
          break
        }
        case 'y': {
          const value = interactive && active?.cells ? active.cells[column]! : source
          void writeClipboard(value, renderer).then(
            () => setNotice('Copied'),
            () => setNotice('Copy failed'),
          )
        }
      }
    }
  })
  const status = raw
    ? 'Source'
    : (parsed.warning ??
      (diff
        ? split
          ? 'Split'
          : 'Unified'
        : parsed.tasks
          ? 'Local checklist'
          : active?.cells
            ? 'Row ' + (selected + 1) + ' · Column ' + (column + 1) + ' · ' + active.cells[column]?.replace(/\s+/g, ' ')
            : kind === 'json'
              ? '↑↓ Select'
              : '↑↓ Scroll'))
  return (
    <>
      <text fg={theme.text} wrapMode="none">
        {' ' + kind.toUpperCase() + ' ' + position + ' · ' + (notice || status)}
      </text>
      {interactive ? (
        <box height={count} flexDirection="column" overflow="hidden" onMouseScroll={(e) => navigate(e.scroll?.direction === 'up' ? -1 : 1)}>
          {rows.slice(start, start + count).map((row, i) => {
            const index = i + start
            return (
              <box
                key={index}
                height={1}
                flexDirection="row"
                backgroundColor={selected === index ? theme.surface2 : theme.bg}
                onMouse={actionPointer}
                onMouseDown={(e) => {
                  if (e.button === 0) toggle(index)
                }}
              >
                {row.cells ? (
                  row.cells.slice(left, left + visible).map((value, j) => (
                    <box
                      key={j}
                      width={cellWidth}
                      height={1}
                      overflow="hidden"
                      onMouseDown={(e) => {
                        if (e.button === 0) {
                          e.stopPropagation()
                          setCursor(index)
                          setColumn(left + j)
                        }
                      }}
                      backgroundColor={selected === index && column === j + left ? theme.surface3 : undefined}
                    >
                      <text wrapMode="none" fg={selected === index && column === j + left ? theme.cyan : theme.text}>
                        {' ' + value.replace(/\s+/g, ' ')}
                      </text>
                    </box>
                  ))
                ) : (
                  <text fg={selected === index ? theme.cyan : theme.text} wrapMode="none">
                    {row.text}
                  </text>
                )}
              </box>
            )
          })}
        </box>
      ) : (
        <scrollbox key={String(raw) + String(split)} ref={scroll} height={count} width={width} scrollX={!diff} scrollY>
          {diff ? (
            <diff
              diff={parsed.patch}
              view={split ? 'split' : 'unified'}
              width="100%"
              wrapMode="word"
              fg={theme.text}
              addedBg={theme.diffAddBg}
              removedBg={theme.diffRemoveBg}
              contextBg={theme.bg}
              lineNumberFg={theme.muted}
            />
          ) : (
            <text fg={theme.text} wrapMode="none" selectable>
              {!raw && !parsed.warning && kind === 'mermaid' ? diagram : source}
            </text>
          )}
        </scrollbox>
      )}
      <InspectorActions
        theme={theme}
        keys={keys}
        actions={
          width < 60
            ? [
                ...(move ? ['[', ']'] : []),
                ...(diff ? ['s Layout'] : []),
                ...(interactive && !active?.cells ? ['Space'] : []),
                raw ? 'r View' : 'r Raw',
                'y Copy',
              ]
            : [
                ...(move ? ['[ Prev', '] Next'] : []),
                ...(diff ? ['s Layout'] : []),
                ...(interactive && !active?.cells ? ['Space Toggle'] : []),
                raw ? 'r View' : 'r Source',
                active?.cells && interactive ? 'y Copy cell' : 'y Copy source',
              ]
        }
      />
    </>
  )
}
