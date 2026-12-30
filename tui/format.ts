import { sessionDisplayTitle } from '../lib/sessionDisplayTitle'
import { checkDigest } from './format/checkDigest'
import { isScratchDir, SCRATCH_PROJECT_LABEL } from '../lib/scratchPaths'
import { hasExpandedToolFormatter, formatRegisteredToolExpanded, formatRegisteredToolPreview } from './format/registry'
import { formatGithubTool } from './format/github'
import { formatBeadsTool } from './format/beads'
import {
  summarizeKind,
  normalizeUnifiedDiff,
  previewDiff,
  previewFileChange,
  shellFileChangeHeader,
  shellFileChangeNotes,
  synthesizeEditDiff,
} from './format/diffs'
import { extractMarkdownContent, extractCodeBlocksFromBlocks } from './format/code'
import { formatAskUserQuestionTool } from './format/questions'
import { formatTodoCounts, formatTodoChecklist, formatTodoSubtitle } from './format/todos'
import type { TuiTranscriptLineTone, TuiTranscriptCardLine, TuiTranscriptCard, TuiTranscriptCardCategory, ToolTiming } from './format/types'
import {
  MAX_PREVIEW_CHARS,
  MAX_BLOCK_LINES,
  MAX_CARD_LINES,
  sanitizeLine,
  formatTimestamp,
  truncateLine,
  compactLines,
  previewJson,
  line,
  compactOneLine,
} from './format/text'
import {
  type McpToolId,
  mcpToolIdForThread,
  normalizeToolThreadForTui,
  canonicalToolName,
  toolInputRecord,
  toolStringParam,
  extractResultText,
  resultTextOf,
  readSummaryOf,
  resultRawTextOf,
} from './format/tools'
import { coordinatorCall, formatCoordinatorTool, coordinatorBriefLines, coordinatorMailLines } from './format/coordinator'
import { textLinesForProtocolAwareBlock, isAgentProtocolText } from './format/protocol'
import {
  TASK_TOOL_NAMES,
  OPENCODE_TASK_TOOL_NAMES,
  type TaskActiveForms,
  buildTaskActiveForms,
  buildTranscriptTaskContext,
  formatTaskTool,
  formatOpenCodeTaskTool,
} from './format/tasks'

import { inlineImageBlock } from '../lib/imageContent'
import { backgroundNotice, summaryForDisplay, transcriptContentKind } from '../lib/transcriptVisibility'
import { reasoningLabel, latestReasoningSummary, hasReasoningContent, thinkingTranscriptText } from '../lib/reasoningDisplay'
import type { PluginToolCard, ToolResultBlock } from '../lib/types'
import { readAsyncQuestions } from '../lib/asyncQuestions'
import { mcpResourceLinks } from '../lib/mcpArtifacts'
import { readableContextText } from '../lib/composerContext'
import { getAssistantLabel } from '../lib/provider'
import {
  claudeStartupFailureHint,
  claudeTaskEndCause,
  formatClaudeReadKind,
  formatClaudeReadMetadata,
  formatClaudeReadRange,
  formatClaudeRuntimeCounts,
  formatClaudeRuntimeDetailLines,
} from '../lib/claudeSdkFeatures'
import { pathBasename } from '../lib/projectPaths'
import { BASH_OK_LINE } from './format/types'
import { computeTurnDurationsMs, type ThreadedBlock, type ThreadedMessage, type ToolThread } from '../lib/threading'
import { buildTaskRegistry, type TaskRegistry } from '../lib/taskRegistry'
import type { ContentBlock, TextBlock, Session, SessionInfo, SystemMessagePayload } from '../lib/types'
import type { TuiDensity } from './theme'
import type { ShellFileChanges } from '../lib/shellFileChanges'
import { fileEditStatsFromToolCalls, type FileEditStat } from '../lib/turnEditStats'

export type {
  TuiTranscriptLineTone,
  TuiTranscriptCardLine,
  TuiTranscriptCardCategory,
  TuiTranscriptCodeBlock,
  TuiTranscriptCard,
  ToolTiming,
} from './format/types'
export { buildTaskActiveForms, buildTranscriptTaskContext, type TaskActiveForms, type TranscriptTaskContext } from './format/tasks'
export { textNeedsTuiMermaid, ensureTuiMermaidRenderer } from './format/mermaid'
export { blocksNeedTuiAnsi, ensureTuiAnsiHighlighter } from './format/ansi'
import { attachTuiAnsiRuns } from './format/ansi'
import { cardBlockLines } from '../lib/plugins/cardBlocks'
import { compactionText, lostWritesText } from '../lib/claudeSystemNotices'
import { usageLimitResetsAt, usageLimitWaitText } from '../lib/liveTurnStatus'

function countNonBlankLines(value: string): number {
  let count = 0
  let lineHasContent = false
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i)
    if (ch === 10) {
      if (lineHasContent) count++
      lineHasContent = false
    } else if (ch !== 32 && ch !== 9 && ch !== 13) {
      lineHasContent = true
    }
  }
  if (lineHasContent) count++
  return count
}

function mcpHeaderLabel(id: McpToolId): string {
  return `mcp ${id.server}/${id.tool}`
}

function summarizeMcpInput(input: Record<string, unknown>): string {
  const keys = Object.keys(input)
  if (keys.length === 0) return ''
  const firstKey = keys[0]
  const firstVal = input[firstKey]
  if (typeof firstVal === 'string') {
    const oneLine = firstVal.replace(/\s+/g, ' ').trim()
    return keys.length === 1 ? oneLine : `${firstKey}: ${oneLine}`
  }
  if (firstVal == null) return firstKey
  return `${firstKey}: ${previewJson(firstVal)}`
}

function extractAgentResultText(content: string | ContentBlock[] | null | undefined): string | null {
  if (!content) return null
  if (typeof content === 'string') return content.trim() || null
  const parts = content
    .filter((b) => b.type === 'text' && typeof (b as { text?: unknown }).text === 'string')
    .map((b) => (b as { text: string }).text.trim())
    .filter((t) => t.length > 0)
  return parts.length > 0 ? parts.join('\n\n') : null
}

function parseAgentResultJson(content: string | ContentBlock[] | null | undefined): Record<string, unknown> | null {
  const raw = extractAgentResultText(content)
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function formatAgentStatsSummary(parsed: Record<string, unknown> | null): string {
  if (!parsed) return ''
  const parts: string[] = []
  const ms = parsed.totalDurationMs as number | undefined
  const tok = parsed.totalTokens as number | undefined
  const tools = parsed.totalToolUseCount as number | undefined
  const stats = parsed.toolStats as Record<string, number> | undefined
  if (ms != null) parts.push(`${(ms / 1000).toFixed(1)}s`)
  if (tok != null) parts.push(`${tok >= 1000 ? `${(tok / 1000).toFixed(1)}k` : tok} tok`)
  if (tools != null) parts.push(`${tools} tools`)
  if (stats) {
    if (stats.bashCount) parts.push(`bash×${stats.bashCount}`)
    if (stats.editFileCount) parts.push(`edit×${stats.editFileCount}`)
    if (stats.readCount) parts.push(`read×${stats.readCount}`)
    if (stats.linesAdded || stats.linesRemoved) parts.push(`+${stats.linesAdded ?? 0}/-${stats.linesRemoved ?? 0}`)
  }
  return parts.join('  ')
}

const DIFF_TOOL_NAMES = new Set(['FileChange', 'Edit', 'MultiEdit', 'Write'])

function readSummaryStatusText(thread: ToolThread): string {
  const summary = readSummaryOf(thread)
  const range = summary ? formatClaudeReadRange(summary) : null
  const kind = summary ? formatClaudeReadKind(summary) : null
  const parts = [range, kind, summary?.truncatedByTokenCap ? 'partial: token cap' : null].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : 'OK'
}

function claudeRuntimeSuffix(payload: SystemMessagePayload): string {
  return formatClaudeRuntimeCounts(payload).join(' · ')
}

function withClaudeRuntimeSuffix(text: string, payload: SystemMessagePayload): string {
  const suffix = claudeRuntimeSuffix(payload)
  return suffix ? `${text} · ${suffix}` : text
}

function informationalLines(payload: SystemMessagePayload, cut: boolean): TuiTranscriptCardLine[] {
  const text = typeof payload.content === 'string' && payload.content.trim() ? payload.content.replace(/\s+/g, ' ').trim() : 'informational'
  const stopped = payload.prevent_continuation === true ? ' · stopped' : ''
  const kind = payload.level === 'warning' ? 'result_error' : payload.level === 'suggestion' ? 'result_ok' : 'system'
  return [line(`${cut ? truncateLine(text) : text}${stopped}`, kind)]
}

function claudeRuntimeDetailCardLines(payload: SystemMessagePayload): TuiTranscriptCardLine[] {
  return formatClaudeRuntimeDetailLines(payload).map((entry) => {
    if (!entry.trim()) return line('', 'dim')
    if (entry.endsWith(':')) return line(entry, 'system')
    return line(`  ${truncateLine(entry)}`, 'dim')
  })
}

function claudeHookAdditionalContextLines(payload: SystemMessagePayload): TuiTranscriptCardLine[] {
  const direct = typeof payload.additionalContext === 'string' ? payload.additionalContext.trim() : ''
  const hookOutput =
    payload.hookSpecificOutput && typeof payload.hookSpecificOutput === 'object' ? (payload.hookSpecificOutput as Record<string, unknown>) : null
  const nested = typeof hookOutput?.additionalContext === 'string' ? hookOutput.additionalContext.trim() : ''
  const additionalContext = direct || nested
  if (!additionalContext) return []
  const lines = sanitizeLine(additionalContext)
    .split('\n')
    .map((s) => s.trimEnd())
    .filter((s) => s.length > 0)
    .slice(0, 4)
  return [line('  additional context:', 'system'), ...lines.map((entry) => line(`    ${truncateLine(entry)}`, 'dim'))]
}

const TOOLSEARCH_NAME_PATTERN = /"name"\s*:\s*"([A-Za-z0-9_./:-]+)"/g

type ToolSearchInput = { query?: string; max_results?: number }

function formatToolSearchQuery(query: string): string {
  const trimmed = query.trim()
  if (!trimmed) return '(empty)'
  if (trimmed.startsWith('select:')) {
    const names = trimmed
      .slice('select:'.length)
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean)
    if (names.length === 0) return 'select (empty)'
    if (names.length === 1) return `select ${names[0]}`
    return `select ${names[0]} +${names.length - 1}`
  }
  return `"${truncateLine(trimmed, 80)}"`
}

function parseToolSearchNames(raw: string | null): string[] {
  if (!raw) return []
  const seen = new Set<string>()
  let m: RegExpExecArray | null
  TOOLSEARCH_NAME_PATTERN.lastIndex = 0
  while ((m = TOOLSEARCH_NAME_PATTERN.exec(raw)) !== null) {
    if (m[1]) seen.add(m[1])
  }
  return [...seen]
}

function formatToolSearchTool(thread: ToolThread, expanded: boolean): TuiTranscriptCardLine[] {
  const input = thread.toolUse.input as ToolSearchInput
  const queryLabel = formatToolSearchQuery(input.query ?? '')
  const result = thread.result
  const isError = result?.is_error === true
  const raw = resultTextOf(thread)
  const names = parseToolSearchNames(raw)

  const lines: TuiTranscriptCardLine[] = [line(`tool ToolSearch: ${queryLabel}`, 'tool')]
  if (!result) return lines
  if (isError) {
    lines.push(line('✗ ERROR', 'result_error'))
    return lines
  }
  if (names.length === 0) {
    lines.push(line('✓ no matches', 'result_ok'))
    return lines
  }
  lines.push(line(`✓ ${names.length} tool${names.length === 1 ? '' : 's'} loaded`, 'result_ok'))
  if (expanded) {
    for (const name of names) {
      lines.push(line(`• ${name}`, 'muted'))
    }
  }
  return lines
}

export function formatDurationMs(value: number): string {
  if (value < 1000) return `${Math.round(value)}ms`
  if (value < 10_000) return `${(value / 1000).toFixed(1)}s`
  return `${Math.round(value / 1000)}s`
}

const BASH_META_LINE = /^(?:exit_code|duration_ms):\s*-?[0-9.]+$/

function parseBashResultMeta(raw: string): { outputLineCount: number; exitCode: number | null; durationMs: number | null } {
  let outputLineCount = 0
  let exitCode: number | null = null
  let durationMs: number | null = null
  let start = 0
  while (start < raw.length) {
    const newline = raw.indexOf('\n', start)
    const end = newline === -1 ? raw.length : newline
    const trimmed = raw.slice(start, end).trim()
    start = end + 1
    if (!trimmed) continue
    const exitMatch = trimmed.match(/^exit_code:\s*(-?\d+)$/i)
    if (exitMatch?.[1]) {
      exitCode = Number(exitMatch[1])
      continue
    }
    // Unanchored at the start, so the pattern is retried from every `(` in the
    // line; it can only match a line ending in `)`.
    const parenExitMatch = trimmed.charCodeAt(trimmed.length - 1) === 41 ? trimmed.match(/\(exit\s+(-?\d+)\)$/i) : null
    if (parenExitMatch?.[1]) {
      exitCode = Number(parenExitMatch[1])
      const withoutExit = trimmed.replace(/\s*\(exit\s+-?\d+\)$/i, '').trim()
      if (withoutExit && !withoutExit.startsWith('$ ')) outputLineCount += 1
      continue
    }
    const durationMatch = trimmed.match(/^duration_ms:\s*([0-9.]+)$/i)
    if (durationMatch?.[1]) {
      durationMs = Number(durationMatch[1])
      continue
    }
    if (trimmed.startsWith('$ ')) continue
    outputLineCount += 1
  }
  return { outputLineCount, exitCode, durationMs }
}

function resultLineCount(thread: ToolThread): number {
  const raw = resultTextOf(thread)
  if (!raw) return 0
  let count = 0
  let start = 0
  while (start < raw.length) {
    const newline = raw.indexOf('\n', start)
    const end = newline === -1 ? raw.length : newline
    if (raw.slice(start, end).trim()) count++
    start = end + 1
  }
  return count
}

function githubToolLines(thread: ToolThread, expanded: boolean): TuiTranscriptCardLine[] | null {
  const command = thread.toolUse.name === 'Bash' ? (toolStringParam(toolInputRecord(thread), ['command', 'cmd', 'script']) ?? undefined) : undefined
  // Not sanitized here: gh's tables are tab-separated, and the parser scrubs what it keeps.
  return formatGithubTool(thread, expanded, command, resultRawTextOf(thread) ?? '')
}

function beadsToolLines(thread: ToolThread, expanded: boolean): TuiTranscriptCardLine[] | null {
  return formatBeadsTool(thread, expanded, toolInputRecord(thread), resultRawTextOf(thread) ?? '')
}

function previewTool(thread: ToolThread, activeForms?: TaskActiveForms, taskRegistry?: TaskRegistry): TuiTranscriptCardLine[] {
  const normalizedThread = normalizeToolThreadForTui(thread)
  const toolName = normalizedThread.toolUse.name

  const registered = formatRegisteredToolPreview(normalizedThread)
  if (registered) return registered

  const coordinatorLines = formatCoordinatorTool(normalizedThread, false)
  if (coordinatorLines) return coordinatorLines

  const githubLines = githubToolLines(normalizedThread, false)
  if (githubLines) return githubLines
  const beadsLines = beadsToolLines(normalizedThread, false)
  if (beadsLines) return beadsLines

  if (toolName === 'FileChange') {
    return previewFileChange(normalizedThread)
  }

  if (TASK_TOOL_NAMES.has(toolName)) {
    return formatTaskTool(normalizedThread, false, activeForms, taskRegistry)
  }

  if (OPENCODE_TASK_TOOL_NAMES.has(toolName)) {
    return formatOpenCodeTaskTool(normalizedThread, false)
  }

  if (toolName === 'AskUserQuestion') {
    return formatAskUserQuestionTool(normalizedThread, false)
  }

  if (toolName === 'ToolSearch') {
    return formatToolSearchTool(normalizedThread, false)
  }

  const input = toolInputRecord(normalizedThread)

  if (toolName === 'Bash') {
    const command = toolStringParam(input, ['command', 'cmd', 'script']) ?? 'command'
    const isError = normalizedThread.result?.is_error === true
    const raw = resultTextOf(normalizedThread) ?? ''
    const meta = parseBashResultMeta(raw)
    const failed = isError || (meta.exitCode != null && meta.exitCode !== 0)
    const status = normalizedThread.result ? (meta.exitCode != null && meta.exitCode !== 0 ? `exit ${meta.exitCode}` : isError ? 'ERROR' : 'OK') : 'running'
    const details = [
      meta.outputLineCount > 0 ? `${meta.outputLineCount} line${meta.outputLineCount === 1 ? '' : 's'}` : '',
      checkDigest(command, raw, meta.exitCode),
      meta.durationMs != null ? formatDurationMs(meta.durationMs) : '',
    ].filter(Boolean)
    const changes = normalizedThread.result?.fileChanges
    return [
      changes ? shellFileChangeHeader(changes) : line(`tool Bash: $ ${compactOneLine(command, 400)}`, 'tool'),
      line(
        `${failed ? '✗' : normalizedThread.result ? '✓' : '…'} ${status}${details.length ? ` · ${details.join(' · ')}` : ''}`,
        failed ? 'result_error' : (meta.durationMs ?? 0) >= SLOW_TOOL_MS ? 'system' : normalizedThread.result ? 'result_ok' : 'dim',
      ),
    ]
  }

  if (toolName === 'TodoWrite') {
    const todos = Array.isArray(input.todos) ? input.todos : []
    const subtitle = formatTodoSubtitle(input)
    return [
      line(`tool TodoWrite: ${todos.length} todo${todos.length === 1 ? '' : 's'}`, 'tool'),
      line(
        subtitle ?? (normalizedThread.result ? '✓ updated' : 'pending'),
        normalizedThread.result?.is_error ? 'result_error' : normalizedThread.result ? 'result_ok' : 'dim',
      ),
    ]
  }

  if (toolName === 'Agent') {
    const description = typeof input.description === 'string' ? input.description : 'agent'
    const subagentType = typeof input.subagent_type === 'string' ? input.subagent_type : ''
    const isError = normalizedThread.result?.is_error === true
    const parsed = parseAgentResultJson(normalizedThread.result?.content)
    const resultText = extractAgentResultText(normalizedThread.result?.content)
    const previewText = resultText ? truncateLine(resultText.split('\n').find((l) => l.trim()) ?? resultText) : normalizedThread.result ? 'done' : 'running…'
    const stats = formatAgentStatsSummary(parsed)
    const lines: TuiTranscriptCardLine[] = [
      line(`agent ${description}${subagentType ? ` [${subagentType}]` : ''}`, 'tool'),
      line(`${isError ? '✗' : normalizedThread.result ? '✓' : '…'} ${previewText}`, isError ? 'result_error' : normalizedThread.result ? 'result_ok' : 'dim'),
    ]
    if (stats) lines.push(line(stats, 'dim'))
    return lines
  }

  if (toolName === 'AgentSwitch') {
    const name = toolStringParam(input, ['name']) ?? 'agent'
    const status = toolStringParam(input, ['status']) ?? (normalizedThread.result ? 'completed' : 'pending')
    return [
      line(`agent switch: ${name}`, 'tool'),
      line(
        normalizedThread.result?.is_error ? '✗ ERROR' : normalizedThread.result ? `✓ ${status}` : `… ${status}`,
        normalizedThread.result?.is_error ? 'result_error' : normalizedThread.result ? 'result_ok' : 'dim',
      ),
    ]
  }

  if (toolName === 'Edit' || toolName === 'MultiEdit' || toolName === 'Write') {
    const filePath = typeof input.file_path === 'string' ? pathBasename(input.file_path) : ''
    const isError = normalizedThread.result?.is_error === true

    let removedLines = 0
    let addedLines = 0

    if (toolName === 'MultiEdit') {
      const edits = Array.isArray(input.edits) ? (input.edits as Array<Record<string, unknown>>) : []
      for (const edit of edits) {
        if (typeof edit.old_string === 'string') removedLines += countNonBlankLines(edit.old_string)
        if (typeof edit.new_string === 'string') addedLines += countNonBlankLines(edit.new_string)
      }
    } else if (toolName === 'Write') {
      const content = typeof input.content === 'string' ? input.content : ''
      addedLines = countNonBlankLines(content)
    } else {
      if (typeof input.old_string === 'string') removedLines = countNonBlankLines(input.old_string)
      if (typeof input.new_string === 'string') addedLines = countNonBlankLines(input.new_string)
    }

    const summary = toolName === 'Write' ? `+${addedLines} lines` : `-${removedLines} +${addedLines} lines`

    return [
      line(`tool ${toolName}${filePath ? `: ${filePath}` : ''}`, 'tool'),
      line(
        isError ? '✗ ERROR' : normalizedThread.result ? `✓ ${summary}` : `… pending · ${summary}`,
        isError ? 'result_error' : normalizedThread.result ? 'result_ok' : 'dim',
      ),
    ]
  }

  if (toolName === 'Read') {
    const filePath = typeof input.file_path === 'string' ? pathBasename(input.file_path) : ''
    const pages = typeof input.pages === 'string' && input.pages.trim() ? ` pages ${input.pages.trim()}` : ''
    const isError = normalizedThread.result?.is_error === true
    const resultText = normalizedThread.result ? (isError ? 'ERROR' : readSummaryStatusText(normalizedThread)) : 'pending'
    return [
      line(`tool Read${filePath ? `: ${filePath}` : ''}${pages}`, 'tool'),
      line(`${isError ? '✗' : normalizedThread.result ? '✓' : '…'} ${resultText}`, isError ? 'result_error' : normalizedThread.result ? 'result_ok' : 'dim'),
    ]
  }

  if (toolName === 'Grep' || toolName === 'Glob' || toolName === 'WebSearch' || toolName === 'WebFetch') {
    const target = toolStringParam(input, ['pattern', 'query', 'url', 'uri', 'path', 'glob']) ?? toolName.toLowerCase()
    const count = resultLineCount(normalizedThread)
    const isError = normalizedThread.result?.is_error === true
    return [
      line(`tool ${toolName}: ${compactOneLine(target, 400)}`, 'tool'),
      line(
        normalizedThread.result ? `${isError ? '✗ ERROR' : '✓ OK'}${count > 1 ? ` · ${count} lines` : ''}` : '… pending',
        isError ? 'result_error' : normalizedThread.result ? 'result_ok' : 'dim',
      ),
    ]
  }

  const mcpId = mcpToolIdForThread(normalizedThread)
  if (mcpId) {
    const isError = normalizedThread.result?.is_error === true
    const summary = summarizeMcpInput(input)
    const rawResult = extractResultText(normalizedThread.result?.content)
    const resultPreview = normalizedThread.result
      ? rawResult
        ? truncateLine(rawResult.split('\n').find((l) => l.trim()) ?? rawResult.trim())
        : 'ok'
      : 'pending'
    const label = mcpHeaderLabel(mcpId)
    const remaining = Math.max(20, MAX_PREVIEW_CHARS - label.length - 2)
    const header = summary ? `${label}: ${truncateLine(summary, remaining)}` : label
    return [
      line(header, 'tool'),
      line(`${isError ? '✗' : normalizedThread.result ? '✓' : '…'} ${resultPreview}`, isError ? 'result_error' : normalizedThread.result ? 'result_ok' : 'dim'),
    ]
  }

  const target =
    typeof input.file_path === 'string'
      ? pathBasename(input.file_path)
      : typeof input.path === 'string'
        ? pathBasename(input.path)
        : typeof input.command === 'string'
          ? input.command
          : typeof input.pattern === 'string'
            ? input.pattern
            : previewJson(normalizedThread.toolUse.input)

  const resultText =
    typeof normalizedThread.result?.content === 'string'
      ? truncateLine(normalizedThread.result.content.trim())
      : normalizedThread.result
        ? truncateLine(extractResultText(normalizedThread.result.content)) || 'structured result'
        : 'pending'

  return [
    line(`tool ${toolName}${target ? `: ${target}` : ''}`, 'tool'),
    line(
      normalizedThread.result ? `result ${normalizedThread.result.is_error ? 'error' : 'ok'}: ${resultText || 'empty'}` : '… pending',
      normalizedThread.result?.is_error ? 'result_error' : normalizedThread.result ? 'result_ok' : 'dim',
    ),
  ]
}

function mcpAppLines(block: ThreadedBlock): TuiTranscriptCardLine[] {
  if (block.type !== 'tool_thread' || !block.toolUse.mcp?.app) return []
  const app = block.toolUse.mcp.app
  return [
    line(`MCP App (${app.preferredModelDisplayMode}): ${sanitizeLine(app.resourceUri)}`, 'muted'),
    line('Open this tool in the web app for its interactive preview.', 'dim'),
  ]
}

function toolResultProvenanceLines(block: ThreadedBlock): TuiTranscriptCardLine[] {
  return block.type === 'tool_thread' && block.result?.tool_result_meta?.rewritten_by_plugin === true
    ? [line('Result rewritten by a Claude plugin', 'muted')]
    : []
}

// Most blocks have no extra rows. Keep the formatter's own array in that case.
function withBlockExtras(block: ThreadedBlock, content: TuiTranscriptCardLine[]): TuiTranscriptCardLine[] {
  if (block.type !== 'tool_thread' && block.type !== 'claude_system') return content
  const links =
    block.type === 'tool_thread'
      ? mcpResourceLinks(block.result?.resourceLinks, Array.isArray(block.result?.content) ? block.result.content : [])
      : mcpResourceLinks(block.payload.resource_links)
  if (block.type === 'tool_thread' && (block.toolUse.mcp?.app || block.result?.tool_result_meta?.rewritten_by_plugin === true)) {
    content = [...content, ...mcpAppLines(block), ...toolResultProvenanceLines(block)]
  }
  if (!links.length) return content
  return [...content, ...links.map((link) => line(`artifact: ${sanitizeLine(link.title || link.name)} — ${link.uri}`, 'muted'))]
}

function formatBlock(block: ThreadedBlock, activeForms?: TaskActiveForms, taskRegistry?: TaskRegistry): TuiTranscriptCardLine[] {
  return withBlockExtras(block, formatBlockContent(block, activeForms, taskRegistry))
}

function subagentLine(block: TextBlock): TuiTranscriptCardLine {
  return { ...line(sanitizeLine(block.text), 'agent'), subagent: block.subagentActivity }
}

function formatBlockContent(block: ThreadedBlock, activeForms?: TaskActiveForms, taskRegistry?: TaskRegistry): TuiTranscriptCardLine[] {
  switch (block.type) {
    case 'text': {
      if (block.subagentActivity) return [subagentLine(block)]
      const protocolLines = textLinesForProtocolAwareBlock(block.text, false)
      if (protocolLines) return protocolLines
      return block.text.trim() ? compactLines(readableContextText(block.text).trim()).map((entry) => line(entry)) : []
    }
    case 'thinking':
      if (!hasReasoningContent(block)) return []
      // An empty thinking block carries no information — emitting a bare
      // "thinking" placeholder just painted noise rows (Stream view especially).
      // The expanded formatter already returns [] for this case.
      if (block.reasoning)
        return [line(reasoningLabel(block), 'thinking'), ...(block.thinking.trim() ? [line(truncateLine(latestReasoningSummary(block.thinking)), 'dim')] : [])]
      return block.thinking.trim() ? [line(`thinking: ${truncateLine(block.thinking.trim().split('\n')[0])}`, 'thinking')] : []
    case 'tool_thread':
      if (block.toolUse.pluginCard) return pluginToolCardLines(block, false)
      return withDraftCardLine(previewTool(block, activeForms, taskRegistry), block)
    case 'plugin_block':
      return pluginSystemCardLines(block.card, false)
    case 'task_notification':
      return [line(`task ${block.status}: ${truncateLine(tidyTaskSummary(block.summary || block.taskId))}`, 'muted')]
    case 'system_reminder':
      return [line(`system reminder: ${truncateLine(block.content)}`, 'system')]
    case 'coordinator_brief':
      return coordinatorBriefLines(block)
    case 'coordinator_mail':
      return coordinatorMailLines(block, false)
    case 'slash_command':
      return [line(truncateLine(`/${block.command.replace(/^\/+/, '')} ${block.args}`.trim()), 'tool')]
    // Output the user asked for reads in full, capped by density like a reply
    // rather than cut to its first line.
    case 'local_command_stdout':
      return block.stdout.trim()
        ? sanitizeLine(block.stdout)
            .trim()
            .split('\n')
            .map((l) => line(truncateLine(l.trimEnd()), 'dim'))
        : [line('❯', 'dim')]
    case 'bash_input':
      return [line(`! ${truncateLine(block.command)}`, 'tool')]
    case 'bash_output': {
      const output = (block.stdout || block.stderr).trim()
      return output
        ? sanitizeLine(output)
            .split('\n')
            .map((l) => line(truncateLine(l.trimEnd()), 'dim'))
        : [line('(no output)', 'dim')]
    }
    case 'claude_system': {
      {
        const pluginCard = (block.payload as { pluginCard?: PluginToolCard }).pluginCard
        if (pluginCard) return pluginSystemCardLines(pluginCard, false)
      }
      const subagentType = typeof block.payload.subagent_type === 'string' ? block.payload.subagent_type : ''
      const subagentPrefix = subagentType ? `[${subagentType}] ` : ''
      const errorCode = typeof block.payload.error === 'string' ? block.payload.error : ''
      if (errorCode) {
        const apiStatus = typeof block.payload.api_error_status === 'number' ? block.payload.api_error_status : null
        const label = errorCode === 'model_not_found' ? 'model not available' : errorCode.replace(/_/g, ' ')
        const suffix = apiStatus != null ? ` (HTTP ${apiStatus})` : ''
        return [line(`● ${label}${suffix}`, 'result_error')]
      }
      if (block.subtype === 'task_started' || block.subtype === 'task_progress' || block.subtype === 'task_updated' || block.subtype === 'task_notification') {
        const text =
          typeof block.payload.summary === 'string'
            ? block.payload.summary
            : typeof block.payload.description === 'string'
              ? block.payload.description
              : 'task running'
        const taskEndCause = claudeTaskEndCause(block.payload)
        // Leads rather than trails, so truncating a long summary cannot cut it.
        const cause = taskEndCause ? `stopped (${taskEndCause}) · ` : ''
        return [line(`● ${subagentPrefix}${cause}${truncateLine(withClaudeRuntimeSuffix(tidyTaskSummary(text), block.payload))}`, 'thinking')]
      }
      if (block.subtype === 'hook_started') {
        const name = typeof block.payload.hook_name === 'string' ? block.payload.hook_name : 'hook'
        const event = typeof block.payload.hook_event === 'string' ? block.payload.hook_event : ''
        return [line(withClaudeRuntimeSuffix(`hook ${name}${event ? ` ▸ ${event}` : ''}`, block.payload), 'system')]
      }
      if (block.subtype === 'hook_progress') {
        const name = typeof block.payload.hook_name === 'string' ? block.payload.hook_name : 'hook'
        const output =
          typeof block.payload.output === 'string' && block.payload.output
            ? block.payload.output
            : typeof block.payload.stdout === 'string'
              ? block.payload.stdout
              : ''
        return [line(withClaudeRuntimeSuffix(`hook ${name}${output ? ` · ${truncateLine(output)}` : ''}`, block.payload), 'system')]
      }
      if (block.subtype === 'hook_response') {
        const name = typeof block.payload.hook_name === 'string' ? block.payload.hook_name : 'hook'
        const outcome = typeof block.payload.outcome === 'string' ? block.payload.outcome : ''
        return [
          line(withClaudeRuntimeSuffix(`hook ${name}${outcome ? ` ${outcome}` : ''}`, block.payload), 'system'),
          ...claudeHookAdditionalContextLines(block.payload),
        ]
      }
      if (block.subtype === 'memory_recall') {
        const memories = Array.isArray(block.payload.memories) ? (block.payload.memories as Array<Record<string, unknown>>) : []
        const mode = typeof block.payload.mode === 'string' ? block.payload.mode : ''
        const head = line(
          withClaudeRuntimeSuffix(`memory ${mode || 'recall'}: ${memories.length} file${memories.length === 1 ? '' : 's'}`, block.payload),
          'system',
        )
        const previews = memories.slice(0, 2).map((m) => {
          const path = typeof m.path === 'string' ? m.path : ''
          const scope = typeof m.scope === 'string' ? m.scope : ''
          return line(`  ${scope ? `[${scope}] ` : ''}${truncateLine(path)}`, 'muted')
        })
        return [head, ...previews]
      }
      if (block.subtype === 'rate_limit_event') {
        const info =
          typeof block.payload.rate_limit_info === 'object' && block.payload.rate_limit_info !== null
            ? (block.payload.rate_limit_info as Record<string, unknown>)
            : null
        const status = typeof info?.status === 'string' ? info.status : 'updated'
        const utilization = typeof info?.utilization === 'number' ? ` · ${Math.round(info.utilization * 100)}%` : ''
        return [
          line(
            `rate limit ${status}${utilization}${typeof info?.overageEnabled === 'boolean' ? ` · extra usage ${info.overageEnabled ? 'enabled' : 'disabled'}` : ''}`,
            status === 'rejected' ? 'result_error' : 'system',
          ),
        ]
      }
      if (block.subtype === 'prompt_suggestion' && typeof block.payload.suggestion === 'string') {
        return [line(`suggestion: ${truncateLine(block.payload.suggestion)}`, 'result_ok')]
      }
      if (block.subtype === 'auth_status') {
        const text =
          typeof block.payload.error === 'string'
            ? block.payload.error
            : typeof block.payload.content === 'string' && block.payload.content.trim()
              ? block.payload.content
              : block.payload.isAuthenticating === true
                ? 'authenticating'
                : 'auth status'
        return [line(`auth: ${truncateLine(text)}`, typeof block.payload.error === 'string' ? 'result_error' : 'system')]
      }
      if (block.subtype === 'permission_denied') {
        const tool = typeof block.payload.tool_name === 'string' ? block.payload.tool_name : 'tool'
        return [line(`permission denied: ${tool}`, 'result_error')]
      }
      if (block.subtype === 'notification' && typeof block.payload.text === 'string') {
        return [line(`notice: ${truncateLine(block.payload.text)}`, 'system')]
      }
      if (block.subtype === 'model_refusal_fallback') {
        const from = typeof block.payload.original_model === 'string' ? block.payload.original_model : '?'
        const to = typeof block.payload.fallback_model === 'string' ? block.payload.fallback_model : '?'
        const category = typeof block.payload.api_refusal_category === 'string' ? block.payload.api_refusal_category : ''
        const verb = block.payload.direction === 'revert' ? 'reverted' : 'fell back'
        // scope 'local' (subagent/side-question/background fork) leaves the
        // session model unchanged — say so, or this reads as a session-wide
        // swap. Absent on older CLIs; treat as session-wide.
        const scopeNote = block.payload.scope === 'local' ? ' (this response only)' : ''
        return [line(`refusal: ${verb} ${from} → ${to}${scopeNote}${category ? ` (${category})` : ''}`, 'result_error')]
      }
      // Refusal with nothing to fall back to: the turn is over, not degraded.
      if (block.subtype === 'model_refusal_no_fallback') {
        const model = typeof block.payload.original_model === 'string' ? block.payload.original_model : 'model'
        const category = typeof block.payload.api_refusal_category === 'string' ? block.payload.api_refusal_category : ''
        return [line(`refusal: ${model} refused, no fallback${category ? ` (${category})` : ''}`, 'result_error')]
      }
      if (block.subtype === 'worker_shutting_down') {
        const reason = typeof block.payload.reason === 'string' && block.payload.reason ? block.payload.reason : 'unknown'
        return [line(`worker shutting down (${reason.replace(/_/g, ' ')})`, 'result_error')]
      }
      if (block.subtype === 'conversation_reset') {
        const next = typeof block.payload.new_conversation_id === 'string' ? block.payload.new_conversation_id : ''
        const trigger = typeof block.payload.trigger === 'string' ? block.payload.trigger.replace(/_/g, ' ') : ''
        return [line(`conversation reset${trigger ? ` (${trigger})` : ''}${next ? ` → ${next.slice(0, 8)}` : ''}`, 'system')]
      }
      if (block.subtype === 'informational' || block.subtype === 'history_gap') {
        return informationalLines(block.payload, true)
      }
      if (block.subtype === 'session_writes_lost') return [line(truncateLine(lostWritesText(block.payload)), 'result_error')]
      if (block.subtype === 'compact_boundary') return [line(withClaudeRuntimeSuffix(compactionText(block.payload), block.payload), 'system')]
      if (block.subtype === 'api_retry') {
        const resetsAt = usageLimitResetsAt(block.payload)
        if (resetsAt !== null) return [line(usageLimitWaitText(resetsAt), 'result_error')]
      }
      return [line(withClaudeRuntimeSuffix(`system ${block.subtype}`, block.payload), 'system')]
    }
    case 'image':
      return [line('image attachment', 'muted')]
    default:
      return []
  }
}

export function formatTranscriptLines(messages: ThreadedMessage[]): string[] {
  const activeForms = buildTaskActiveForms(messages)
  const lines = messages.flatMap((message) => {
    const role = message.role === 'assistant' ? getAssistantLabel(message.provider) : message.role.toUpperCase()
    const header = `${role}${message.timestamp ? ` ${formatTimestamp(message.timestamp)}` : ''}`
    const body = message.blocks.flatMap((b) => formatBlock(b, activeForms))
    return [header, ...body.map((entry) => `  ${entry.text}`), '']
  })

  return lines
}

function cardLineLimit(density: TuiDensity): number {
  switch (density) {
    case 'comfortable':
      return 3
    case 'dense':
      return 6
    default:
      return MAX_CARD_LINES
  }
}

const DAY_LABEL_FORMATTER = new Intl.DateTimeFormat('en-AU', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})

// The label is a function of the local calendar day alone, and a transcript
// spans a handful of days — so format each day once rather than once per card.
const DAY_LABEL_CACHE_MAX = 512
const dayLabelCache = new Map<number, string>()

function formatDayLabel(parsed: Date | null): string | undefined {
  if (!parsed) return undefined
  if (Number.isNaN(parsed.getTime())) return undefined
  const day = parsed.getFullYear() * 10_000 + parsed.getMonth() * 100 + parsed.getDate()
  const cached = dayLabelCache.get(day)
  if (cached !== undefined) return cached
  const label = DAY_LABEL_FORMATTER.format(parsed)
  if (dayLabelCache.size >= DAY_LABEL_CACHE_MAX) dayLabelCache.clear()
  dayLabelCache.set(day, label)
  return label
}

const TOOL_ROW_MAX_CHARS = 400

function compactPreviewLines(lines: TuiTranscriptCardLine[], limit: number, emptyText: string, emptyTone: TuiTranscriptLineTone): TuiTranscriptCardLine[] {
  const visible: TuiTranscriptCardLine[] = []
  let count = 0
  for (const entry of lines) {
    // A tool row's command is already bounded where it is formatted; the renderer clips it to the pane.
    const text = truncateLine(entry.text.trim(), entry.tone === 'tool' ? TOOL_ROW_MAX_CHARS : undefined)
    if (!text) continue
    count++
    if (visible.length < limit) {
      visible.push(text === entry.text ? entry : { text, tone: entry.tone })
    }
  }
  if (count === 0) return [line(emptyText, emptyTone)]
  if (count > limit) visible[limit - 1] = line(`… ${count - (limit - 1)} more`, 'dim')
  return visible
}

function compactCardLines(lines: TuiTranscriptCardLine[], density: TuiDensity): TuiTranscriptCardLine[] {
  return compactPreviewLines(lines, cardLineLimit(density), 'No visible content', 'dim')
}

function compactAutoFoldLines(lines: TuiTranscriptCardLine[]): TuiTranscriptCardLine[] {
  // A GitHub card's outcome (the verdict, failing checks, the URL) is the point of it; two lines would hide all three.
  const limit = lines[0]?.text.startsWith('tool GitHub:') ? 7 : 2
  return compactPreviewLines(lines, limit, 'Technical activity', 'muted')
}

function compactMermaidLines(lines: TuiTranscriptCardLine[]): TuiTranscriptCardLine[] {
  const diagramIndex = lines.findIndex((entry) => entry.text === '[diagram: mermaid]' || entry.text.startsWith('[diagram: mermaid render failed:'))
  if (diagramIndex === -1) return compactCardLines(lines, 'balanced')

  const sourceIndex = lines.findIndex((entry) => entry.text === '[source: mermaid]')
  const intro = lines
    .slice(0, diagramIndex)
    .map((entry) => ({
      text: truncateLine(entry.text.trim()),
      tone: entry.tone,
    }))
    .filter((entry) => entry.text.length > 0)
    .slice(0, 2)

  const diagramEnd = sourceIndex > diagramIndex ? sourceIndex : lines.length
  const diagramLineCount = Math.max(diagramEnd - diagramIndex - 1, 0)
  return [...intro, line(`Mermaid diagram · ${diagramLineCount} rendered line${diagramLineCount === 1 ? '' : 's'} · source below · e expand`, 'muted')]
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`
  return String(n)
}

function formatUsageSummary(message: ThreadedMessage): string | undefined {
  if (!message.usage) return undefined
  const parts = [`${fmtTokens(message.usage.input_tokens)}↑`, `${fmtTokens(message.usage.output_tokens)}↓`]
  const cacheRead = message.usage.cache_read_input_tokens ?? 0
  if (cacheRead > 0) parts.push(`⚡${fmtTokens(cacheRead)}`)
  return parts.join(' ')
}

const INSIGHT_RE = /`★\s*Insight\s*─+`/

type CardBlockAnalysis = {
  category: TuiTranscriptCardCategory
  hasSyntheticEdit: boolean
  pending: boolean
}

function analyzeCardBlocks(message: ThreadedMessage): CardBlockAnalysis {
  let hasDiff = false
  let hasInsight = false
  let hasOperationalBlock = false
  let hasSyntheticEdit = false
  let pending = false

  for (const block of message.blocks) {
    if (block.type === 'tool_thread') {
      const toolName = canonicalToolName(block.toolUse.name)
      const shellChanged = Boolean(block.result?.fileChanges)
      hasDiff ||= shellChanged || DIFF_TOOL_NAMES.has(toolName)
      hasSyntheticEdit ||= shellChanged || toolName === 'Edit' || toolName === 'MultiEdit' || toolName === 'Write'
      pending ||= !block.result
      if (!pending && message.provider === 'codex' && toolName === 'Bash') {
        const status = toolInputRecord(block).status
        pending = status === 'inProgress' || status === 'running'
      }
      hasOperationalBlock = true
      continue
    }
    if (block.type === 'text') {
      hasInsight ||= INSIGHT_RE.test(block.text)
      hasOperationalBlock ||= isAgentProtocolText(block.text)
      continue
    }
    // A `!command` and a local slash command's output are what the user asked
    // to see — the native CLIs print them inline — so they are conversation,
    // not operational chrome folded behind `e` like the agent's own tool calls.
    hasOperationalBlock ||=
      block.type === 'task_notification' || block.type === 'system_reminder' || block.type === 'slash_command' || block.type === 'claude_system'
  }

  const category = message.role === 'system' ? 'system' : hasDiff ? 'diff' : hasInsight ? 'insight' : hasOperationalBlock ? 'technical' : 'conversation'
  return { category, hasSyntheticEdit, pending }
}

function cardSearchText(expandedLines: TuiTranscriptCardLine[]): string {
  return expandedLines.map((entry) => entry.text).join('\n')
}

function cardSearchHaystack(label: string, searchText: string): string {
  return `${label}\n${searchText}`.toLowerCase()
}

// A format request already owns the threaded source, and a detail reply
// delivers it alongside the cards. Only a marker needs to cross the wire.
// Keep complex and very large results on the worker.
type WireCard = TuiTranscriptCard & { deferredTool?: true }

function canDeferTool(blocks: ThreadedBlock[]): boolean {
  const tool = blocks.at(-1)
  if (tool?.type !== 'tool_thread') return false
  const name = canonicalToolName(tool.toolUse.name)
  if (name !== 'Bash' && name !== 'Read' && name !== 'Grep' && name !== 'Glob') return false
  if (blocks.length !== 1 && !(blocks.length === 2 && blocks[0]?.type === 'thinking' && thinkingTranscriptText(blocks[0]).length <= 4096)) return false
  if (tool.result?.fileChanges) return false
  const raw = tool.result?.content
  const content = Array.isArray(raw) && raw.length === 1 && raw[0]?.type === 'text' ? raw[0].text : raw
  if (typeof content !== 'string' || content.length < 512 || content.length > 65536 || content.includes('\x1b')) return false
  return !tool.toolUse.pluginCard && !mcpToolIdForThread(tool) && !tool.toolUse.input.asyncUserInput && !hasExpandedToolFormatter(name)
}

// Keep the message envelope when its blocks live on a source page.
type ToolSource = ThreadedBlock[] | Pick<ThreadedMessage, 'blocks'>
const deferredTools = new WeakMap<TuiTranscriptCard, ToolSource>()
function sourceBlocks(source: ToolSource) {
  return Array.isArray(source) ? source : source.blocks
}

// The built-in formatter was selected when the card was created. A plugin
// registered later must not change either the search result or the output.
function expandedToolBlock(block: ThreadedBlock) {
  return withBlockExtras(block, formatBlockExpandedContent(block, undefined, undefined, true))
}

function expandTool(card: TuiTranscriptCard) {
  const blocks = sourceBlocks(deferredTools.get(card)!)
  const { processedLines, codeBlocks } = extractCodeBlocksFromBlocks(blocks, expandedToolBlock)
  deferredTools.delete(card)
  toolSummaries.delete(card)
  Object.defineProperty(card, 'expandedLines', { value: processedLines, writable: true, enumerable: true, configurable: true })
  if (Object.getOwnPropertyDescriptor(card, 'codeBlocks')?.get) {
    Object.defineProperty(card, 'codeBlocks', { value: codeBlocks.length ? codeBlocks : undefined, writable: true, enumerable: true, configurable: true })
  }
}

const DEFERRED_LINES: PropertyDescriptor = {
  configurable: true,
  enumerable: true,
  get(this: TuiTranscriptCard) {
    expandTool(this)
    return this.expandedLines
  },
  set(this: TuiTranscriptCard, lines) {
    expandTool(this)
    this.expandedLines = lines
  },
}
const DEFERRED_CODE: PropertyDescriptor = {
  configurable: true,
  enumerable: true,
  get(this: TuiTranscriptCard) {
    expandTool(this)
    return this.codeBlocks
  },
  set(this: TuiTranscriptCard, value) {
    expandTool(this)
    this.codeBlocks = value
  },
}

function installToolExpansion(card: WireCard, blocks: ToolSource) {
  delete card.deferredTool
  deferredTools.set(card, blocks)
  Object.defineProperty(card, 'expandedLines', DEFERRED_LINES)
  const tool = card.toolNames?.length ? undefined : sourceBlocks(blocks).at(-1)
  const name = card.toolNames?.[0] ?? (tool?.type === 'tool_thread' ? tool.toolUse.name : '')
  if (canonicalToolName(name) === 'Read') Object.defineProperty(card, 'codeBlocks', DEFERRED_CODE)
}

// A card's two search strings are its expanded lines over again — 46% of a
// card's bytes — and nothing reads them until a search runs. A card formatted
// with `deferSearchText` carries '' in both (so its key order is unchanged),
// and deferTranscriptCardSearchText makes those two keys derive themselves on
// first read. Every reader sees exactly what an eager card holds.
type SearchLines = (card: TuiTranscriptCard) => TuiTranscriptCardLine[]
const deferredSearchCards = new WeakMap<TuiTranscriptCard, SearchLines | undefined>()

// A storage adapter may read a temporary body for search without turning
// every matched or rejected card into a permanently expanded object.
export function setTranscriptSearchLines(card: TuiTranscriptCard, read: SearchLines) {
  deferredSearchCards.set(card, read)
}

// Deferred tools have no text fences or MCP blocks. Their optional Read
// code block is separate from the lines, so scans can skip parsing the file.
function deferredToolLines(blocks: ThreadedBlock[]) {
  const lines: TuiTranscriptCardLine[] = []
  for (const block of blocks) {
    const normalized = block.type === 'tool_thread' ? normalizeToolThreadForTui(block) : block
    for (const line of expandedToolBlock(normalized)) if (line.text.trim()) lines.push(line)
  }
  return lines
}

export function transcriptSearchText(card: TuiTranscriptCard): string {
  if (!deferredSearchCards.has(card)) return card.searchText
  const blocks = deferredTools.get(card)
  if (blocks) return cardSearchText(deferredToolLines(sourceBlocks(blocks)))
  return cardSearchText(deferredSearchCards.get(card)?.(card) ?? card.expandedLines)
}

type ToolSummary = {
  header: TuiTranscriptCardLine | undefined
  singleHeader: boolean
  error: boolean
  warning: boolean
}
const toolSummaries = new WeakMap<TuiTranscriptCard, ToolSummary>()

export function summarizeToolLines(lines: TuiTranscriptCardLine[]): ToolSummary {
  return {
    header: lines.find((line) => line.tone === 'tool') ?? lines[0],
    singleHeader: lines[0]?.tone === 'tool' && !lines.some((line, i) => i > 0 && (line.tone === 'tool' || line.tone === 'thinking')),
    error: lines.some((line) => line.tone === 'result_error'),
    warning: lines.some((line) => line.tone === 'system'),
  }
}

// Grouping and status markers scan the whole transcript on live updates.
// Keep only the header and flags, never the command output or source file.
export function summarizeDeferredToolSource(blocks: ThreadedBlock[]): ToolSummary {
  return summarizeToolLines(deferredToolLines(blocks))
}

export function deferredToolSummary(card: TuiTranscriptCard): ToolSummary | undefined {
  const cached = toolSummaries.get(card)
  if (cached) return cached
  const blocks = deferredTools.get(card)
  if (!blocks) return undefined
  const summary = summarizeDeferredToolSource(sourceBlocks(blocks))
  toolSummaries.set(card, summary)
  return summary
}

function cacheSearchValue(card: TuiTranscriptCard, key: 'searchText' | 'searchHaystackLower', value: string) {
  if (key === 'searchText') deferredSearchCards.delete(card)
  Object.defineProperty(card, key, { value, writable: true, enumerable: true, configurable: true })
  return value
}

const DEFERRED_SEARCH_TEXT: PropertyDescriptor = {
  get(this: TuiTranscriptCard) {
    return cacheSearchValue(this, 'searchText', transcriptSearchText(this))
  },
  set(this: TuiTranscriptCard, value: string) {
    cacheSearchValue(this, 'searchText', value)
  },
  enumerable: true,
  configurable: true,
}
const DEFERRED_SEARCH_HAYSTACK: PropertyDescriptor = {
  get(this: TuiTranscriptCard) {
    // The reader owns the short-lived lowercase cache.
    return cardSearchHaystack(this.label, transcriptSearchText(this))
  },
  set(this: TuiTranscriptCard, value: string) {
    cacheSearchValue(this, 'searchHaystackLower', value)
  },
  enumerable: true,
  configurable: true,
}

/** Makes a card formatted with `deferSearchText` derive its search strings on
 *  first read. Returns the same card. */
export function deferTranscriptCardSearchText(card: TuiTranscriptCard, blocks?: ToolSource, summary?: ToolSummary): TuiTranscriptCard {
  if (summary) toolSummaries.set(card, summary)
  if ((card as WireCard).deferredTool) {
    if (!blocks) throw new Error('Missing threaded source for deferred tool output')
    installToolExpansion(card, blocks)
  }
  if (!deferredSearchCards.has(card)) deferredSearchCards.set(card, undefined)
  Object.defineProperty(card, 'searchText', DEFERRED_SEARCH_TEXT)
  Object.defineProperty(card, 'searchHaystackLower', DEFERRED_SEARCH_HAYSTACK)
  return card
}

/** `{ ...card, lines, compactSummary }` for a card that may still be deferring
 *  its search strings: a spread would read them, which derives both for every
 *  card of a density switch. The copy defers too, and keeps the key order. */
export function withTranscriptCardPreview(card: TuiTranscriptCard, lines: TuiTranscriptCardLine[], compactSummary: string): TuiTranscriptCard {
  if (!deferredSearchCards.has(card) && !deferredTools.has(card) && !Object.getOwnPropertyDescriptor(card, 'searchHaystackLower')?.get) {
    return { ...card, lines, compactSummary }
  }
  const copy = {} as Record<string, unknown>
  const blocks = deferredTools.get(card)
  const source = card as unknown as Record<string, unknown>
  for (const key of Object.keys(card)) {
    if (blocks && (key === 'expandedLines' || key === 'codeBlocks')) {
      copy[key] = undefined
      continue
    }
    copy[key] = key === 'searchText' || key === 'searchHaystackLower' ? '' : source[key]
  }
  if (blocks) copy.deferredTool = true
  copy.lines = lines
  copy.compactSummary = compactSummary
  return deferTranscriptCardSearchText(copy as unknown as TuiTranscriptCard, blocks)
}

export function formatTranscriptCard(
  message: ThreadedMessage,
  density: TuiDensity = 'balanced',
  activeForms?: TaskActiveForms,
  taskRegistry?: TaskRegistry,
  durationMs?: number,
  deferSearchText = false,
): TuiTranscriptCard {
  // Older Codex snapshots encoded attachments as text. Strip those payloads
  // before formatting/searching and carry previews separately from prose.
  const images: string[] = []
  const cleanText = (text: string): string =>
    !text.includes('data:image/')
      ? text
      : text.replace(/(?:\[image\]\s*)?data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/g, (_match, mime: string, data: string) => {
          images.push(`data:${mime};base64,${data.replace(/\s/g, '')}`)
          return '[image attachment]'
        })
  const collectImage = (block: unknown): void => {
    const image = inlineImageBlock(block)
    if (image?.source) images.push(`data:${image.source.media_type};base64,${image.source.data.replace(/\s/g, '')}`)
  }
  // Only copy the path to an embedded data URI. Ordinary text and large
  // tool results can be read directly from the immutable threaded message.
  const cleanResult = (result: ToolResultBlock): ToolResultBlock => {
    if (typeof result.content === 'string') {
      const content = cleanText(result.content)
      return content === result.content ? result : { ...result, content }
    }
    let content: ContentBlock[] | undefined
    for (const [index, block] of result.content.entries()) {
      collectImage(block)
      const next =
        block.type === 'tool_result'
          ? cleanResult(block as ToolResultBlock)
          : block.type === 'text' && typeof block.text === 'string' && block.text.includes('data:image/')
            ? { ...block, text: cleanText(block.text) }
            : block
      if (next !== block) (content ??= result.content.slice())[index] = next
    }
    return content ? { ...result, content } : result
  }
  let cleaned: ThreadedBlock[] | undefined
  for (let i = 0; i < message.blocks.length; i++) {
    const block = message.blocks[i]!
    collectImage(block)
    if (block.type === 'tool_thread' && block.result) {
      const result = cleanResult(block.result)
      if (result !== block.result) (cleaned ??= message.blocks.slice())[i] = { ...block, result }
    } else if (block.type === 'text') {
      const text = cleanText(block.text)
      if (text !== block.text) (cleaned ??= message.blocks.slice())[i] = { ...block, text }
    }
  }
  if (cleaned) message = { ...message, blocks: cleaned }
  const contentKind = transcriptContentKind(message)
  if (contentKind === 'summary') message = summaryForDisplay(message)
  // SDK notifications arrive as injected user or system messages. Draw them
  // outside tool groups without creating a new user turn or prompt marker.
  if (contentKind === 'notification') message = { ...message, role: 'assistant' }
  const baseLabel = message.role === 'assistant' ? getAssistantLabel(message.provider) : message.role.toUpperCase()
  const originKind = message.origin?.kind ?? ''
  const isSubagent = originKind.startsWith('subagent:')
  // Origin kind carries the spawn chain (`subagent:parent/child`); repeat the
  // arrow per nesting level for depth-2+ agents.
  const subagentDepth = isSubagent ? originKind.slice('subagent:'.length).split('/').length : 0
  const isPeerSend = message.origin?.subkind === 'peer-send-message'
  const subagentLabel = isSubagent ? `${baseLabel} ${'↪'.repeat(Math.min(Math.max(subagentDepth, 1), 3))} sub` : isPeerSend ? `${baseLabel} ⇄ peer` : baseLabel
  const taskSuffix = isSubagent && message.taskDescription ? ` · task: ${truncateLine(message.taskDescription, 48)}` : ''
  const requestSuffix = message.requestId ? ` · req:${message.requestId.slice(0, 10)}` : ''
  const label = `${subagentLabel}${taskSuffix}${requestSuffix}`
  const previewLines: TuiTranscriptCardLine[] = []
  for (const block of message.blocks) previewLines.push(...formatBlock(block, activeForms, taskRegistry))
  const deferTool = deferSearchText && !cleaned && canDeferTool(message.blocks)
  const {
    processedLines: expandedLines,
    codeBlocks,
    hasMermaidDiagrams,
  } = deferTool
    ? { processedLines: [], codeBlocks: [], hasMermaidDiagrams: false }
    : extractCodeBlocksFromBlocks(message.blocks, (block) => formatBlockExpanded(block, activeForms, taskRegistry))
  if (!deferTool) attachTuiAnsiRuns(expandedLines, message.blocks)
  const parsedTimestamp = message.timestamp ? new Date(message.timestamp) : null
  const blockAnalysis = analyzeCardBlocks(message)
  const asyncQuestions = message.blocks.some((block) => block.type === 'tool_thread' && block.toolUse.input.asyncUserInput === true)
  const subagentsOnly = message.blocks.length > 0 && message.blocks.every((block) => block.type === 'text' && block.subagentActivity)
  // Drawn as plain rows: as a tool card each record would get a header of its own and be folded.
  const category = asyncQuestions || subagentsOnly || contentKind === 'notification' ? 'conversation' : blockAnalysis.category
  const reasoningOnly = message.blocks.length > 0 && message.blocks.every((block) => block.type === 'thinking' && block.reasoning)
  const autoFold = reasoningOnly || (category !== 'conversation' && category !== 'insight')
  const previewSourceLines = previewLines
  const collapsedLines =
    reasoningOnly && previewSourceLines.length === 0
      ? []
      : asyncQuestions
        ? expandedLines
        : hasMermaidDiagrams
          ? compactMermaidLines(expandedLines)
          : autoFold
            ? compactAutoFoldLines(previewSourceLines)
            : compactCardLines(previewSourceLines, density)
  const compactSummary = collapsedLines.map((entry) => entry.text).join(' · ')

  const searchText = deferSearchText ? '' : cardSearchText(expandedLines)
  return {
    ...(deferTool ? { deferredTool: true as const } : {}),
    toolNames: toolNamesOf(message.blocks),
    ...(message.provider === 'codex' && message.blocks.length === 1 && message.blocks[0].type === 'tool_thread' ? codexCommandForCard(message.blocks[0]) : {}),
    asyncQuestions: asyncQuestions
      ? message.blocks.flatMap((block) => (block.type === 'tool_thread' ? readAsyncQuestions(block.toolUse.input) : []))
      : undefined,
    images: images.length ? [...new Set(images)] : undefined,
    key: message.uuid,
    role: message.role,
    provider: message.provider,
    label,
    category,
    autoFold,
    contentKind,
    notice: contentKind === 'notification' ? backgroundNotice(message) : undefined,
    thinkingTranscript: reasoningOnly || undefined,
    compactSummary,
    usageSummary: formatUsageSummary(message),
    durationLabel: turnDurationLabel(durationMs),
    timestamp: parsedTimestamp ? formatTimestamp(parsedTimestamp) : undefined,
    timestampMs: parsedTimestamp && !Number.isNaN(parsedTimestamp.getTime()) ? parsedTimestamp.getTime() : undefined,
    dayKey: parsedTimestamp && !Number.isNaN(parsedTimestamp.getTime()) ? parsedTimestamp.toISOString().slice(0, 10) : undefined,
    dayLabel: formatDayLabel(parsedTimestamp),
    lines: collapsedLines,
    expandedLines,
    searchText,
    searchHaystackLower: deferSearchText ? '' : cardSearchHaystack(label, searchText),
    codeBlocks: codeBlocks.length > 0 ? codeBlocks : undefined,
    editDiff: blockAnalysis.hasSyntheticEdit ? synthesizeEditDiff(message) : undefined,
    markdownContent:
      !asyncQuestions && !subagentsOnly && (category === 'conversation' || category === 'insight') ? extractMarkdownContent(message.blocks) : undefined,
    hasMermaidDiagrams,
    subagentDepth: subagentDepth > 0 ? subagentDepth : undefined,
    resumeReason: message.resumeReason,
    pending: (!asyncQuestions && blockAnalysis.pending) || undefined,
    fileEdits: cardFileEdits(message),
    toolTimings: cardToolTimings(message),
    ...(subagentsOnly
      ? { subagents: message.blocks.flatMap((block) => (block.type === 'text' && block.subagentActivity ? [block.subagentActivity] : [])) }
      : {}),
  }
}

/** A Bash call this slow is worth a second look: its status line is tinted and the timing view ranks it. */
export const SLOW_TOOL_MS = 30_000

function cardToolTimings(message: ThreadedMessage): ToolTiming[] | undefined {
  if (message.role !== 'assistant') return undefined
  const timings: ToolTiming[] = []
  for (const block of message.blocks) {
    if (block.type !== 'tool_thread' || block.toolUse.name !== 'Bash' || !block.result) continue
    const { durationMs } = parseBashResultMeta(resultRawTextOf(block) ?? '')
    if (durationMs == null || durationMs <= 0) continue
    const command = toolStringParam(block.toolUse.input ?? {}, ['command', 'cmd', 'script']) ?? 'command'
    timings.push({ name: 'Bash', label: compactOneLine(command, 160), durationMs })
  }
  return timings.length > 0 ? timings : undefined
}

/**
 * A background task's summary quotes its command, HTML-escaped (`&lt;&lt;'EOF'`) and often a whole
 * script. Decode it and keep the command's first line, so one notice is one row.
 */
export function tidyTaskSummary(text: string): string {
  const decoded = text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
  const quoted = /^([\s\S]*?")([^"]*)("[^"]*)$/.exec(decoded)
  if (!quoted) return decoded.includes('\n') ? `${decoded.split('\n')[0]!.trimEnd()}…` : decoded
  const lines = quoted[2]!.split('\n')
  return lines.length > 1 ? `${quoted[1]}${lines[0]!.trimEnd()}…${quoted[3]}` : decoded
}

function cardFileEdits(message: ThreadedMessage): FileEditStat[] | undefined {
  if (message.role !== 'assistant') return undefined
  const calls: Array<{ name: string; input: Record<string, unknown>; failed: boolean; fileChanges?: ShellFileChanges }> = []
  for (const block of message.blocks) {
    if (block.type !== 'tool_thread') continue
    calls.push({ name: block.toolUse.name, input: block.toolUse.input ?? {}, failed: block.result?.is_error === true, fileChanges: block.result?.fileChanges })
  }
  if (calls.length === 0) return undefined
  const stats = fileEditStatsFromToolCalls(calls)
  return stats.length > 0 ? stats : undefined
}

// The caller must have validated unchanged message content, task context and
// turn duration. Only the collapsed conversation preview depends on density;
// share the expanded lines/code data between variants instead of rebuilding
// and retaining another copy of that content.
export function reformatTranscriptCardDensity(
  message: ThreadedMessage,
  density: TuiDensity,
  previous: TuiTranscriptCard,
  activeForms?: TaskActiveForms,
  taskRegistry?: TaskRegistry,
): TuiTranscriptCard {
  if (previous.images?.length) {
    const reformatted = formatTranscriptCard(message, density, activeForms, taskRegistry)
    return { ...previous, lines: reformatted.lines, compactSummary: reformatted.compactSummary }
  }
  if (previous.autoFold || previous.hasMermaidDiagrams) return previous
  const previewLines: TuiTranscriptCardLine[] = []
  for (const block of message.blocks) previewLines.push(...formatBlock(block, activeForms, taskRegistry))
  const lines = compactCardLines(previewLines, density)
  return { ...previous, lines, compactSummary: lines.map((entry) => entry.text).join(' · ') }
}

/** How a turn's elapsed time reads on a card; undefined when there is none to show. */
export function turnDurationLabel(durationMs: number | undefined): string | undefined {
  return durationMs != null && durationMs > 0 ? formatDurationMs(durationMs) : undefined
}

/**
 * The card for the same message whose turn now has a different elapsed time.
 * A turn's duration runs to its newest message, so while a turn streams every
 * card in it gets a new duration on each poll — and nothing else about those
 * cards has changed. The caller must have validated unchanged message content,
 * task context and density. Returns `previous` itself when the label reads the
 * same, so a sub-second step does not mint a new card.
 */
export function retimeTranscriptCard(previous: TuiTranscriptCard, durationMs?: number): TuiTranscriptCard {
  const durationLabel = turnDurationLabel(durationMs)
  return durationLabel === previous.durationLabel ? previous : { ...previous, durationLabel }
}

export function formatTranscriptCards(messages: ThreadedMessage[], density: TuiDensity = 'balanced'): TuiTranscriptCard[] {
  const { activeForms, taskRegistry } = buildTranscriptTaskContext(messages)
  const durations = computeTurnDurationsMs(messages)
  return messages.map((message) =>
    deferTranscriptCardSearchText(formatTranscriptCard(message, density, activeForms, taskRegistry, durations.get(message.uuid), true), message.blocks),
  )
}

export function formatSessionLabel(session: Session): string {
  const title = sessionDisplayTitle(session.customTitle, session.summary) ?? '(untitled session)'
  const provider = session.provider ?? 'claude'
  const project = pathBasename(session.cwd) || 'no-project'
  return truncateLine(`${provider.padEnd(8)} ${title} · ${project}`, 110)
}

export function formatSessionTitle(session: Session): string {
  return truncateLine(sessionDisplayTitle(session.customTitle, session.summary) ?? '(untitled session)', 72)
}

export function formatSessionProject(session: Session): string {
  if (isScratchDir(session.cwd)) return SCRATCH_PROJECT_LABEL
  return truncateLine(pathBasename(session.cwd) || 'no-project', 28)
}

export function formatProviderLabel(provider?: Session['provider']): string {
  return (provider ?? 'claude').toUpperCase()
}

function formatBlockExpanded(block: ThreadedBlock, activeForms?: TaskActiveForms, taskRegistry?: TaskRegistry): TuiTranscriptCardLine[] {
  return withBlockExtras(block, formatBlockExpandedContent(block, activeForms, taskRegistry))
}

function formatBlockExpandedContent(
  block: ThreadedBlock,
  activeForms?: TaskActiveForms,
  taskRegistry?: TaskRegistry,
  builtInOnly = false,
): TuiTranscriptCardLine[] {
  switch (block.type) {
    case 'text': {
      if (block.subagentActivity) return [subagentLine(block)]
      const protocolLines = textLinesForProtocolAwareBlock(block.text, true)
      if (protocolLines) return protocolLines
      return block.text.trim()
        ? sanitizeLine(readableContextText(block.text))
            .trim()
            .split('\n')
            .map((l) => line(l.trimEnd()))
        : []
    }

    case 'thinking': {
      if (!hasReasoningContent(block)) return []
      const content = thinkingTranscriptText(block)
      if (!content) return block.reasoning ? [line(reasoningLabel(block), 'thinking')] : []
      return [
        ...(block.reasoning ? [line(reasoningLabel(block), 'thinking')] : []),
        ...content
          .split('\n')
          .map((ln) => line(ln.trim(), 'thinking'))
          .filter((entry) => entry.text.length > 0),
      ]
    }

    case 'plugin_block':
      return pluginSystemCardLines(block.card, true)

    case 'tool_thread': {
      if (block.toolUse.pluginCard) return pluginToolCardLines(block, true)
      const normalizedBlock = normalizeToolThreadForTui(block)
      const registered = !builtInOnly && formatRegisteredToolExpanded(normalizedBlock)
      if (registered) return registered
      const input = toolInputRecord(normalizedBlock)
      const toolName = normalizedBlock.toolUse.name

      const coordinatorLines = formatCoordinatorTool(normalizedBlock, true)
      if (coordinatorLines) return coordinatorLines

      const githubLines = githubToolLines(normalizedBlock, true)
      if (githubLines) return githubLines
      const beadsLines = beadsToolLines(normalizedBlock, true)
      if (beadsLines) return beadsLines

      if (TASK_TOOL_NAMES.has(toolName)) {
        return formatTaskTool(normalizedBlock, true, activeForms, taskRegistry)
      }

      if (OPENCODE_TASK_TOOL_NAMES.has(toolName)) {
        return formatOpenCodeTaskTool(normalizedBlock, true)
      }

      if (toolName === 'AskUserQuestion') {
        return formatAskUserQuestionTool(normalizedBlock, true)
      }

      if (toolName === 'ToolSearch') {
        return formatToolSearchTool(normalizedBlock, true)
      }

      if (toolName === 'FileChange') {
        const fcInput = normalizedBlock.toolUse.input as {
          changes?: Array<{ path?: string; kind?: unknown; diff?: string }>
        }
        const changes = fcInput.changes ?? []
        const result: TuiTranscriptCardLine[] = [line(`tool FileChange: ${changes.length} file change${changes.length === 1 ? '' : 's'}`, 'tool')]
        for (const [idx, change] of changes.entries()) {
          const filePath = typeof change.path === 'string' && change.path.trim() ? change.path : 'unknown file'
          const kind = summarizeKind(change.kind)
          if (idx > 0) result.push(line('', 'dim'))
          result.push(line(`${kind} ${filePath}`, 'diff_meta'))
          if (change.diff) result.push(...previewDiff(normalizeUnifiedDiff(change.diff), 60))
        }
        return result
      }

      if (toolName === 'Agent') {
        const description = typeof input.description === 'string' ? input.description : 'agent'
        const subagentType = typeof input.subagent_type === 'string' ? input.subagent_type : ''
        const isError = normalizedBlock.result?.is_error === true
        const parsed = parseAgentResultJson(normalizedBlock.result?.content)
        const resultText = extractAgentResultText(normalizedBlock.result?.content)
        const stats = formatAgentStatsSummary(parsed)
        const header = line(`agent ${description}${subagentType ? ` [${subagentType}]` : ''}`, 'tool')
        if (!normalizedBlock.result) return [header, line('running…', 'dim')]
        const resultLines = resultText
          ? sanitizeLine(resultText)
              .split('\n')
              .map((l) => l.trimEnd())
              .filter((l) => l.length > 0)
              .map((l) => line(l, 'agent'))
          : [line(isError ? '✗ ERROR' : '✓ done', isError ? 'result_error' : 'result_ok')]
        return [header, ...resultLines, ...(stats ? [line(stats, 'dim')] : [])]
      }

      if (toolName === 'AgentSwitch') {
        const name = toolStringParam(input, ['name']) ?? 'agent'
        const status = toolStringParam(input, ['status']) ?? (normalizedBlock.result ? 'completed' : 'pending')
        return [
          line(`agent switch: ${name}`, 'tool'),
          line(
            normalizedBlock.result?.is_error ? '✗ ERROR' : `✓ ${status}`,
            normalizedBlock.result?.is_error ? 'result_error' : normalizedBlock.result ? 'result_ok' : 'dim',
          ),
        ]
      }

      if (toolName === 'Bash') {
        const command = toolStringParam(input, ['command', 'cmd', 'script']) ?? 'command'
        const isError = normalizedBlock.result?.is_error === true
        const changes = normalizedBlock.result?.fileChanges
        const shown = `$ ${compactOneLine(command, 400)}`
        const lines: TuiTranscriptCardLine[] = changes
          ? [shellFileChangeHeader(changes), ...shellFileChangeNotes(changes), line(shown, 'dim')]
          : [line(`tool Bash: ${shown}`, 'tool')]
        if (!normalizedBlock.result) return [...lines, line('… running', 'dim')]
        const content = resultRawTextOf(normalizedBlock)
        const meta = parseBashResultMeta(content ?? '')
        const output = sanitizeLine(content ?? '')
          .split('\n')
          .map((entry) => entry.trimEnd())
          // The exit code and duration are the status line's, not something the command printed.
          .filter((entry) => entry.length > 0 && !BASH_META_LINE.test(entry) && entry !== 'No output recorded.')
        if (isError || (meta.exitCode != null && meta.exitCode !== 0)) {
          lines.push(
            line(
              [
                meta.exitCode != null && meta.exitCode !== 0 ? `✗ exit ${meta.exitCode}` : '✗ ERROR',
                meta.durationMs != null ? formatDurationMs(meta.durationMs) : '',
                output.length === 0 ? 'no output' : '',
              ]
                .filter(Boolean)
                .join(' · '),
              'result_error',
            ),
          )
        } else lines.push(line(BASH_OK_LINE, 'result_ok'))
        for (const entry of output) lines.push(changes ? { ...line(truncateLine(entry), 'muted'), belowDiff: true } : line(truncateLine(entry), 'muted'))
        return lines
      }

      if (toolName === 'TodoWrite') {
        const counts = formatTodoCounts(input)
        const todos = Array.isArray(input.todos) ? input.todos : []
        const lines: TuiTranscriptCardLine[] = [line(`tool TodoWrite: ${todos.length} todo${todos.length === 1 ? '' : 's'}`, 'tool')]
        if (counts) lines.push(line(counts, 'muted'))
        lines.push(...formatTodoChecklist(input))
        return lines
      }

      if (toolName === 'Edit' || toolName === 'MultiEdit' || toolName === 'Write') {
        const filePath = typeof input.file_path === 'string' ? input.file_path : ''
        const isError = normalizedBlock.result?.is_error === true
        // Diff content is handled via card.editDiff → <diff> component; only emit header + status here
        return [line(`tool ${toolName}${filePath ? `: ${filePath}` : ''}`, 'tool'), line(isError ? '✗ ERROR' : '✓ OK', isError ? 'result_error' : 'result_ok')]
      }

      if (toolName === 'Read') {
        const filePath = typeof input.file_path === 'string' ? input.file_path : ''
        const pages = typeof input.pages === 'string' && input.pages.trim() ? ` pages ${input.pages.trim()}` : ''
        const isError = normalizedBlock.result?.is_error === true
        const summary = readSummaryOf(normalizedBlock)
        const lines: TuiTranscriptCardLine[] = [line(`tool Read${filePath ? `: ${filePath}` : ''}${pages}`, 'tool')]
        if (!normalizedBlock.result) return lines
        lines.push(line(isError ? '✗ ERROR' : `✓ ${summary ? readSummaryStatusText(normalizedBlock) : 'OK'}`, isError ? 'result_error' : 'result_ok'))
        if (summary) {
          for (const entry of formatClaudeReadMetadata(summary)) {
            lines.push(line(`  ${entry}`, entry === 'token cap' ? 'result_error' : 'dim'))
          }
        }
        if (isError) {
          const content = resultRawTextOf(normalizedBlock)
          if (content) {
            lines.push(
              ...sanitizeLine(content)
                .trim()
                .split('\n')
                .map((l) => l.trimEnd())
                .filter((l) => l.length > 0)
                .map((l) => line(truncateLine(l), 'muted')),
            )
          }
        }
        return lines
      }

      const mcpId = mcpToolIdForThread(normalizedBlock)
      if (mcpId) {
        const isError = normalizedBlock.result?.is_error === true
        const lines: TuiTranscriptCardLine[] = [line(mcpHeaderLabel(mcpId), 'tool')]
        const inputKeys = Object.keys(input)
        for (const key of inputKeys) {
          const value = input[key]
          if (typeof value === 'string') {
            const trimmed = value.trim()
            if (!trimmed) continue
            const valueLines = sanitizeLine(trimmed)
              .split('\n')
              .map((l) => l.trimEnd())
              .filter((l) => l.length > 0)
            if (valueLines.length <= 1 && (valueLines[0]?.length ?? 0) + key.length + 2 <= MAX_PREVIEW_CHARS) {
              lines.push(line(`${key}: ${valueLines[0] ?? ''}`, 'dim'))
            } else {
              lines.push(line(`${key}:`, 'dim'))
              const shown = valueLines.slice(0, MAX_BLOCK_LINES)
              for (const l of shown) lines.push(line(`  ${truncateLine(l)}`, 'muted'))
              if (valueLines.length > shown.length) {
                lines.push(line(`  … ${valueLines.length - shown.length} more lines`, 'dim'))
              }
            }
          } else if (value == null || typeof value === 'number' || typeof value === 'boolean') {
            lines.push(line(`${key}: ${value === null ? 'null' : String(value)}`, 'dim'))
          } else {
            lines.push(line(`${key}: ${previewJson(value)}`, 'dim'))
          }
        }
        if (!normalizedBlock.result) {
          lines.push(line('… pending', 'dim'))
          return lines
        }
        const resultText = extractResultText(normalizedBlock.result.content)
        lines.push(line(isError ? '✗ ERROR' : '✓ OK', isError ? 'result_error' : 'result_ok'))
        // Result text is emitted unfiltered (no line cap, fences left in) so
        // extractCodeBlocksFromBlocks can lift fenced code into TUI code blocks.
        if (resultText) {
          const resultLines = sanitizeLine(resultText)
            .split('\n')
            .map((l) => l.trimEnd())
          for (const l of resultLines) {
            if (l.length === 0) continue
            lines.push(line(l, 'muted'))
          }
        }
        return lines
      }

      const target =
        typeof input.file_path === 'string'
          ? input.file_path
          : typeof input.path === 'string'
            ? input.path
            : typeof input.command === 'string'
              ? input.command
              : typeof input.pattern === 'string'
                ? input.pattern
                : ''

      const toolLines: TuiTranscriptCardLine[] = [line(`tool ${toolName}${target ? `: ${target}` : ''}`, 'tool')]
      const isError = normalizedBlock.result?.is_error === true
      const content =
        typeof normalizedBlock.result?.content === 'string'
          ? sanitizeLine(normalizedBlock.result.content).trim()
          : Array.isArray(normalizedBlock.result?.content)
            ? sanitizeLine(extractResultText(normalizedBlock.result.content)).trim() || null
            : null

      if (content) {
        toolLines.push(line(isError ? '✗ ERROR' : '✓ OK', isError ? 'result_error' : 'result_ok'))
        toolLines.push(
          ...content
            .split('\n')
            .map((l) => l.trimEnd())
            .filter((l) => l.length > 0)
            .map((l) => line(truncateLine(l), 'muted')),
        )
      } else if (normalizedBlock.result) {
        toolLines.push(line(isError ? '✗ ERROR' : '✓ OK', isError ? 'result_error' : 'result_ok'))
      }
      return toolLines
    }

    case 'task_notification':
      return [line(`task ${block.status}: ${truncateLine(block.summary || block.taskId)}`, 'muted')]
    case 'system_reminder':
      return [line(`system reminder: ${truncateLine(block.content)}`, 'system')]
    case 'coordinator_brief':
      return coordinatorBriefLines(block)
    case 'coordinator_mail':
      return coordinatorMailLines(block, true)
    case 'slash_command':
      return [line(truncateLine(`/${block.command.replace(/^\/+/, '')} ${block.args}`.trim()), 'tool')]
    case 'local_command_stdout':
      return block.stdout.trim()
        ? sanitizeLine(block.stdout)
            .trim()
            .split('\n')
            .map((l) => line(l.trimEnd(), 'dim'))
        : []
    case 'bash_input':
      return [line(`! ${sanitizeLine(block.command).trim()}`, 'tool')]
    case 'bash_output': {
      const lines: TuiTranscriptCardLine[] = []
      if (block.stdout.trim()) {
        lines.push(
          ...sanitizeLine(block.stdout)
            .trim()
            .split('\n')
            .map((l) => line(l.trimEnd(), 'dim')),
        )
      }
      if (block.stderr.trim()) {
        lines.push(
          ...sanitizeLine(block.stderr)
            .trim()
            .split('\n')
            .map((l) => line(l.trimEnd(), 'result_error')),
        )
      }
      return lines.length > 0 ? lines : [line('(no output)', 'dim')]
    }
    case 'claude_system': {
      {
        const pluginCard = (block.payload as { pluginCard?: PluginToolCard }).pluginCard
        if (pluginCard) return pluginSystemCardLines(pluginCard, true)
      }
      const errorCode = typeof block.payload.error === 'string' ? block.payload.error : ''
      if (errorCode) {
        const apiStatus = typeof block.payload.api_error_status === 'number' ? block.payload.api_error_status : null
        const label = errorCode === 'model_not_found' ? 'Model not available — pick a different model' : errorCode.replace(/_/g, ' ')
        const lines: TuiTranscriptCardLine[] = [line(`● ${label}`, 'result_error')]
        if (apiStatus != null) lines.push(line(`  HTTP ${apiStatus}`, 'dim'))
        const errs = Array.isArray(block.payload.errors) ? (block.payload.errors as unknown[]) : null
        if (errs) {
          for (const e of errs.slice(0, 3)) {
            if (typeof e === 'string' && e.trim()) lines.push(line(`  ${truncateLine(e.trim())}`, 'dim'))
          }
        }
        return lines
      }
      if (block.subtype === 'task_progress' || block.subtype === 'task_updated') {
        const p = block.payload
        const patch = typeof p.patch === 'object' && p.patch !== null ? (p.patch as Record<string, unknown>) : null
        const summary = typeof p.summary === 'string' ? p.summary : null
        const description = typeof p.description === 'string' ? p.description : typeof patch?.description === 'string' ? patch.description : null
        const status = typeof p.status === 'string' ? p.status : typeof patch?.status === 'string' ? patch.status : null
        const lastTool = typeof p.last_tool_name === 'string' ? p.last_tool_name : null
        const lines: TuiTranscriptCardLine[] = [line(`● ${summary ?? description ?? status ?? 'task running'}`, 'thinking')]
        if (status && status !== summary && status !== description) {
          lines.push(line(`  status: ${status}`, 'dim'))
        }
        if (lastTool) lines.push(line(`  last: ${lastTool}`, 'dim'))
        if (typeof p.usage === 'object' && p.usage !== null) {
          const u = p.usage as { tool_uses?: number; duration_ms?: number }
          const parts: string[] = []
          if (u.tool_uses != null) parts.push(`${u.tool_uses} tool calls`)
          if (u.duration_ms != null) parts.push(`${(u.duration_ms / 1000).toFixed(1)}s`)
          if (parts.length) lines.push(line(`  ${parts.join(' · ')}`, 'dim'))
        }
        if (typeof patch?.total_paused_ms === 'number') {
          lines.push(line(`  paused: ${(patch.total_paused_ms / 1000).toFixed(1)}s`, 'dim'))
        }
        if (typeof patch?.error === 'string' && patch.error.trim()) {
          lines.push(line(`  error: ${truncateLine(patch.error.trim())}`, 'result_error'))
        }
        return [...lines, ...claudeRuntimeDetailCardLines(block.payload)]
      }
      if (block.subtype === 'task_started' || block.subtype === 'task_notification') {
        const text =
          typeof block.payload.summary === 'string'
            ? block.payload.summary
            : typeof block.payload.description === 'string'
              ? block.payload.description
              : typeof block.payload.content === 'string'
                ? block.payload.content
                : 'task'
        const taskEndCause = claudeTaskEndCause(block.payload)
        const status = typeof block.payload.status === 'string' ? ` · ${block.payload.status}${taskEndCause ? ` (${taskEndCause})` : ''}` : ''
        return [line(`● ${text}${status}`, 'thinking'), ...claudeRuntimeDetailCardLines(block.payload)]
      }
      if (block.subtype === 'model_refusal_no_fallback') {
        const model = typeof block.payload.original_model === 'string' ? block.payload.original_model : 'model'
        const category = typeof block.payload.api_refusal_category === 'string' ? block.payload.api_refusal_category : ''
        const explanation = typeof block.payload.api_refusal_explanation === 'string' ? block.payload.api_refusal_explanation.trim() : ''
        return [
          line(`refusal: ${model} refused, no fallback configured`, 'result_error'),
          ...(category ? [line(`  category: ${category}`, 'dim')] : []),
          ...(explanation ? [line(`  ${truncateLine(explanation)}`, 'dim')] : []),
        ]
      }
      if (block.subtype === 'informational' || block.subtype === 'history_gap') return informationalLines(block.payload, false)
      if (block.subtype === 'session_writes_lost') return [line(lostWritesText(block.payload), 'result_error')]
      if (block.subtype === 'compact_boundary') {
        return [line(compactionText(block.payload), 'system'), ...claudeRuntimeDetailCardLines(block.payload)]
      }
      if (block.subtype === 'worker_shutting_down') {
        const reason = typeof block.payload.reason === 'string' && block.payload.reason ? block.payload.reason : 'unknown'
        return [line(`worker shutting down`, 'result_error'), line(`  reason: ${reason}`, 'dim')]
      }
      if (block.subtype === 'conversation_reset') {
        const next = typeof block.payload.new_conversation_id === 'string' ? block.payload.new_conversation_id : ''
        const trigger = typeof block.payload.trigger === 'string' ? block.payload.trigger.replace(/_/g, ' ') : ''
        return [line(`conversation reset${trigger ? ` (${trigger})` : ''}`, 'system'), ...(next ? [line(`  continuing as ${next}`, 'dim')] : [])]
      }
      if (block.subtype === 'rate_limit_event') {
        const info =
          typeof block.payload.rate_limit_info === 'object' && block.payload.rate_limit_info !== null
            ? (block.payload.rate_limit_info as Record<string, unknown>)
            : null
        const lines: TuiTranscriptCardLine[] = [
          line(`rate limit ${typeof info?.status === 'string' ? info.status : 'updated'}`, info?.status === 'rejected' ? 'result_error' : 'system'),
        ]
        if (typeof info?.rateLimitType === 'string') lines.push(line(`  limit: ${info.rateLimitType}`, 'dim'))
        if (typeof info?.utilization === 'number') lines.push(line(`  utilization: ${Math.round(info.utilization * 100)}%`, 'dim'))
        if (typeof info?.overageEnabled === 'boolean') lines.push(line(`  extra usage: ${info.overageEnabled ? 'enabled' : 'disabled'}`, 'dim'))
        if (typeof info?.overageStatus === 'string') lines.push(line(`  overage: ${info.overageStatus}`, 'dim'))
        if (typeof info?.overageDisabledReason === 'string') lines.push(line(`  overage disabled: ${info.overageDisabledReason}`, 'dim'))
        return lines
      }
      if (block.subtype === 'prompt_suggestion' && typeof block.payload.suggestion === 'string') {
        return [line('prompt suggestion', 'result_ok'), line(`  ${truncateLine(block.payload.suggestion)}`, 'dim')]
      }
      if (block.subtype === 'auth_status') {
        const output = Array.isArray(block.payload.output) ? block.payload.output.filter((entry): entry is string => typeof entry === 'string') : []
        const content = typeof block.payload.content === 'string' ? block.payload.content : ''
        const error = typeof block.payload.error === 'string' ? block.payload.error : ''
        return [
          line(`auth ${block.payload.isAuthenticating === true ? 'authenticating' : 'status'}`, error ? 'result_error' : 'system'),
          ...[content, ...output, error].filter(Boolean).map((entry) => line(`  ${truncateLine(entry)}`, error ? 'result_error' : 'dim')),
        ]
      }
      if (block.subtype === 'permission_denied') {
        const tool = typeof block.payload.tool_name === 'string' ? block.payload.tool_name : 'tool'
        const reason = typeof block.payload.decision_reason === 'string' ? block.payload.decision_reason : ''
        const message = typeof block.payload.message === 'string' ? block.payload.message : ''
        return [
          line(`permission denied: ${tool}`, 'result_error'),
          ...[reason, message].filter(Boolean).map((entry) => line(`  ${truncateLine(entry)}`, 'dim')),
        ]
      }
      if (block.subtype === 'notification' && typeof block.payload.text === 'string') {
        return [line(`notice: ${block.payload.text}`, 'system')]
      }
      if (block.subtype === 'memory_recall') {
        const memories = Array.isArray(block.payload.memories) ? (block.payload.memories as Array<Record<string, unknown>>) : []
        const mode = typeof block.payload.mode === 'string' ? block.payload.mode : 'recall'
        return [
          line(`memory ${mode}: ${memories.length} file${memories.length === 1 ? '' : 's'}`, 'system'),
          ...memories.map((m) => {
            const path = typeof m.path === 'string' ? m.path : ''
            const scope = typeof m.scope === 'string' ? m.scope : ''
            return line(`  ${scope ? `[${scope}] ` : ''}${truncateLine(path)}`, 'muted')
          }),
        ]
      }
      if (block.subtype === 'api_retry') {
        const attempt = typeof block.payload.attempt === 'number' ? block.payload.attempt : undefined
        const max = typeof block.payload.max_retries === 'number' ? block.payload.max_retries : undefined
        const delayMs = typeof block.payload.retry_delay_ms === 'number' ? block.payload.retry_delay_ms : undefined
        const status = typeof block.payload.error_status === 'number' ? block.payload.error_status : null
        const head = attempt != null && max != null ? `api retry ${attempt}/${max}` : 'api retry'
        const lines: TuiTranscriptCardLine[] = [line(head, 'result_error')]
        const resetsAt = usageLimitResetsAt(block.payload)
        if (resetsAt !== null) lines.push(line(`  ${usageLimitWaitText(resetsAt)}`, 'dim'))
        if (delayMs != null) lines.push(line(`  delay: ${(delayMs / 1000).toFixed(1)}s`, 'dim'))
        if (status != null) lines.push(line(`  HTTP ${status}`, 'dim'))
        // A first-byte timeout retries with error_status null (SDK 0.3.261);
        // name the cause rather than showing a retry with no reason.
        const noResponse =
          block.payload.no_response && typeof block.payload.no_response === 'object' ? (block.payload.no_response as { waited_ms?: unknown }) : null
        if (noResponse) {
          lines.push(line(typeof noResponse.waited_ms === 'number' ? `  no response in ${(noResponse.waited_ms / 1000).toFixed(1)}s` : '  no response', 'dim'))
        }
        const err = block.payload.error && typeof block.payload.error === 'object' ? (block.payload.error as Record<string, unknown>) : null
        if (typeof err?.message === 'string') lines.push(line(`  ${truncateLine(err.message)}`, 'dim'))
        return lines
      }
      if (block.subtype === 'session_state_changed') {
        const state = typeof block.payload.state === 'string' ? block.payload.state : 'changed'
        return [line(`session state: ${state}`, 'system')]
      }
      if (block.subtype === 'local_command_output') {
        const text = typeof block.payload.content === 'string' ? block.payload.content : ''
        if (!text.trim()) return [line('local command output', 'system')]
        const lines: TuiTranscriptCardLine[] = [line('local command output', 'system')]
        for (const l of sanitizeLine(text)
          .split('\n')
          .map((s) => s.trimEnd())
          .filter((s) => s.length > 0)
          .slice(0, MAX_BLOCK_LINES)) {
          lines.push(line(`  ${truncateLine(l)}`, 'dim'))
        }
        return lines
      }
      if (block.subtype === 'result') {
        const resultSubtype = typeof block.payload.result_subtype === 'string' ? block.payload.result_subtype : ''
        const stopReason = typeof block.payload.stop_reason === 'string' ? block.payload.stop_reason : ''
        const isRefusal = stopReason === 'refusal'
        const isError = isRefusal || (resultSubtype && resultSubtype !== 'success')
        const head = isRefusal ? 'run refused' : isError ? `run ended: ${resultSubtype.replace(/_/g, ' ')}` : 'run completed'
        const lines: TuiTranscriptCardLine[] = [line(head, isError ? 'result_error' : 'result_ok')]
        if (typeof block.payload.num_turns === 'number') lines.push(line(`  ${block.payload.num_turns} turn${block.payload.num_turns === 1 ? '' : 's'}`, 'dim'))
        if (typeof block.payload.duration_ms === 'number') lines.push(line(`  ${(block.payload.duration_ms / 1000).toFixed(1)}s`, 'dim'))
        if (typeof block.payload.total_cost_usd === 'number') lines.push(line(`  $${block.payload.total_cost_usd.toFixed(4)}`, 'dim'))
        if (stopReason) lines.push(line(`  stop: ${stopReason}`, isRefusal ? 'result_error' : 'dim'))
        const errors = Array.isArray(block.payload.errors) ? (block.payload.errors as unknown[]) : []
        for (const e of errors.slice(0, 3)) {
          if (typeof e === 'string' && e.trim()) lines.push(line(`  ${truncateLine(e.trim())}`, 'result_error'))
        }
        const startupFailureHint = claudeStartupFailureHint(block.payload.startup_failure_reason)
        if (startupFailureHint) lines.push(line(`  fix: ${truncateLine(startupFailureHint)}`, 'system'))
        return lines
      }
      return [line(withClaudeRuntimeSuffix(`system ${block.subtype}`, block.payload), 'system'), ...claudeRuntimeDetailCardLines(block.payload)]
    }
    case 'image':
      return [line('image attachment', 'muted')]
    default:
      return []
  }
}

export function formatMessageExpanded(messages: ThreadedMessage[], messageUuid: string): TuiTranscriptCardLine[] {
  const message = messages.find((m) => m.uuid === messageUuid)
  if (!message) return []
  const activeForms = buildTaskActiveForms(messages)
  const taskRegistry = buildTaskRegistry(messages)
  return message.blocks.flatMap((b) => formatBlockExpanded(b, activeForms, taskRegistry)).filter((ln) => ln.text.trim().length > 0)
}

/**
 * The whole transcript as plain text with every block expanded — what the
 * reader would show if every card were opened. It exists to hand the
 * conversation back to the terminal's own tools (a pager's search, an editor),
 * which cannot see anything drawn on the alternate screen.
 */
export function formatTranscriptExpandedText(messages: ThreadedMessage[]): string {
  const activeForms = buildTaskActiveForms(messages)
  const taskRegistry = buildTaskRegistry(messages)
  return messages
    .map((message) => {
      const role = message.role === 'assistant' ? getAssistantLabel(message.provider) : message.role.toUpperCase()
      const header = `── ${role}${message.timestamp ? ` · ${message.timestamp}` : ''}`
      const body = message.blocks.flatMap((b) => formatBlockExpanded(b, activeForms, taskRegistry)).map((ln) => ln.text)
      return [header, ...body, ''].join('\n')
    })
    .join('\n')
}

export function formatSessionMeta(session: Session, info: SessionInfo | null): string[] {
  const title = info?.customTitle ?? info?.summary ?? session.customTitle ?? session.summary ?? '(untitled session)'
  const project = info?.cwd ?? session.cwd ?? 'unknown'
  const model = info?.currentModel ?? 'unknown'
  const tag = info?.tag ?? session.tag ?? 'none'

  return [truncateLine(title), truncateLine(`project: ${project}`), truncateLine(`model: ${model}`), truncateLine(`tag: ${tag}`)]
}

function codexCommandForCard(block: ToolThread): Pick<TuiTranscriptCard, 'commandText' | 'commandActions'> {
  if (canonicalToolName(block.toolUse.name) !== 'Bash') return {}
  const { command, commandActions } = toolInputRecord(block)
  return {
    commandText: typeof command === 'string' ? sanitizeLine(command).replace(/\n/g, ' ').trim() : undefined,
    commandActions:
      Array.isArray(commandActions) && commandActions.every((action) => action && typeof action === 'object' && typeof action.type === 'string')
        ? commandActions
        : undefined,
  }
}

/** The distinct tool names a message's blocks called, in order, bounded; undefined when it called none. */
function toolNamesOf(blocks: readonly ThreadedBlock[]): string[] | undefined {
  const names: string[] = []
  for (const block of blocks) if (block.type === 'tool_thread' && !names.includes(block.toolUse.name) && names.length < 12) names.push(block.toolUse.name)
  return names.length ? names : undefined
}

/**
 * A plugin's presentation of a tool call (lib/plugins/toolCards.ts): its title
 * as the tool row, its lines under it (all of them when expanded, the first
 * otherwise), and the call's error if it failed — a plugin cannot hide that.
 */
/** A draft card for a call is mentioned under the call's own lines, so it can be found and judged. */
function withDraftCardLine(lines: TuiTranscriptCardLine[], block: Extract<ThreadedBlock, { type: 'tool_thread' }>): TuiTranscriptCardLine[] {
  const draft = block.toolUse.pluginCardDraft
  return draft ? [...lines, line(`▸ draft card: ${truncateLine(sanitizeLine(draft.title))} · Adaptive UI keeps or discards it`, 'muted')] : lines
}

/** A plugin's presentation of a system message: its title, its lines (all when expanded, the first otherwise). */
function pluginSystemCardLines(card: PluginToolCard, expanded: boolean): TuiTranscriptCardLine[] {
  const bodyTone: TuiTranscriptLineTone = card.tone === 'error' ? 'result_error' : card.tone === 'success' ? 'result_ok' : 'dim'
  const source = expanded && card.blocks?.length ? cardBlockLines(card.blocks) : card.lines
  return [
    line(truncateLine(sanitizeLine(card.title)), 'system'),
    ...(expanded ? source : card.lines.slice(0, 1)).map((text) => line(truncateLine(sanitizeLine(text)), bodyTone)),
  ]
}

function pluginToolCardLines(block: Extract<ThreadedBlock, { type: 'tool_thread' }>, expanded: boolean): TuiTranscriptCardLine[] {
  const card = block.toolUse.pluginCard!
  const bodyTone: TuiTranscriptLineTone = card.tone === 'error' ? 'result_error' : card.tone === 'success' ? 'result_ok' : 'dim'
  const source = expanded && card.blocks?.length ? cardBlockLines(card.blocks) : card.lines
  const body = (expanded ? source : card.lines.slice(0, 1)).map((text) => line(truncateLine(sanitizeLine(text)), bodyTone))
  const failed = block.result?.is_error ? [line('tool call failed', 'result_error')] : []
  const raw =
    expanded && block.result
      ? (resultRawTextOf(block) ?? '')
          .split('\n')
          .slice(0, 100)
          .map((text) => line(truncateLine(sanitizeLine(text)), bodyTone))
      : []
  return [line(`tool ${truncateLine(card.title)}`, 'tool'), ...body, ...failed, ...raw]
}
