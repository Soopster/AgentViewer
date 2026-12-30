'use client'

import { shownImageUrl } from '@/lib/web/wireMessages'
import { hasReasoningContent } from '@/lib/reasoningDisplay'
import { labelPromptImages } from '@/lib/promptAttachments'
import { useCodeSeen } from '@/lib/comprehension/useCodeSeen'
import { useWebViewStyle } from './message-view/webViewStyle'
import { useLiveSubagentText } from './message-view/liveContent'
import { threadedMessageEqual } from './message-view/threadedCompare'
import { PluginCardBlocks } from './shell/PluginCardBlocks'
import type { PluginBlock } from '@/lib/blockRegistry'
import type { ShellFileChanges } from '@/lib/shellFileChanges'
import { registerToolCard, resolveToolCard } from './message-view/toolCardRegistry'
import { DesignCardButton, PluginDraftCard } from './shell/AdaptiveCardActions'
import { reportUiInteraction } from '@/lib/plugins/uiInteractions'
import '@/lib/plugins/uiInteractionsWeb'
import { TOOL_COLORS, toolColor, useColorTreatment, washBg } from './message-item/appearance'
import { formatStableMessageTime, formatLocalMessageTime, formatClockShort, formatDurationShort, fmtTokens, safeJson } from './message-item/format'
import {
  canonicalToolName,
  parseMcpToolName,
  isMcpToolName,
  resultToString,
  summarizeAgentsTool,
  streamToolOutputSummary,
  lineCount,
  agentsToolMetaBadges,
  normalizeToolThreadForNativeCard,
} from './message-item/toolModel'
import { backgroundNotice } from '@/lib/transcriptVisibility'
import { highlightCode, type CodeHighlight } from '@/lib/codeHighlight'
import { foldedCommandSummary } from '@/lib/compactActivity'
import { TranscriptTable } from './message-item/TranscriptTable'
import {
  activityLogBatches,
  isCountableActivity,
  isFoldableStep,
  isPlainStep,
  isSuccessfulActivity,
  streamToolStatus,
  isStreamActivityThread,
  compactStreamSummary,
  streamActivitySummary,
  isStreamFileUpdateThread,
  streamFileUpdateData,
  dedupeStreamToolThreads,
} from './message-item/streamModel'
import { ClaudeSystemCard } from './message-item/ClaudeSystemCard'

import { AsyncQuestionCard } from './AsyncQuestionCard'
import { ReasoningStatus, ThinkingSummary } from './message-view/ThinkingSummary'
import ContextMessage from './ContextMessage'
import { contextReferences, readComposerContext } from '@/lib/composerContext'

import { lazy, memo, Suspense, use, useEffect, useMemo, useState, createContext } from 'react'

import { McpArtifactLinks, McpToolArtifacts } from './McpArtifacts'
import { mcpResourceLinks } from '@/lib/mcpArtifacts'
import { pathBasename as basename } from '@/lib/projectPaths'
import { codeLanguageFromPath } from '@/lib/codeLanguages'
import { DEFAULT_DIFF_OPTIONS, DiffCommentComposerContext, TaskActiveFormsContext, type DiffOptions } from './messageItemShared'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import { codexThreadIdFromLink } from '@/lib/codexThreadLinks'
import { detectGithubActivities, describeGithubActivity } from '@/lib/github/activity'
import { GithubActivityCard } from './github/GithubActivityCard'
import { detectBeadActivities } from '@/lib/beads/activity'
import { BeadsActivityCard } from './beads/BeadsActivityCard'
import { githubAnchor } from './github/GithubLink'
import { useTranscriptRemarkPlugins } from './github/repoContext'
import remarkGfm from 'remark-gfm'
import { createMarkdownProjector } from '@/lib/markdownStream'
import type { Components } from 'react-markdown'
import { CircleHelp, PencilLine } from 'lucide-react'
import type {
  ThreadedMessage,
  ThreadedBlock,
  ToolThread,
  TaskNotificationBlock,
  SystemReminderBlock,
  SlashCommandBlock,
  LocalCommandStdoutBlock,
  BashInputBlock,
  BashOutputBlock,
  ClaudeSystemBlock,
  CoordinatorBriefBlock,
  CoordinatorMailBlock,
} from '@/lib/threading'
import { computeTurnDurationsMs } from '@/lib/threading'
import type { TextBlock, ThinkingBlock, ToolResultBlock, ImageBlock, Session } from '@/lib/types'
import {
  extractClaudeReadFileSummary,
  formatClaudeReadKind,
  formatClaudeReadMetadata,
  formatClaudeReadRange,
  type ClaudeReadFileSummary,
} from '@/lib/claudeSdkFeatures'
import type {
  TaskCreateInput,
  TaskCreateOutput,
  TaskGetInput,
  TaskGetOutput,
  TaskUpdateInput,
  TaskUpdateOutput,
  TaskListOutput,
} from '@anthropic-ai/claude-agent-sdk/sdk-tools'
import { getAssistantDisplayName } from '@/lib/provider'
import { buildDiffCommentComposerPrompt } from '@/lib/diffCommentComposer'
import {
  answerTextFor,
  parseAskUserAnswers,
  questionOutcomeLabel,
  questionOutcomeSummary,
  selectedOptionLabels,
  type AskUserAnswers,
  type AskUserOption,
  type AskUserQuestionSpec,
} from '@/lib/askUserAnswers'
import { Separator } from '@/components/ui/separator'
import { sanitizeProtocolEvent, type AgentProtocolEvent } from '@/lib/agentProtocol'
import { readJsonResponse } from '@/lib/httpResponse'
import type { SelectedLineRange } from '@pierre/diffs'
import { AnsiText } from './AnsiText'
import { OpenFileButton, useFileOpenAvailable } from './shell/OpenFileButton'
import { routeFileOpen } from '@/lib/plugins/openInIde'
import type { PierreAnnotationMetadata, PierreDiffAnnotation, PierreDiffPresentation, PierreDiffStyle } from './PierreDiffView'
import { useDiffComments, type DiffComment } from './diffComments'

// ── Markdown components ───────────────────────────────────────────────────────

type FencedCodeBlockProps = {
  language: string
  codeString: string
  margin?: string | number
}

type CodeViewerProps = {
  code: string
  filePath?: string
  language?: string
  maxHeight?: number
  showLineNumbers?: boolean
  startingLineNumber?: number
}

const LazyFencedCodeBlock = lazy(() => import('./CodeRenderers').then((mod) => ({ default: mod.FencedCodeBlock })))
const LazyMermaidDiagram = lazy(() => import('./MermaidDiagram').then((mod) => ({ default: mod.MermaidDiagram })))
const LazyCodeViewer = lazy(() => import('./CodeRenderers').then((mod) => ({ default: mod.CodeViewer })))
const LazyDiffView = lazy(() => import('./CodeRenderers').then((mod) => ({ default: mod.DiffView })))
const LazyPierrePatchDiffView = lazy(() => import('./PierreDiffView').then((mod) => ({ default: mod.PierrePatchDiffView })))

function normalizeCode(code: string): string {
  return code.endsWith('\n') ? code.slice(0, -1) : code
}

function PlainCodeBlock({ code, language, margin = 0, maxHeight }: { code: string; language?: string; margin?: string | number; maxHeight?: number }) {
  return (
    <div style={{ margin, borderRadius: 6, overflow: 'hidden', border: '1px solid var(--border)', background: 'var(--surface)' }}>
      {language && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            padding: '3px 12px',
            background: 'var(--surface-2)',
            borderBottom: '1px solid var(--border)',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 10,
            color: 'var(--text-3)',
            letterSpacing: '0.06em',
          }}
        >
          {language}
        </div>
      )}
      <pre
        style={{
          margin: 0,
          padding: '10px 14px',
          maxHeight,
          overflow: 'auto',
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 13,
          lineHeight: 1.6,
          color: 'var(--text-2)',
          whiteSpace: 'pre',
        }}
      >
        {normalizeCode(code)}
      </pre>
    </div>
  )
}

function FencedCodeBlock(props: FencedCodeBlockProps) {
  return (
    <Suspense fallback={<PlainCodeBlock code={props.codeString} language={props.language} margin={props.margin ?? '10px 0'} />}>
      <LazyFencedCodeBlock {...props} />
    </Suspense>
  )
}

function parseAgentProtocolCode(codeString: string): AgentProtocolEvent | null {
  try {
    return sanitizeProtocolEvent(JSON.parse(codeString))
  } catch {
    return null
  }
}

function agentProtocolTone(eventType: string): string {
  if (eventType === 'finding' || eventType === 'learning' || eventType === 'task.completed' || eventType === 'plan.approved') return 'var(--green)'
  if (eventType === 'message' || eventType === 'handoff' || eventType === 'review.requested') return 'var(--cyan)'
  if (eventType === 'agent.blocked' || eventType === 'task.failed' || eventType === 'lock.denied' || eventType === 'plan.rejected') return 'var(--red)'
  if (eventType.startsWith('lock.')) return 'var(--amber)'
  if (eventType.startsWith('task.') || eventType.startsWith('plan.')) return 'var(--violet)'
  return 'var(--text-3)'
}

function agentProtocolTitle(event: AgentProtocolEvent): string {
  const title = event.title ?? event.summary ?? event.detail ?? ''
  if (event.type === 'task.created' && title) return title
  if (event.type === 'message' && event.to) return `to ${event.to}`
  if (event.type.startsWith('lock.') && event.paths?.length) return event.paths.join(', ')
  return title
}

function AgentProtocolCard({ codeString }: { codeString: string }) {
  const [open, setOpen] = useState(false)
  const flat = useColorTreatment() === 'flat'
  const event = useMemo(() => parseAgentProtocolCode(codeString), [codeString])
  if (!event) return <FencedCodeBlock language="a2a" codeString={codeString} />

  const tone = agentProtocolTone(event.type)
  const title = agentProtocolTitle(event)
  const badges = [
    event.taskId,
    event.to ? `to:${event.to}` : null,
    event.lockId ? `lock:${event.lockId.slice(0, 8)}` : null,
    event.paths && event.paths.length > 0 ? `${event.paths.length} path${event.paths.length === 1 ? '' : 's'}` : null,
    event.timestamp ? formatLocalMessageTime(event.timestamp) : null,
  ].filter((badge): badge is string => Boolean(badge))

  return (
    <div
      style={{
        margin: '10px 0',
        border: '1px solid var(--border)',
        borderLeft: `3px solid ${tone}`,
        borderRadius: 7,
        overflow: 'hidden',
        background: 'var(--surface)',
      }}
    >
      <button
        type="button"
        className="brumby-hover-control"
        onClick={() => setOpen((value) => !value)}
        style={{
          display: 'flex',
          width: '100%',
          alignItems: 'center',
          gap: 9,
          border: 0,
          borderBottom: open ? '1px solid var(--border)' : 0,
          background: washBg(flat, `linear-gradient(to right, ${tone}18, var(--surface-2))`),
          color: 'var(--text)',
          cursor: 'pointer',
          padding: '8px 12px',
          textAlign: 'left',
        }}
        aria-expanded={open}
      >
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 10,
            color: tone,
            fontWeight: 700,
            letterSpacing: '0.02em',
            textTransform: 'capitalize',
            flexShrink: 0,
          }}
        >
          Agent protocol
        </span>
        <strong
          style={{
            minWidth: 0,
            color: 'var(--text)',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 12,
            fontWeight: 600,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {event.type}
        </strong>
        {title ? (
          <span
            style={{
              minWidth: 0,
              flex: 1,
              overflow: 'hidden',
              color: 'var(--text-2)',
              fontSize: 13,
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {title}
          </span>
        ) : (
          <span style={{ flex: 1 }} />
        )}
        <span
          style={{
            color: 'var(--text-3)',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 10,
            flexShrink: 0,
          }}
        >
          {open ? '▲' : '▼'}
        </span>
      </button>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 6,
          borderBottom: open ? '1px solid var(--border)' : 0,
          padding: '7px 12px',
          background: 'var(--surface)',
        }}
      >
        <span style={{ ...AGENT_PROTOCOL_BADGE_STYLE, color: tone, borderColor: `color-mix(in srgb, ${tone} 45%, var(--border))` }}>{event.agentId}</span>
        <span style={AGENT_PROTOCOL_BADGE_STYLE}>{event.runId.slice(0, 8)}</span>
        {badges.map((badge) => (
          <span key={badge} style={AGENT_PROTOCOL_BADGE_STYLE}>
            {badge}
          </span>
        ))}
      </div>
      {(event.summary || event.detail || event.paths?.length || event.dependsOn?.length) && (
        <div
          style={{
            display: 'grid',
            gap: 8,
            padding: '9px 12px 11px',
            color: 'var(--text-2)',
            fontSize: 13,
            lineHeight: 1.55,
          }}
        >
          {event.summary && <div>{event.summary}</div>}
          {event.detail && <div style={{ color: 'var(--text-3)', whiteSpace: 'pre-wrap' }}>{event.detail}</div>}
          {event.paths && event.paths.length > 0 && (
            <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)' }}>paths: {event.paths.join(', ')}</div>
          )}
          {event.dependsOn && event.dependsOn.length > 0 && (
            <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)' }}>depends on: {event.dependsOn.join(', ')}</div>
          )}
        </div>
      )}
      {open && (
        <pre
          style={{
            margin: 0,
            borderTop: '1px solid var(--border)',
            background: 'var(--surface-2)',
            color: 'var(--text-3)',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            lineHeight: 1.55,
            maxHeight: 260,
            overflow: 'auto',
            padding: '10px 12px',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {normalizeCode(codeString)}
        </pre>
      )}
    </div>
  )
}

const AGENT_PROTOCOL_BADGE_STYLE: React.CSSProperties = {
  border: '1px solid var(--border)',
  borderRadius: 999,
  color: 'var(--text-3)',
  fontFamily: "'IBM Plex Mono', monospace",
  fontSize: 10,
  lineHeight: 1.4,
  padding: '1px 7px',
}

const NOTEBOOK_EDIT_MODE_COLOR: Record<string, string> = {
  replace: 'var(--t-edit)',
  insert: 'var(--green)',
  delete: 'var(--red)',
}

const GENERIC_RESULT_PRE_STYLE: React.CSSProperties = {
  padding: '8px 14px',
  margin: 0,
  fontFamily: "'IBM Plex Mono', monospace",
  fontSize: 13,
  color: 'var(--text-2)',
  background: 'var(--surface)',
  overflowX: 'auto',
  whiteSpace: 'pre',
  lineHeight: 1.6,
}

function MermaidDiagram({ codeString }: { codeString: string }) {
  return (
    <Suspense fallback={<PlainCodeBlock code={codeString} language="mermaid" margin="10px 0" />}>
      <LazyMermaidDiagram codeString={codeString} />
    </Suspense>
  )
}

function MarkdownCodeBlock({ className, children, ...rest }: React.ComponentPropsWithoutRef<'code'>) {
  const language = className?.replace('language-', '').toLowerCase() ?? ''
  const isFenced = !!className
  if (isFenced) {
    const codeString = String(children).replace(/\n$/, '')
    if (language === 'a2a' || language === 'agent-protocol') return <AgentProtocolCard codeString={codeString} />
    if (language === 'mermaid' || language === 'mmd') return <MermaidDiagram codeString={codeString} />
    return <FencedCodeBlock language={language} codeString={codeString} />
  }
  return (
    <code
      style={{
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 13,
        background: 'var(--surface-3)',
        color: 'var(--text)',
        padding: '2px 6px',
        borderRadius: 3,
      }}
      {...rest}
    >
      {children}
    </code>
  )
}

function transcriptUrlTransform(url: string, key: string): string {
  // `file://` links are kept so a path an agent cited can open in the person's editor.
  return key === 'href' && (codexThreadIdFromLink(url) || /^file:\/\//i.test(url)) ? url : defaultUrlTransform(url)
}

/** A link to a file in the project: `file:///abs#L12`, or a scheme-less path with an extension (`src/a.ts#L12`, `src/a.ts:12`). */
function transcriptFileLink(href: string | undefined): { path: string; line: number | null } | null {
  if (!href || href.startsWith('#')) return null
  let rest: string
  if (/^file:\/\//i.test(href)) {
    try {
      rest = decodeURI(href.replace(/^file:\/\/(localhost)?/i, ''))
    } catch {
      return null
    }
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null
  else rest = href
  const match = /^(.*?)(?:#L(\d+)(?:-L?\d+)?|:(\d+)(?::\d+)?)?$/.exec(rest)
  const path = match?.[1] ?? ''
  if (!/\.[A-Za-z0-9]{1,8}$/.test(path.split('/').pop() ?? '') && !/^file:/i.test(href)) return null
  const line = Number(match?.[2] ?? match?.[3] ?? 0)
  return path ? { path, line: line > 0 ? line : null } : null
}

function TranscriptAnchor({ href, children }: React.ComponentPropsWithoutRef<'a'>) {
  const session = use(ArtifactSessionContext)
  const navigate = use(NavigateSessionContext)
  const threadId = codexThreadIdFromLink(href)
  if (threadId) {
    if (!navigate || session?.provider !== 'codex') return <span>{children}</span>
    return (
      <button
        type="button"
        onClick={() => {
          navigate({ provider: 'codex', sessionId: threadId, providerInstanceId: session.providerInstanceId ?? 'codex' })
        }}
        style={{ color: 'var(--violet)', textDecoration: 'underline', cursor: 'pointer' }}
      >
        {children}
      </button>
    )
  }
  const fileLink = transcriptFileLink(href)
  if (fileLink)
    return (
      <TranscriptFileAnchor path={fileLink.path} line={fileLink.line} cwd={session?.cwd ?? null}>
        {children}
      </TranscriptFileAnchor>
    )
  return (
    githubAnchor(href, children) ?? (
      <a href={href} target="_blank" rel="noreferrer" style={{ color: 'var(--violet)', textDecoration: 'underline' }}>
        {children}
      </a>
    )
  )
}

/** A cited file. Opens in the person's editor while Open in IDE is on; otherwise it is text, never a dead link. */
function TranscriptFileAnchor({ path, line, cwd, children }: { path: string; line: number | null; cwd: string | null; children: React.ReactNode }) {
  const available = useFileOpenAvailable()
  if (!available || (!path.startsWith('/') && !cwd)) return <span style={{ color: 'var(--violet)' }}>{children}</span>
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation()
        routeFileOpen({ path, line, cwd })
      }}
      title={`Open ${path}${line ? `:${line}` : ''} in your editor`}
      style={{ color: 'var(--violet)', textDecoration: 'underline', cursor: 'pointer', background: 'none', border: 0, padding: 0, font: 'inherit' }}
    >
      {children}
    </button>
  )
}

const mdComponents: Components = {
  p: ({ children }) => <p style={{ margin: '0 0 12px', lineHeight: 1.75, color: 'var(--text)' }}>{children}</p>,
  h1: ({ children }) => (
    <h1
      style={{
        margin: '20px 0 10px',
        fontSize: 19,
        fontWeight: 700,
        fontFamily: "'Oxanium', monospace",
        letterSpacing: '0.04em',
        color: 'var(--text)',
        borderBottom: '1px solid var(--border)',
        paddingBottom: 6,
      }}
    >
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2
      style={{
        margin: '16px 0 8px',
        fontSize: 17,
        fontWeight: 600,
        fontFamily: "'Oxanium', monospace",
        letterSpacing: '0.03em',
        color: 'var(--text)',
      }}
    >
      {children}
    </h2>
  ),
  h3: ({ children }) => <h3 style={{ margin: '12px 0 6px', fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>{children}</h3>,
  strong: ({ children }) => <strong style={{ fontWeight: 600, color: 'var(--text)' }}>{children}</strong>,
  em: ({ children }) => <em style={{ fontStyle: 'italic', color: 'var(--text-2)' }}>{children}</em>,
  a: TranscriptAnchor,
  img: ({ src, alt }) => (
    <span style={{ display: 'block', margin: '8px 0 12px' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={typeof src === 'string' ? src : ''}
        alt={alt ?? ''}
        loading="lazy"
        decoding="async"
        style={{ maxWidth: '100%', maxHeight: 480, display: 'block', borderRadius: 6, border: '1px solid var(--border)' }}
      />
    </span>
  ),
  blockquote: ({ children }) => (
    <blockquote style={{ margin: '10px 0', paddingLeft: 14, borderLeft: '2px solid var(--border-2)', color: 'var(--text-2)' }}>{children}</blockquote>
  ),
  ul: ({ children }) => <ul style={{ margin: '6px 0 12px', paddingLeft: 22, color: 'var(--text)' }}>{children}</ul>,
  ol: ({ children }) => <ol style={{ margin: '6px 0 12px', paddingLeft: 22, color: 'var(--text)' }}>{children}</ol>,
  li: ({ children }) => <li style={{ marginBottom: 4, lineHeight: 1.7 }}>{children}</li>,
  hr: () => <Separator className="my-4 bg-[var(--border)]" />,
  table: ({ children }) => <TranscriptTable>{children}</TranscriptTable>,
  th: ({ children }) => (
    <th
      style={{
        padding: '6px 14px',
        borderBottom: '1px solid var(--border-2)',
        textAlign: 'left',
        fontWeight: 600,
        color: 'var(--text-2)',
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 13,
      }}
    >
      {children}
    </th>
  ),
  td: ({ children }) => <td style={{ padding: '6px 14px', borderBottom: '1px solid var(--border)' }}>{children}</td>,
  code: MarkdownCodeBlock,
  pre: ({ children }) => <>{children}</>,
}

// ── Shared helpers ────────────────────────────────────────────────────────────

function inferStartingLineNumber(lines: Array<{ num: string }>): number | undefined {
  const first = lines.find((line) => /^\d+$/.test(line.num))
  return first ? Number(first.num) : undefined
}

function shouldShowLineNumbers(lines: Array<{ num: string }>): boolean {
  const numbered = lines.filter((line) => line.num !== '')
  return numbered.length > 0 && numbered.every((line) => /^\d+$/.test(line.num))
}

const LARGE_DIFF_LINE_THRESHOLD = 200
const LARGE_DIFF_CHAR_THRESHOLD = 8_000

function countLines(value: string): number {
  if (!value) return 0
  let lines = 1
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) === 10) lines += 1
  }
  return lines
}

function isLargeTextList(values: Iterable<string>): boolean {
  let chars = 0
  let lines = 0
  for (const value of values) {
    chars += value.length
    lines += countLines(value)
    if (chars > LARGE_DIFF_CHAR_THRESHOLD || lines > LARGE_DIFF_LINE_THRESHOLD) return true
  }
  return false
}

function isLargeTextPayload(...values: string[]): boolean {
  return isLargeTextList(values)
}

function CodeViewer(props: CodeViewerProps) {
  const fallbackLanguage = props.language ?? codeLanguageFromPath(props.filePath)
  return (
    <Suspense fallback={<PlainCodeBlock code={props.code} language={fallbackLanguage} maxHeight={props.maxHeight} />}>
      <LazyCodeViewer {...props} />
    </Suspense>
  )
}

function CardShell({
  color = 'var(--t-other)',
  header,
  body,
  result,
  toolName = '',
  resultFilePath,
}: {
  color?: string
  header: React.ReactNode
  body?: React.ReactNode
  result: ToolResultBlock | null
  toolName?: string
  resultFilePath?: string
}) {
  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: `2px solid ${color}`,
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
        marginTop: 4,
      }}
    >
      {header}
      {body}
      {result && <ToolResultSection result={result} toolName={toolName} filePath={resultFilePath} />}
      {result && <McpArtifactLinks links={mcpResourceLinks(result.resourceLinks, Array.isArray(result.content) ? result.content : [])} />}
    </div>
  )
}

// ── Diff view ─────────────────────────────────────────────────────────────────

type DiffAnnotationProps = {
  selectedLines?: SelectedLineRange | null
  onSelectedLinesChange?: (selection: SelectedLineRange | null) => void
  lineAnnotations?: PierreDiffAnnotation<PierreAnnotationMetadata>[]
  renderAnnotation?: (annotation: PierreDiffAnnotation<PierreAnnotationMetadata>) => React.ReactNode
  onGutterUtilityClick?: (range: SelectedLineRange) => void
}

function DiffView(props: { oldStr: string; newStr: string; filePath?: string; presentation?: PierreDiffPresentation } & DiffAnnotationProps) {
  return (
    <Suspense fallback={<PlainCodeBlock code={props.newStr || props.oldStr} language={codeLanguageFromPath(props.filePath)} maxHeight={500} />}>
      <LazyDiffView {...props} />
    </Suspense>
  )
}

function DiffStyleToggle({ diffStyle, onToggle }: { diffStyle: PierreDiffStyle; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="brumby-hover-control"
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      aria-label={`Switch diff view to ${diffStyle === 'stacked' ? 'split' : 'stacked'}`}
      title={`Diff view: ${diffStyle}`}
      style={{
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 10,
        color: 'var(--text-3)',
        border: '1px solid var(--border)',
        borderRadius: 3,
        padding: '1px 5px',
        background: 'var(--surface-2)',
        cursor: 'pointer',
        flexShrink: 0,
      }}
    >
      {diffStyle === 'stacked' ? 'STACKED' : 'SPLIT'}
    </button>
  )
}

function DiffCommentButton({
  selectedLines,
  currentSelectionNote,
  onOpenComment,
}: {
  selectedLines: SelectedLineRange | null
  currentSelectionNote: DiffComment | null
  onOpenComment: () => void
}) {
  if (!selectedLines) return null
  const active = Boolean(currentSelectionNote)
  return (
    <button
      type="button"
      className="brumby-hover-control"
      onClick={(event) => {
        event.stopPropagation()
        onOpenComment()
      }}
      title={active ? 'Edit comment for selected lines' : 'Add comment for selected lines'}
      style={{
        height: 30,
        padding: '0 10px',
        borderRadius: 999,
        border: `1px solid ${active ? 'color-mix(in srgb, var(--violet) 36%, var(--border))' : 'var(--border)'}`,
        background: active ? 'color-mix(in srgb, var(--violet) 10%, var(--surface-3))' : 'var(--surface-3)',
        color: active ? 'var(--violet)' : 'var(--text-2)',
        cursor: 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        fontFamily: 'var(--render-font)',
        fontSize: 11,
        fontWeight: 600,
        flexShrink: 0,
      }}
    >
      <PencilLine size={12} />
      {active ? 'Edit comment' : 'Add comment'}
    </button>
  )
}

function DiffThreadSummary({ count }: { count: number }) {
  if (count <= 0) return null
  return (
    <div
      style={{
        padding: '2px 12px 0',
        color: 'var(--text-3)',
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 10,
        whiteSpace: 'nowrap',
      }}
    >
      {count} annotation thread{count === 1 ? '' : 's'}
    </div>
  )
}

function formatLinePrefixedBlock(prefix: string, text: string): string {
  if (!text) return `${prefix} `
  return text
    .split('\n')
    .map((line) => `${prefix} ${line}`)
    .join('\n')
}

function buildEditDiffContext(oldStr: string, newStr: string): string {
  return ['--- original', formatLinePrefixedBlock('-', oldStr), '+++ updated', formatLinePrefixedBlock('+', newStr)].join('\n')
}

function useSendDiffCommentToComposer(filePath: string, context: string, source: string) {
  const sendToComposer = use(DiffCommentComposerContext)
  return useMemo(() => {
    if (!sendToComposer) return undefined
    return (comment: DiffComment) => {
      sendToComposer(
        buildDiffCommentComposerPrompt({
          filePath,
          range: comment.range,
          comment: comment.text,
          context,
          source,
        }),
      )
    }
  }, [context, filePath, sendToComposer, source])
}

function toggleDiffStyle(current: PierreDiffStyle): PierreDiffStyle {
  return current === 'stacked' ? 'split' : 'stacked'
}

function PatchDiffView({
  patch,
  maxHeight = 420,
  presentation,
  selectedLines,
  onSelectedLinesChange,
  lineAnnotations,
  renderAnnotation,
  onGutterUtilityClick,
}: {
  patch: string
  maxHeight?: number
  presentation?: PierreDiffPresentation
} & DiffAnnotationProps) {
  return (
    <Suspense fallback={<PlainCodeBlock code={patch} language="diff" maxHeight={maxHeight} />}>
      <LazyPierrePatchDiffView
        patch={patch}
        maxHeight={maxHeight}
        presentation={presentation}
        selectedLines={selectedLines}
        onSelectedLinesChange={onSelectedLinesChange}
        lineAnnotations={lineAnnotations}
        renderAnnotation={renderAnnotation}
        onGutterUtilityClick={onGutterUtilityClick}
      />
    </Suspense>
  )
}

// ── Edit tool card ────────────────────────────────────────────────────────────

function EditToolCard({ thread }: { thread: ToolThread }) {
  const { toolUse, result } = thread
  const input = toolUse.input as { file_path?: string; old_string?: string; new_string?: string }
  const filePath = input.file_path ?? ''
  const oldStr = input.old_string ?? ''
  const newStr = input.new_string ?? ''
  const largeDiff = isLargeTextPayload(oldStr, newStr)
  const [open, setOpen] = useViewFold(true, !largeDiff)
  const [presentation, diffStyle, toggleDiffStyleOverride] = useDiffPresentation()
  const diffContext = useMemo(() => buildEditDiffContext(oldStr, newStr), [oldStr, newStr])
  const sendDiffCommentToComposer = useSendDiffCommentToComposer(filePath, diffContext, 'Edit tool diff')
  const comments = useDiffComments(filePath, { onSendToComposer: sendDiffCommentToComposer })
  const [hovered, setHovered] = useState(false)
  const delta = countLines(newStr) - countLines(oldStr)
  // Comprehension: an open edit card kept on screen (the timeline mounts only visible rows) counts as reading what it added.
  const seenLines = useMemo(() => (newStr ? newStr.split('\n') : null), [newStr])
  useCodeSeen(filePath, seenLines, open)
  const sign = delta > 0 ? `+${delta}` : String(delta)
  const c = toolColor(toolUse.name)
  const flat = useColorTreatment() === 'flat'

  return (
    <CardShell
      color={c}
      result={result}
      toolName={toolUse.name}
      header={
        <div
          onClick={() => setOpen((v) => !v)}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          className="brumby-tool-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            userSelect: 'none',
          }}
        >
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
            Edit
          </span>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text)',
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontSize: 13,
            }}
          >
            {basename(filePath)}
          </span>
          <OpenFileButton path={filePath} />
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 13,
              color: delta > 0 ? 'var(--green)' : delta < 0 ? 'var(--red)' : 'var(--text-3)',
              flexShrink: 0,
            }}
          >
            {sign}
          </span>
          {largeDiff && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 10,
                color: 'var(--amber)',
                border: '1px solid var(--border)',
                borderRadius: 3,
                padding: '1px 5px',
                flexShrink: 0,
              }}
            >
              LARGE
            </span>
          )}
          <DiffCommentButton
            selectedLines={comments.selectedLines}
            currentSelectionNote={comments.currentSelectionNote}
            onOpenComment={() => {
              if (!comments.selectedLines) return
              comments.onGutterUtilityClick(comments.selectedLines)
            }}
          />
          <DiffStyleToggle diffStyle={diffStyle} onToggle={toggleDiffStyleOverride} />
          <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>
        </div>
      }
      body={
        open ? (
          <>
            <div
              style={{
                padding: '2px 12px',
                background: 'var(--surface)',
                borderTop: '1px solid var(--border)',
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 11,
                color: 'var(--text-3)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {filePath}
            </div>
            <DiffThreadSummary count={comments.commentCount} />
            <DiffView
              oldStr={oldStr}
              newStr={newStr}
              filePath={filePath}
              presentation={presentation}
              selectedLines={comments.selectedLines}
              onSelectedLinesChange={comments.onSelectedLinesChange}
              lineAnnotations={comments.lineAnnotations}
              renderAnnotation={comments.renderAnnotation}
              onGutterUtilityClick={comments.onGutterUtilityClick}
            />
          </>
        ) : undefined
      }
    />
  )
}

// ── Write tool card ───────────────────────────────────────────────────────────

function WriteToolCard({ thread }: { thread: ToolThread }) {
  const [open, setOpen] = useViewFold(true)
  const [hovered, setHovered] = useState(false)
  const { toolUse, result } = thread
  const input = toolUse.input as { file_path?: string; content?: string }
  const filePath = input.file_path ?? ''
  const content = input.content ?? ''
  const lines = content.split('\n').length
  const seenLines = useMemo(() => (content ? content.split('\n') : null), [content])
  useCodeSeen(filePath, seenLines, open)
  const c = toolColor(toolUse.name)
  const flat = useColorTreatment() === 'flat'

  return (
    <CardShell
      color={c}
      result={result}
      toolName={toolUse.name}
      header={
        <div
          onClick={() => setOpen((v) => !v)}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          className="brumby-tool-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            userSelect: 'none',
          }}
        >
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
            Write
          </span>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text)',
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontSize: 13,
            }}
          >
            {basename(filePath)}
          </span>
          <OpenFileButton path={filePath} />
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)', flexShrink: 0 }}>{lines} lines</span>
          <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>
        </div>
      }
      body={
        open ? (
          <>
            <div
              style={{
                padding: '2px 12px',
                background: 'var(--surface)',
                borderTop: '1px solid var(--border)',
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 11,
                color: 'var(--text-3)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {filePath}
            </div>
            <div style={{ borderTop: '1px solid var(--border)' }}>
              <CodeViewer code={content} filePath={filePath} maxHeight={500} />
            </div>
          </>
        ) : undefined
      }
    />
  )
}

function FileChangeCard({ thread }: { thread: ToolThread }) {
  const { toolUse, result } = thread
  const input = toolUse.input as {
    status?: string
    changes?: Array<{ path?: string; kind?: unknown; diff?: string }>
  }
  const changes = input.changes ?? []
  const largeDiff = isLargeTextList(changes.map((change) => change.diff ?? ''))
  const [open, setOpen] = useViewFold(true, !largeDiff)
  const [presentation, diffStyle, toggleDiffStyleOverride] = useDiffPresentation()
  const [hovered, setHovered] = useState(false)
  const c = toolColor('FileChange')
  const flat = useColorTreatment() === 'flat'
  const preview = changes.length === 1 ? basename(changes[0]?.path ?? '') : `${changes.length} files`

  return (
    <CardShell
      color={c}
      result={result}
      toolName={toolUse.name}
      header={
        <div
          onClick={() => setOpen((v) => !v)}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          className="brumby-tool-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            userSelect: 'none',
          }}
        >
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
            FILE CHANGE
          </span>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text)',
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontSize: 13,
            }}
          >
            {preview}
          </span>
          {typeof input.status === 'string' && (
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)', flexShrink: 0 }}>{input.status}</span>
          )}
          {largeDiff && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 10,
                color: 'var(--amber)',
                border: '1px solid var(--border)',
                borderRadius: 3,
                padding: '1px 5px',
                flexShrink: 0,
              }}
            >
              LARGE
            </span>
          )}
          <DiffStyleToggle diffStyle={diffStyle} onToggle={toggleDiffStyleOverride} />
          <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>
        </div>
      }
      body={
        open ? (
          <div style={{ borderTop: '1px solid var(--border)', background: 'var(--surface)' }}>
            {changes.length === 0 ? (
              <div
                style={{
                  padding: '10px 14px',
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 13,
                  color: 'var(--text-3)',
                }}
              >
                No file changes recorded.
              </div>
            ) : (
              changes.map((change, index) => {
                const filePath = change.path ?? ''
                const kind = typeof change.kind === 'string' ? change.kind : change.kind != null ? safeJson(change.kind) : ''
                return (
                  <FileChangeDiffRegion
                    key={`${filePath}:${index}`}
                    index={index}
                    filePath={filePath}
                    kind={kind}
                    diffText={change.diff ?? ''}
                    accentColor={c}
                    presentation={presentation}
                  />
                )
              })
            )}
          </div>
        ) : undefined
      }
    />
  )
}

function FileChangeDiffRegion({
  index,
  filePath,
  kind,
  diffText,
  accentColor,
  presentation,
}: {
  index: number
  filePath: string
  kind: string
  diffText: string
  accentColor: string
  presentation: PierreDiffPresentation
}) {
  const sendDiffCommentToComposer = useSendDiffCommentToComposer(filePath, diffText, 'FileChange tool diff')
  const comments = useDiffComments(filePath, { onSendToComposer: sendDiffCommentToComposer })
  return (
    <div style={{ borderTop: index > 0 ? '1px solid var(--border)' : undefined }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 12px',
          background: 'var(--surface-2)',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: accentColor,
            fontWeight: 500,
            letterSpacing: '0.06em',
            flexShrink: 0,
          }}
        >
          {kind || 'change'}
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 12,
            color: 'var(--text)',
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {filePath}
        </span>
        <OpenFileButton path={filePath} />
        <DiffCommentButton
          selectedLines={comments.selectedLines}
          currentSelectionNote={comments.currentSelectionNote}
          onOpenComment={() => {
            if (!comments.selectedLines) return
            comments.onGutterUtilityClick(comments.selectedLines)
          }}
        />
      </div>
      <DiffThreadSummary count={comments.commentCount} />
      <PatchDiffView
        patch={diffText}
        maxHeight={420}
        presentation={presentation}
        selectedLines={comments.selectedLines}
        onSelectedLinesChange={comments.onSelectedLinesChange}
        lineAnnotations={comments.lineAnnotations}
        renderAnnotation={comments.renderAnnotation}
        onGutterUtilityClick={comments.onGutterUtilityClick}
      />
    </div>
  )
}

// ── Generic tool card ─────────────────────────────────────────────────────────

function GenericToolCard({ thread }: { thread: ToolThread }) {
  const [open, setOpen] = useViewFold(false)
  const sessionTarget = use(ArtifactSessionContext)
  const [hovered, setHovered] = useState(false)
  const { toolUse, result } = thread
  const c = toolColor(toolUse.name)
  const flat = useColorTreatment() === 'flat'
  const firstVal = Object.values(toolUse.input)[0]
  const preview = firstVal !== undefined ? String(firstVal).slice(0, 90) : null
  const inputJson = useMemo(() => (open ? JSON.stringify(toolUse.input, null, 2) : ''), [open, toolUse.input])

  return (
    <CardShell
      color={c}
      result={result}
      toolName={toolUse.name}
      header={
        <div
          onClick={() => {
            reportUiInteraction(open ? 'fold' : 'expand', toolUse.name, sessionTarget)
            setOpen((v) => !v)
          }}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          className="brumby-tool-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            userSelect: 'none',
          }}
        >
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
            {toolUse.name}
          </span>
          {!open && preview !== null && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                color: 'var(--text-2)',
                fontSize: 11,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                flex: 1,
              }}
            >
              {preview}
            </span>
          )}
          <span style={{ color: 'var(--text-3)', fontSize: 11, marginLeft: 'auto' }}>{open ? '▲' : '▼'}</span>
        </div>
      }
      body={
        open ? (
          <pre
            style={{
              padding: '10px 14px',
              fontSize: 13,
              margin: 0,
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text-2)',
              background: 'var(--surface)',
              overflowX: 'auto',
              maxHeight: 280,
              overflowY: 'auto',
              borderTop: '1px solid var(--border)',
              lineHeight: 1.6,
            }}
          >
            {inputJson}
          </pre>
        ) : undefined
      }
    />
  )
}

// ── MCP tool card ─────────────────────────────────────────────────────────────

const MCP_CODE_LANG_KEYS: Record<string, string> = {
  function: 'javascript',
  script: 'javascript',
  code: 'javascript',
  js: 'javascript',
  javascript: 'javascript',
  ts: 'typescript',
  typescript: 'typescript',
  python: 'python',
  py: 'python',
  sql: 'sql',
  html: 'html',
  css: 'css',
  shell: 'bash',
  bash: 'bash',
  command: 'bash',
  query: 'text',
}

function mcpFieldLanguage(key: string, value: string): string | null {
  const lc = key.toLowerCase()
  if (MCP_CODE_LANG_KEYS[lc]) return MCP_CODE_LANG_KEYS[lc]
  if (value.includes('\n')) return 'text'
  return null
}

function mcpPreviewText(input: Record<string, unknown>): string | null {
  const keys = Object.keys(input)
  if (keys.length === 0) return null
  const firstKey = keys[0]
  const firstVal = input[firstKey]
  let preview: string
  if (typeof firstVal === 'string') {
    const oneLine = firstVal.replace(/\s+/g, ' ').trim()
    preview = keys.length === 1 ? oneLine : `${firstKey}: ${oneLine}`
  } else if (firstVal == null) {
    preview = firstKey
  } else {
    const json = JSON.stringify(firstVal)
    preview = `${firstKey}: ${json}`
  }
  return preview.length > 0 ? preview : null
}

function McpToolCard({ thread }: { thread: ToolThread }) {
  const [open, setOpen] = useViewFold(false)
  const [hovered, setHovered] = useState(false)
  const { toolUse, result } = thread
  const id = toolUse.mcp ?? parseMcpToolName(toolUse.name)!
  const sessionId = use(SessionContext)
  const sessionTarget = use(ArtifactSessionContext)
  const c = toolColor(toolUse.name)
  const flat = useColorTreatment() === 'flat'
  const input = (toolUse.input ?? {}) as Record<string, unknown>
  const inputKeys = Object.keys(input)
  const preview = useMemo(() => mcpPreviewText(input), [input])

  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: `2px solid ${c}`,
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
        marginTop: 4,
      }}
    >
      <div
        onClick={() => {
          reportUiInteraction(open ? 'fold' : 'expand', toolUse.name, sessionTarget)
          setOpen((v) => !v)
        }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className="brumby-tool-header"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 14px',
          background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
          userSelect: 'none',
          cursor: 'pointer',
        }}
      >
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 10,
            fontWeight: 600,
            letterSpacing: '0.08em',
            color: c,
            background: 'var(--surface-3)',
            border: `1px solid ${c}33`,
            borderRadius: 3,
            padding: '1px 5px',
            flexShrink: 0,
          }}
        >
          MCP
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: 'var(--text-3)',
            letterSpacing: '0.04em',
            flexShrink: 0,
          }}
        >
          {id.server}
        </span>
        <span style={{ color: 'var(--text-3)', fontSize: 11, flexShrink: 0 }}>·</span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 13,
            color: 'var(--text)',
            fontWeight: 500,
            flexShrink: 0,
          }}
        >
          {id.tool}
        </span>
        {!open && preview && (
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text-3)',
              fontSize: 11,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              flex: 1,
              marginLeft: 4,
            }}
          >
            {preview}
          </span>
        )}
        <span style={{ color: 'var(--text-3)', fontSize: 11, marginLeft: 'auto', flexShrink: 0 }}>
          {inputKeys.length === 0 ? '— no args' : open ? '▲' : '▼'}
        </span>
      </div>
      {open && inputKeys.length > 0 && (
        <div
          style={{
            padding: '8px 14px',
            background: 'var(--surface)',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {inputKeys.map((key) => {
            const value = input[key]
            if (typeof value === 'string') {
              const lang = mcpFieldLanguage(key, value)
              const multiline = value.includes('\n') || value.length > 80
              if (lang && multiline) {
                return (
                  <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <span
                      style={{
                        fontFamily: "'IBM Plex Mono', monospace",
                        fontSize: 11,
                        color: 'var(--text-3)',
                        letterSpacing: '0.04em',
                      }}
                    >
                      {key}
                    </span>
                    <CodeViewer code={value} language={lang} maxHeight={320} />
                  </div>
                )
              }
              return (
                <div
                  key={key}
                  style={{
                    fontFamily: "'IBM Plex Mono', monospace",
                    fontSize: 12,
                    color: 'var(--text-2)',
                    lineHeight: 1.6,
                    display: 'flex',
                    gap: 8,
                  }}
                >
                  <span style={{ color: 'var(--text-3)', flexShrink: 0 }}>{key}:</span>
                  <span style={{ color: 'var(--text)', wordBreak: 'break-all' }}>{value}</span>
                </div>
              )
            }
            if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
              return (
                <div
                  key={key}
                  style={{
                    fontFamily: "'IBM Plex Mono', monospace",
                    fontSize: 12,
                    color: 'var(--text-2)',
                    lineHeight: 1.6,
                    display: 'flex',
                    gap: 8,
                  }}
                >
                  <span style={{ color: 'var(--text-3)', flexShrink: 0 }}>{key}:</span>
                  <span style={{ color: 'var(--text)' }}>{String(value)}</span>
                </div>
              )
            }
            const json = JSON.stringify(value, null, 2)
            return (
              <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                <span
                  style={{
                    fontFamily: "'IBM Plex Mono', monospace",
                    fontSize: 11,
                    color: 'var(--text-3)',
                    letterSpacing: '0.04em',
                  }}
                >
                  {key}
                </span>
                <CodeViewer code={json} language="json" maxHeight={240} />
              </div>
            )
          })}
        </div>
      )}
      {result && <McpResultSection result={result} />}
      {result && (
        <McpToolArtifacts
          key={`${sessionTarget?.providerInstanceId ?? ''}:${sessionId}:${toolUse.id}`}
          result={result}
          input={input}
          session={sessionTarget && sessionId ? { ...sessionTarget, sessionId } : undefined}
          serverName={id.server}
          toolName={id.tool}
          originCallId={toolUse.mcp?.originCallId}
        />
      )}
    </div>
  )
}

function prettifyFencedJson(text: string): string {
  return text.replace(/```json\s*\n([\s\S]*?)\n```/g, (match, body: string) => {
    const trimmed = body.trim()
    if (trimmed.includes('\n')) return match
    try {
      const parsed = JSON.parse(trimmed)
      return '```json\n' + JSON.stringify(parsed, null, 2) + '\n```'
    } catch {
      return match
    }
  })
}

function McpResultSection({ result }: { result: ToolResultBlock }) {
  const [expanded, setExpanded] = useState(false)
  const imageBlock = useMemo(
    () => (Array.isArray(result.content) ? (result.content.find((b): b is ImageBlock => (b as ImageBlock).type === 'image') ?? null) : null),
    [result.content],
  )
  const raw = useMemo(() => {
    if (imageBlock) return ''
    return prettifyFencedJson(resultToString(result.content))
  }, [imageBlock, result.content])
  const isError = result.is_error === true

  if (imageBlock) {
    return (
      <>
        <ResultStatusBar isError={false} />
        <ImageResultSection block={imageBlock} />
      </>
    )
  }

  if (isError) return <GenericResultSection raw={raw} isError />

  const trimmed = raw.trim()
  if (!trimmed) {
    return <ResultStatusBar isError={false} />
  }

  const nonEmpty = trimmed.split('\n').filter((l) => l.trim())
  if (nonEmpty.length === 1 && trimmed.length < 140) {
    return (
      <div
        style={{
          padding: '4px 12px',
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 11,
          color: 'var(--green)',
          background: 'rgba(45,212,160,0.05)',
          borderTop: '1px solid rgba(45,212,160,0.15)',
          letterSpacing: '0.03em',
        }}
      >
        ✓ {trimmed}
      </div>
    )
  }

  const APPROX_LINE_LIMIT = 24
  const lineCount = trimmed.split('\n').length
  const collapsible = lineCount > APPROX_LINE_LIMIT
  let visible = collapsible && !expanded ? trimmed.split('\n').slice(0, APPROX_LINE_LIMIT).join('\n') : trimmed
  // Close any code fence the truncation may have orphaned, so ReactMarkdown still
  // renders the partial block as code rather than leaking syntax into the rest of the page.
  if (collapsible && !expanded) {
    const fenceCount = (visible.match(/^```/gm) ?? []).length
    if (fenceCount % 2 === 1) visible += '\n```'
  }

  return (
    <div style={{ borderTop: '1px solid var(--border)' }}>
      <ResultStatusBar isError={false} />
      <div
        style={{
          padding: '6px 14px 2px',
          background: 'var(--surface)',
          fontSize: 13,
          color: 'var(--text)',
          lineHeight: 1.65,
        }}
      >
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents} urlTransform={transcriptUrlTransform}>
          {visible}
        </ReactMarkdown>
      </div>
      {collapsible && (
        <button type="button" className="brumby-hover-control" onClick={() => setExpanded((v) => !v)} style={EXPAND_BTN}>
          {expanded ? '▲ collapse' : `▼ ${lineCount - APPROX_LINE_LIMIT} more lines`}
        </button>
      )}
    </div>
  )
}

function ResultStatusBar({ isError }: { isError: boolean }) {
  return (
    <div
      style={{
        padding: '3px 12px',
        fontSize: 11,
        fontFamily: "'IBM Plex Mono', monospace",
        fontWeight: 500,
        letterSpacing: '0.06em',
        color: isError ? 'var(--red)' : 'var(--green)',
        background: isError ? 'rgba(240,96,96,0.06)' : 'rgba(45,212,160,0.05)',
        borderTop: `1px solid ${isError ? 'rgba(240,96,96,0.25)' : 'var(--border)'}`,
      }}
    >
      {isError ? '✗ ERROR' : '✓ OK'}
    </div>
  )
}

// ── AskUserQuestion card ──────────────────────────────────────────────────────

type AUQOption = AskUserOption
type AUQQuestion = AskUserQuestionSpec

function AskUserQuestionCard({ thread }: { thread: ToolThread }) {
  const input = thread.toolUse.input as { questions?: Array<AUQQuestion | null | undefined> }
  // A streaming/partial tool call can omit fields; keep only well-formed objects
  // so downstream access (q.header, q.options.map) never throws.
  const questions = (input.questions ?? []).filter((q): q is AUQQuestion => !!q && typeof q === 'object')
  const resultStr = thread.result ? resultToString(thread.result.content) : ''
  const isError = thread.result?.is_error === true
  const answered = !!thread.result && !isError
  const flat = useColorTreatment() === 'flat'
  // Resolve each question's own answer instead of scanning the whole result for
  // option labels: multi-select answers are one comma-separated string, so a
  // quoted-label scan matches none of them.
  const parsed = useMemo(() => parseAskUserAnswers(resultStr, thread.result?.questionResult), [resultStr, thread.result?.questionResult])
  const answers = parsed.answers
  const outcomeSummary = questionOutcomeSummary(questions, parsed)

  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: '2px solid var(--violet)',
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 14px',
          background: washBg(flat, 'linear-gradient(to right, var(--violet-glow), transparent)'),
        }}
      >
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: '0.06em',
            color: 'var(--violet)',
            background: 'rgba(139,128,240,0.1)',
            border: '1px solid rgba(139,128,240,0.22)',
            borderRadius: 3,
            padding: '1px 5px',
            flexShrink: 0,
          }}
        >
          ASK USER
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: isError ? 'var(--red)' : answered ? 'var(--green)' : 'var(--amber)',
            marginLeft: 'auto',
            flexShrink: 0,
          }}
        >
          {isError ? '✗ error' : answered ? `✓ ${outcomeSummary ?? 'answered'}` : '◌ pending'}
        </span>
      </div>

      {typeof parsed.response === 'string' && parsed.response.trim() ? (
        <div style={{ padding: '8px 12px', color: 'var(--text)', whiteSpace: 'pre-wrap' }}>Reply: {parsed.response}</div>
      ) : null}
      {/* Questions */}
      <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {questions.map((q, qi) => (
          <AUQQuestionBlock key={qi} q={q} answers={answers} resultStr={resultStr} outcome={questionOutcomeLabel(q, parsed)} />
        ))}
      </div>
    </div>
  )
}

function AUQQuestionBlock({
  q,
  answers,
  resultStr,
  outcome,
}: {
  q: AUQQuestion
  answers: AskUserAnswers['answers']
  resultStr: string
  outcome: string | null
}) {
  const [expandedPreview, setExpandedPreview] = useState<number | null>(null)
  const flat = useColorTreatment() === 'flat'
  const selectedLabels = useMemo(() => (outcome ? new Set<string>() : selectedOptionLabels(q, answers, resultStr)), [answers, q, resultStr, outcome])
  // A typed "Other" answer matches no option and would otherwise leave every
  // box empty under an "answered" header.
  const customAnswer = selectedLabels.size === 0 && !outcome ? answerTextFor(q, answers) : ''

  return (
    <div>
      {/* Question text */}
      <div
        style={{
          fontFamily: 'var(--render-font)',
          fontSize: 13,
          fontWeight: 500,
          color: 'var(--text)',
          marginBottom: 8,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        {q.header && (
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.06em',
              color: 'var(--text-3)',
              background: 'var(--surface-3)',
              border: '1px solid var(--border)',
              borderRadius: 3,
              padding: '1px 5px',
              flexShrink: 0,
            }}
          >
            {q.header}
          </span>
        )}
        {q.question}
      </div>

      {outcome ? <div style={{ marginBottom: 8, color: 'var(--text-3)' }}>{outcome}</div> : null}
      {/* Options */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {(Array.isArray(q.options) ? q.options : []).map((opt, oi) => {
          const selected = selectedLabels.has(opt.label)
          const previewOpen = expandedPreview === oi

          return (
            <div key={oi}>
              <div
                onClick={() => (opt.preview ? setExpandedPreview(previewOpen ? null : oi) : undefined)}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  padding: '6px 10px',
                  borderRadius: 4,
                  border: `1px solid ${selected ? 'rgba(139,128,240,0.35)' : 'var(--border)'}`,
                  background: selected
                    ? washBg(flat, 'linear-gradient(to right, rgba(139,128,240,0.10), rgba(139,128,240,0.04))', 'rgba(139,128,240,0.10)')
                    : 'var(--surface)',
                  cursor: opt.preview ? 'pointer' : 'default',
                  transition: 'border-color 0.14s ease, background 0.14s ease',
                }}
              >
                {/* Selection indicator */}
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: q.multiSelect ? 3 : '50%',
                    border: `1.5px solid ${selected ? 'var(--violet)' : 'var(--border-2)'}`,
                    background: selected ? 'var(--violet)' : 'transparent',
                    flexShrink: 0,
                    marginTop: 2,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'background 0.14s ease, border-color 0.14s ease',
                  }}
                >
                  {selected && <span style={{ fontSize: 10, color: 'var(--bg)', lineHeight: 1, fontWeight: 700 }}>✓</span>}
                </span>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontFamily: 'var(--render-font)',
                      fontSize: 13,
                      fontWeight: selected ? 600 : 400,
                      color: selected ? 'var(--text)' : 'var(--text-2)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    {opt.label}
                    {opt.preview && (
                      <span
                        style={{
                          fontFamily: "'IBM Plex Mono', monospace",
                          fontSize: 11,
                          color: 'var(--text-3)',
                          border: '1px solid var(--border)',
                          borderRadius: 3,
                          padding: '0 4px',
                        }}
                      >
                        {previewOpen ? '▲ preview' : '▼ preview'}
                      </span>
                    )}
                  </div>
                  {opt.description && (
                    <div
                      style={{
                        fontFamily: 'var(--render-font)',
                        fontSize: 11,
                        color: 'var(--text-3)',
                        marginTop: 2,
                        lineHeight: 1.5,
                      }}
                    >
                      {opt.description}
                    </div>
                  )}
                </div>
              </div>

              {/* Inline preview pane */}
              {opt.preview && previewOpen && (
                <pre
                  style={{
                    margin: '2px 0 0',
                    padding: '8px 12px',
                    fontFamily: "'IBM Plex Mono', monospace",
                    fontSize: 11,
                    lineHeight: 1.6,
                    color: 'var(--text-2)',
                    background: 'var(--bg)',
                    border: '1px solid var(--border)',
                    borderTop: 'none',
                    borderRadius: '0 0 4px 4px',
                    overflowX: 'auto',
                    whiteSpace: 'pre',
                  }}
                >
                  {opt.preview}
                </pre>
              )}
            </div>
          )
        })}
      </div>

      {customAnswer && (
        <div
          style={{
            marginTop: 6,
            padding: '6px 10px',
            borderRadius: 4,
            border: '1px solid rgba(139,128,240,0.35)',
            background: 'rgba(139,128,240,0.08)',
            fontFamily: 'var(--render-font)',
            fontSize: 13,
            color: 'var(--text)',
          }}
        >
          <span style={{ color: 'var(--violet)', marginRight: 6 }}>→</span>
          {customAnswer}
        </div>
      )}
    </div>
  )
}

// ── ToolSearch card ───────────────────────────────────────────────────────────

/** Extract every unique tool_name mentioned in a ToolSearch result string. */
function parseToolRefs(raw: string): string[] {
  const seen = new Set<string>()
  const re = /"tool_name"\s*:\s*"([^"]+)"/g
  let m
  while ((m = re.exec(raw)) !== null) seen.add(m[1])
  return [...seen]
}

function ToolRefChips({ names }: { names: string[] }) {
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 6,
        padding: '8px 12px',
        borderTop: '1px solid var(--border)',
        background: 'var(--surface)',
      }}
    >
      {names.map((name) => {
        const color = TOOL_COLORS[name] ?? 'var(--t-other)'
        return (
          <span
            key={name}
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              color,
              background: 'var(--surface-3)',
              border: `1px solid var(--border-2)`,
              borderLeft: `2px solid ${color}`,
              borderRadius: 4,
              padding: '2px 8px',
              letterSpacing: '0.02em',
            }}
          >
            {name}
          </span>
        )
      })}
    </div>
  )
}

function ToolSearchCard({ thread }: { thread: ToolThread }) {
  const [open, setOpen] = useViewFold(false)
  const [hovered, setHovered] = useState(false)
  const input = thread.toolUse.input as { query?: string; max_results?: number }
  const query = input.query ?? ''
  const c = 'var(--cyan)'
  const flat = useColorTreatment() === 'flat'
  const raw = thread.result ? resultToString(thread.result.content) : ''
  const toolRefs = parseToolRefs(raw)
  const isError = thread.result?.is_error ?? false

  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: `2px solid ${c}`,
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
        marginTop: 4,
      }}
    >
      {/* Header */}
      <div
        onClick={() => setOpen((v) => !v)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 14px',
          background: washBg(flat, `linear-gradient(to right, rgba(56,217,245,${hovered ? '0.14' : '0.08'}) 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
          cursor: 'pointer',
          userSelect: 'none',
          transition: 'background 0.15s ease',
        }}
      >
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
          TOOLSEARCH
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            color: 'var(--text-2)',
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: 11,
          }}
        >
          {query}
        </span>
        {toolRefs.length > 0 && (
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--green)', flexShrink: 0 }}>
            {toolRefs.length} tool{toolRefs.length !== 1 ? 's' : ''}
          </span>
        )}
        {isError && <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--red)', flexShrink: 0 }}>error</span>}
        <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>
      </div>

      {/* Result */}
      {thread.result &&
        (isError ? (
          <GenericResultSection raw={raw} isError />
        ) : toolRefs.length > 0 ? (
          <ToolRefChips names={toolRefs} />
        ) : open ? (
          <GenericResultSection raw={raw} />
        ) : null)}
    </div>
  )
}

// ── Bash card ─────────────────────────────────────────────────────────────────

function ShellFileChangeRegions({ changes, accentColor }: { changes: ShellFileChanges; accentColor: string }) {
  const [open, setOpen] = useState(() => !isLargeTextList(changes.files.map((file) => file.diff)))
  const [presentation, diffStyle, toggleDiffStyleOverride] = useDiffPresentation()
  const total = changes.files.length + (changes.more ?? 0)
  const added = changes.files.reduce((sum, file) => sum + file.added, 0)
  const removed = changes.files.reduce((sum, file) => sum + file.removed, 0)
  return (
    <div style={{ borderTop: '1px solid var(--border)', background: 'var(--surface)', fontFamily: "'IBM Plex Mono', monospace", fontSize: 11 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 12px' }}>
        <button
          type="button"
          className="brumby-hover-control"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          style={{ flex: 1, textAlign: 'left', border: 0, background: 'transparent', color: accentColor, cursor: 'pointer', font: 'inherit' }}
        >
          {open ? '▾' : '▸'} {total} {total === 1 ? 'file' : 'files'} changed · +{added} −{removed}
        </button>
        {open && <DiffStyleToggle diffStyle={diffStyle} onToggle={toggleDiffStyleOverride} />}
      </div>
      {open &&
        changes.files.map((file, index) => (
          <FileChangeDiffRegion
            key={`${file.path}:${index}`}
            index={index + 1}
            filePath={file.path}
            kind={file.kind}
            diffText={file.diff}
            accentColor={accentColor}
            presentation={presentation}
          />
        ))}
      {changes.more ? <div style={{ padding: '4px 12px', color: 'var(--text-3)' }}>{changes.more} more changed without a recorded diff</div> : null}
    </div>
  )
}

function BashCard({ thread }: { thread: ToolThread }) {
  const [hovered, setHovered] = useState(false)
  const input = thread.toolUse.input as { command?: string; description?: string }
  const command = input.command ?? ''
  const c = toolColor('Bash')
  const flat = useColorTreatment() === 'flat'
  const changes = thread.result?.fileChanges
  return (
    <CardShell
      color={c}
      result={thread.result}
      toolName="Bash"
      header={
        <div
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            transition: 'background 0.15s ease',
          }}
        >
          <span
            style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0, marginTop: 2 }}
          >
            Bash
          </span>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text)',
              flex: 1,
              fontSize: 13,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
              lineHeight: 1.55,
              ...(changes ? { maxHeight: 120, overflowY: 'auto' } : {}),
            }}
          >
            {command}
          </span>
        </div>
      }
      body={
        input.description || changes ? (
          <>
            {input.description && (
              <div
                style={{
                  padding: '2px 12px',
                  borderTop: '1px solid var(--border)',
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 11,
                  color: 'var(--text-3)',
                  background: 'var(--surface)',
                }}
              >
                {input.description}
              </div>
            )}
            {changes && <ShellFileChangeRegions changes={changes} accentColor={toolColor('FileChange')} />}
          </>
        ) : undefined
      }
    />
  )
}

// ── Read card ─────────────────────────────────────────────────────────────────

function ReadCard({ thread }: { thread: ToolThread }) {
  const [hovered, setHovered] = useState(false)
  const input = thread.toolUse.input as { file_path?: string; offset?: number; limit?: number; pages?: string }
  const filePath = input.file_path ?? ''
  const c = toolColor('Read')
  const flat = useColorTreatment() === 'flat'
  const readSummary = useMemo(() => extractClaudeReadFileSummary(thread.result, filePath), [thread.result, filePath])
  const readRangeLabel = readSummary?.structured ? formatClaudeReadRange(readSummary) : null
  const readKindLabel = readSummary ? formatClaudeReadKind(readSummary) : null
  const rangeLabel = [
    input.offset != null ? `@${input.offset}` : null,
    input.limit != null ? `+${input.limit}` : null,
    input.pages ? `pages ${input.pages}` : null,
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <CardShell
      color={c}
      result={thread.result}
      toolName="Read"
      resultFilePath={filePath}
      header={
        <div
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            transition: 'background 0.15s ease',
          }}
        >
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
            Read
          </span>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text)',
              fontSize: 13,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              flex: 1,
            }}
          >
            {basename(filePath)}
          </span>
          <OpenFileButton path={filePath} line={typeof input.offset === 'number' ? input.offset : null} />
          {rangeLabel && <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)', flexShrink: 0 }}>{rangeLabel}</span>}
          {readRangeLabel && (
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)', flexShrink: 0 }}>{readRangeLabel}</span>
          )}
          {readKindLabel && (
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--cyan)', flexShrink: 0 }}>{readKindLabel}</span>
          )}
          {readSummary?.truncatedByTokenCap && (
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--yellow)', flexShrink: 0 }}>token cap</span>
          )}
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              color: 'var(--text-3)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              maxWidth: 180,
            }}
          >
            {filePath}
          </span>
        </div>
      }
    />
  )
}

// ── Grep card ─────────────────────────────────────────────────────────────────

function GrepCard({ thread }: { thread: ToolThread }) {
  const [hovered, setHovered] = useState(false)
  const input = thread.toolUse.input as { pattern?: string; path?: string; glob?: string; output_mode?: string }
  const pattern = input.pattern ?? ''
  const location = input.glob ?? input.path ?? ''
  const c = toolColor('Grep')
  const flat = useColorTreatment() === 'flat'
  const raw = useMemo(() => (thread.result && !thread.result.is_error ? resultToString(thread.result.content) : ''), [thread.result])
  const lineCount = useMemo(() => (raw ? raw.split('\n').filter((l) => l.trim()).length : null), [raw])
  const countLabel =
    lineCount !== null
      ? input.output_mode === 'files_with_matches' || !input.output_mode
        ? `${lineCount} file${lineCount !== 1 ? 's' : ''}`
        : `${lineCount} lines`
      : null
  return (
    <CardShell
      color={c}
      result={thread.result}
      toolName="Grep"
      header={
        <div
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            transition: 'background 0.15s ease',
          }}
        >
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
            Grep
          </span>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)', fontSize: 13, flexShrink: 0 }}>/{pattern}/</span>
          {location && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                color: 'var(--text-3)',
                fontSize: 11,
                flex: 1,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {location}
            </span>
          )}
          {countLabel && (
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: lineCount! > 0 ? 'var(--green)' : 'var(--text-3)', flexShrink: 0 }}>
              {countLabel}
            </span>
          )}
        </div>
      }
    />
  )
}

// ── Glob card ─────────────────────────────────────────────────────────────────

function GlobCard({ thread }: { thread: ToolThread }) {
  const [hovered, setHovered] = useState(false)
  const input = thread.toolUse.input as { pattern?: string; path?: string }
  const pattern = input.pattern ?? ''
  const path = input.path ?? ''
  const c = toolColor('Glob')
  const flat = useColorTreatment() === 'flat'
  const raw = useMemo(() => (thread.result && !thread.result.is_error ? resultToString(thread.result.content) : ''), [thread.result])
  const fileCount = useMemo(() => (raw ? raw.split('\n').filter((l) => l.trim()).length : null), [raw])
  return (
    <CardShell
      color={c}
      result={thread.result}
      toolName="Glob"
      header={
        <div
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            transition: 'background 0.15s ease',
          }}
        >
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
            Glob
          </span>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text)',
              fontSize: 13,
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {pattern}
          </span>
          {path && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                color: 'var(--text-3)',
                fontSize: 11,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                maxWidth: 160,
              }}
            >
              {path}
            </span>
          )}
          {fileCount !== null && (
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: fileCount > 0 ? 'var(--green)' : 'var(--text-3)', flexShrink: 0 }}>
              {fileCount} file{fileCount !== 1 ? 's' : ''}
            </span>
          )}
        </div>
      }
    />
  )
}

// ── TodoWrite card ────────────────────────────────────────────────────────────

type TodoItem = { content: string; status: 'pending' | 'in_progress' | 'completed'; activeForm?: string }

const TODO_ICON: Record<string, string> = { completed: '✓', in_progress: '◐', pending: '○' }
const TODO_COLOR: Record<string, string> = { completed: 'var(--green)', in_progress: 'var(--amber)', pending: 'var(--text-3)' }

function TodoWriteCard({ thread }: { thread: ToolThread }) {
  const input = thread.toolUse.input as { todos?: unknown }
  // Tool input is provider data, not a validated type — a null or non-object
  // entry must not throw and blank the whole transcript.
  const todos: TodoItem[] = (Array.isArray(input.todos) ? input.todos : []).filter(
    (todo): todo is TodoItem => Boolean(todo) && typeof todo === 'object' && !Array.isArray(todo),
  )
  const counts = { completed: 0, in_progress: 0, pending: 0 }
  for (const t of todos) {
    if (t.status === 'completed' || t.status === 'in_progress' || t.status === 'pending') counts[t.status] += 1
  }
  const flat = useColorTreatment() === 'flat'

  return (
    <div style={{ border: '1px solid var(--border)', borderLeft: '2px solid var(--violet)', borderRadius: 6, overflow: 'hidden', fontSize: 13, marginTop: 4 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 14px',
          background: washBg(flat, 'linear-gradient(to right, var(--violet-glow), transparent)'),
        }}
      >
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--violet)', fontWeight: 500, letterSpacing: '0.06em' }}>
          TODOWRITE
        </span>
        <span style={{ flex: 1 }} />
        {counts.completed > 0 && <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--green)' }}>{counts.completed} done</span>}
        {counts.in_progress > 0 && (
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--amber)' }}>{counts.in_progress} active</span>
        )}
        {counts.pending > 0 && <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)' }}>{counts.pending} pending</span>}
      </div>
      <div
        style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 5, background: 'var(--surface)', borderTop: '1px solid var(--border)' }}
      >
        {todos.map((todo, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 13,
                color: TODO_COLOR[todo.status] ?? 'var(--text-3)',
                flexShrink: 0,
                marginTop: 1,
                width: 12,
                textAlign: 'center',
              }}
            >
              {TODO_ICON[todo.status] ?? '○'}
            </span>
            <span
              style={{
                fontSize: 13,
                color: todo.status === 'completed' ? 'var(--text-3)' : 'var(--text)',
                textDecoration: todo.status === 'completed' ? 'line-through' : 'none',
                lineHeight: 1.5,
              }}
            >
              {typeof todo.content === 'string' && todo.content ? todo.content : todo.activeForm || '(untitled todo)'}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Agent card ────────────────────────────────────────────────────────────────

type SubagentMessage = {
  type: string
  uuid: string
  message: {
    role: string
    content: string | Array<{ type: string; text?: string; name?: string }>
    usage?: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null }
  }
  timestamp?: string
}

function extractTextContent(content: SubagentMessage['message']['content']): string {
  if (typeof content === 'string') return content
  return content
    .filter((b) => b.type === 'text' && b.text)
    .map((b) => b.text ?? '')
    .join('\n')
    .trim()
}

function extractToolNames(content: SubagentMessage['message']['content']): string[] {
  if (typeof content === 'string') return []
  return content.filter((b) => b.type === 'tool_use' && b.name).map((b) => b.name ?? '')
}

const AGENT_STATUS_COLORS: Record<string, string> = {
  completed: 'var(--green)',
  async_launched: 'var(--cyan)',
  sub_agent_entered: 'var(--amber)',
  unknown: 'var(--text-3)',
  pending: 'var(--text-3)',
  failed: 'var(--red)',
}
const AGENT_STATUS_LABELS: Record<string, string> = {
  completed: 'done',
  async_launched: 'launched',
  sub_agent_entered: 'entered',
}

function AgentCard({ thread }: { thread: ToolThread }) {
  const transcriptOwner = use(ArtifactSessionContext)
  const sessionId = use(SessionContext)
  const hydrated = use(HydrationContext)
  // Changes with every flush, so it stays out of the parse memo below.
  const liveText = useLiveSubagentText(thread.toolUse.id)
  const [open, setOpen] = useViewFold(false)
  const [hovered, setHovered] = useState(false)
  const [transcriptOpen, setTranscriptOpen] = useState(false)
  const [transcriptMessages, setTranscriptMessages] = useState<SubagentMessage[] | null>(null)
  const [transcriptLoading, setTranscriptLoading] = useState(false)

  const input = thread.toolUse.input as {
    description?: string
    prompt?: string
    subagent_type?: string
    model?: string
    run_in_background?: boolean
    max_turns?: number
  }
  const c = toolColor('Agent')
  const flat = useColorTreatment() === 'flat'

  // resultToString + JSON.parse over a completed subagent's (potentially
  // multi-KB) result is expensive; memoize on the result identity so a
  // render for streamed text does not repeat it.
  const parsedResult = useMemo(() => {
    const raw = thread.result ? resultToString(thread.result.content) : ''
    let parsed: Record<string, unknown> | null = null
    try {
      if (raw) parsed = JSON.parse(raw)
    } catch {
      /* not JSON */
    }
    // Error results and plain-text async-launch receipts carry no JSON status.
    const fallbackStatus = !thread.result ? 'pending' : thread.result.is_error ? 'failed' : raw.includes('Async agent launched') ? 'async_launched' : 'unknown'
    return {
      status: (parsed?.status as string) ?? fallbackStatus,
      resultText: (parsed?.content as Array<{ text?: string }>)?.[0]?.text ?? (parsed?.message as string) ?? '',
      totalTokens: parsed?.totalTokens as number | undefined,
      totalToolUseCount: parsed?.totalToolUseCount as number | undefined,
      totalDurationMs: parsed?.totalDurationMs as number | undefined,
      outputFile: parsed?.outputFile as string | undefined,
      agentId: (parsed?.agentId as string | undefined) ?? raw.match(/agentId:\s*([a-z0-9-]+)/)?.[1],
      toolStats: parsed?.toolStats as
        { readCount?: number; searchCount?: number; bashCount?: number; editFileCount?: number; linesAdded?: number; linesRemoved?: number } | undefined,
    }
  }, [thread.result])

  const { status, resultText, totalTokens, totalToolUseCount, totalDurationMs, outputFile, agentId, toolStats } = parsedResult
  const statusColors = AGENT_STATUS_COLORS
  const statusLabels = AGENT_STATUS_LABELS

  const canViewTranscript = !!agentId && !!sessionId && (status === 'completed' || status === 'async_launched')

  const loadTranscript = async () => {
    if (transcriptMessages || !agentId || !sessionId) return
    setTranscriptLoading(true)
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(sessionId)}/subagents/${encodeURIComponent(agentId)}/messages?${new URLSearchParams({ provider: transcriptOwner?.provider ?? 'claude', ...(transcriptOwner?.providerInstanceId ? { providerInstanceId: transcriptOwner.providerInstanceId } : {}) })}`,
      )
      const data = await readJsonResponse<{ messages?: SubagentMessage[] }>(res)
      setTranscriptMessages(data.messages ?? [])
    } catch {
      setTranscriptMessages([])
    } finally {
      setTranscriptLoading(false)
    }
  }

  const handleTranscriptToggle = () => {
    const next = !transcriptOpen
    setTranscriptOpen(next)
    if (next) void loadTranscript()
  }

  const lifecycle = useMemo(() => {
    if (!transcriptMessages || transcriptMessages.length === 0) return null
    const timestamped = transcriptMessages.filter((m) => typeof m.timestamp === 'string') as Array<SubagentMessage & { timestamp: string }>
    const firstTs = timestamped[0]?.timestamp
    const lastTs = timestamped.at(-1)?.timestamp
    let startedAtMs: number | null = null
    let endedAtMs: number | null = null
    if (firstTs) {
      const t = new Date(firstTs).getTime()
      if (Number.isFinite(t)) startedAtMs = t
    }
    if (lastTs) {
      const t = new Date(lastTs).getTime()
      if (Number.isFinite(t)) endedAtMs = t
    }
    const lastAssistant = [...transcriptMessages].reverse().find((m) => m.message.role === 'assistant')
    const lastAssistantText = lastAssistant ? extractTextContent(lastAssistant.message.content) : ''
    let contextInTokens = 0
    let contextOutTokens = 0
    for (const msg of transcriptMessages) {
      const usage = msg.message.usage
      if (usage) {
        contextInTokens += usage.input_tokens ?? 0
        contextOutTokens += usage.output_tokens ?? 0
      }
    }
    return { startedAtMs, endedAtMs, lastAssistantText, contextInTokens, contextOutTokens }
  }, [transcriptMessages])

  // Elapsed wall-clock per exchange within the subagent's own transcript —
  // same "turn = user message through the next user message" definition
  // used for top-level messages, so nested rows read consistently.
  const turnDurations = useMemo(() => {
    if (!transcriptMessages) return null
    return computeTurnDurationsMs(
      transcriptMessages.map((m) => ({
        role: m.message.role,
        uuid: m.uuid,
        timestamp: m.timestamp,
      })),
    )
  }, [transcriptMessages])

  return (
    <div style={{ border: '1px solid var(--border)', borderLeft: `2px solid ${c}`, borderRadius: 6, overflow: 'hidden', fontSize: 13, marginTop: 4 }}>
      {/* Header */}
      <div
        onClick={() => (resultText ? setOpen((v) => !v) : undefined)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 14px',
          background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
          cursor: resultText ? 'pointer' : 'default',
          userSelect: 'none',
          transition: 'background 0.15s ease',
        }}
      >
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
          {input.run_in_background ? 'AGENT ⟳' : 'AGENT'}
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            color: 'var(--text-2)',
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: 11,
          }}
        >
          {input.description ?? ''}
        </span>
        {input.subagent_type && (
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              color: 'var(--text-3)',
              border: '1px solid var(--border)',
              borderRadius: 3,
              padding: '1px 5px',
              flexShrink: 0,
            }}
          >
            {input.subagent_type}
          </span>
        )}
        {thread.result && (
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: statusColors[status] ?? 'var(--text-3)', flexShrink: 0 }}>
            {statusLabels[status] ?? status}
          </span>
        )}
        {resultText && <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>}
      </div>

      {/* Live streaming subagent text (forwardSubagentText) */}
      {!thread.result && liveText.trim() && (
        <div
          style={{
            padding: '8px 14px',
            borderTop: '1px solid var(--border)',
            background: 'var(--bg)',
            fontFamily: 'var(--render-font)',
            fontSize: 12,
            color: 'var(--text-2)',
            lineHeight: 1.55,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            maxHeight: 200,
            overflowY: 'auto',
            position: 'relative',
          }}
        >
          <div
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              color: c,
              letterSpacing: '0.1em',
              marginBottom: 4,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span
              style={{
                width: 5,
                height: 5,
                borderRadius: '50%',
                background: c,
                boxShadow: flat ? 'none' : `0 0 6px ${c}`,
                animation: 'pulse 1.2s ease-in-out infinite',
              }}
            />
            LIVE
          </div>
          {liveText.length > 1200 ? `…${liveText.slice(-1200)}` : liveText}
        </div>
      )}

      {/* Stats row for completed synchronous agents */}
      {status === 'completed' && (totalTokens != null || totalToolUseCount != null || totalDurationMs != null) && (
        <div
          style={{
            display: 'flex',
            gap: 16,
            flexWrap: 'wrap',
            padding: '3px 12px',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface)',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: 'var(--text-3)',
          }}
        >
          {totalTokens != null && <span>⬡ {totalTokens.toLocaleString()} tok</span>}
          {totalToolUseCount != null && <span>⚙ {totalToolUseCount} tools</span>}
          {totalDurationMs != null && <span>⏱ {(totalDurationMs / 1000).toFixed(1)}s</span>}
          {input.model && <span>{input.model}</span>}
          {toolStats && toolStats.bashCount != null && toolStats.bashCount > 0 && <span style={{ color: 'var(--t-bash)' }}>bash×{toolStats.bashCount}</span>}
          {toolStats && toolStats.editFileCount != null && toolStats.editFileCount > 0 && (
            <span style={{ color: 'var(--t-edit)' }}>edit×{toolStats.editFileCount}</span>
          )}
          {toolStats && toolStats.readCount != null && toolStats.readCount > 0 && <span style={{ color: 'var(--t-read)' }}>read×{toolStats.readCount}</span>}
          {toolStats && toolStats.searchCount != null && toolStats.searchCount > 0 && (
            <span style={{ color: 'var(--t-grep)' }}>search×{toolStats.searchCount}</span>
          )}
          {toolStats && toolStats.linesAdded != null && toolStats.linesAdded > 0 && <span style={{ color: 'var(--t-edit)' }}>+{toolStats.linesAdded}</span>}
          {toolStats && toolStats.linesRemoved != null && toolStats.linesRemoved > 0 && <span style={{ color: 'var(--red)' }}>-{toolStats.linesRemoved}</span>}
        </div>
      )}

      {/* Output file path for async agents */}
      {status === 'async_launched' && outputFile && (
        <div
          style={{
            padding: '3px 12px',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface)',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: 'var(--text-3)',
          }}
        >
          {outputFile}
        </div>
      )}

      {/* Subagent transcript toggle */}
      {canViewTranscript && (
        <div style={{ borderTop: '1px solid var(--border)', background: 'var(--surface)' }}>
          <button
            type="button"
            className="brumby-hover-control"
            onClick={handleTranscriptToggle}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              width: '100%',
              padding: '4px 12px',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              color: transcriptOpen ? c : 'var(--text-3)',
              textAlign: 'left',
            }}
          >
            <span style={{ opacity: 0.7 }}>↪</span>
            <span>{transcriptOpen ? 'HIDE TRANSCRIPT' : 'VIEW TRANSCRIPT'}</span>
            {transcriptLoading && <span style={{ opacity: 0.5 }}>…</span>}
            {!transcriptLoading && transcriptMessages && (
              <span style={{ opacity: 0.5 }}>
                ({transcriptMessages.length} msgs
                {lifecycle && (lifecycle.contextInTokens > 0 || lifecycle.contextOutTokens > 0) && (
                  <>
                    {' '}
                    · {fmtTokens(lifecycle.contextInTokens)} ctx / {fmtTokens(lifecycle.contextOutTokens)} out
                  </>
                )}
                {input.model && <> · {input.model}</>})
              </span>
            )}
            {lifecycle && lifecycle.startedAtMs && lifecycle.endedAtMs && lifecycle.endedAtMs > lifecycle.startedAtMs && (
              <span style={{ opacity: 0.5 }}>
                · {formatClockShort(lifecycle.startedAtMs)} → {formatClockShort(lifecycle.endedAtMs)} (
                {formatDurationShort(lifecycle.endedAtMs - lifecycle.startedAtMs)})
              </span>
            )}
          </button>
          {lifecycle && lifecycle.lastAssistantText && !transcriptOpen && (
            <div
              title={lifecycle.lastAssistantText}
              style={{
                padding: '0 12px 6px 24px',
                fontFamily: 'var(--render-font)',
                fontSize: 11,
                color: 'var(--text-3)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                fontStyle: 'italic',
              }}
            >
              ↳ {lifecycle.lastAssistantText.replace(/\s+/g, ' ').trim().slice(0, 200)}
            </div>
          )}
          {transcriptOpen && transcriptMessages && (
            <div style={{ borderTop: '1px solid var(--border)', maxHeight: 420, overflowY: 'auto', background: 'var(--bg)' }}>
              {transcriptMessages.length === 0 ? (
                <div style={{ padding: '10px 14px', fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)' }}>No messages</div>
              ) : (
                transcriptMessages.map((msg) => {
                  const text = extractTextContent(msg.message.content)
                  const tools = extractToolNames(msg.message.content)
                  const isAssistant = msg.message.role === 'assistant'
                  if (!text && tools.length === 0) return null
                  const rowUsage = msg.message.usage
                  const rowDurationMs = turnDurations?.get(msg.uuid)
                  return (
                    <div key={msg.uuid} style={{ borderBottom: '1px solid var(--border)', padding: '6px 14px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3, flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontFamily: "'IBM Plex Mono', monospace",
                            fontSize: 10,
                            fontWeight: 600,
                            color: isAssistant ? c : 'var(--text-3)',
                            letterSpacing: '0.06em',
                          }}
                        >
                          {isAssistant ? 'Claude' : 'You'}
                        </span>
                        {tools.length > 0 && (
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)' }}>{tools.join(', ')}</span>
                        )}
                        <span style={{ flex: 1 }} />
                        {msg.timestamp && (
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)' }}>
                            {hydrated ? formatLocalMessageTime(msg.timestamp) : formatStableMessageTime(msg.timestamp)}
                          </span>
                        )}
                        {rowDurationMs != null && rowDurationMs > 0 && (
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)' }}>
                            ⏱ {formatDurationShort(rowDurationMs)}
                          </span>
                        )}
                        {rowUsage && (
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)' }}>
                            {fmtTokens(rowUsage.input_tokens)}↑ {fmtTokens(rowUsage.output_tokens)}↓
                          </span>
                        )}
                      </div>
                      {text && (
                        <div
                          style={{
                            fontFamily: 'var(--render-font)',
                            fontSize: 12,
                            color: 'var(--text-2)',
                            lineHeight: 1.55,
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                            maxHeight: 120,
                            overflowY: 'auto',
                          }}
                        >
                          {text.length > 500 ? text.slice(0, 500) + '…' : text}
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* Result text (collapsible) */}
      {open && resultText && (
        <div
          style={{
            padding: '10px 14px',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface)',
            fontFamily: 'var(--render-font)',
            fontSize: 13,
            color: 'var(--text-2)',
            lineHeight: 1.65,
            maxHeight: 320,
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {resultText}
        </div>
      )}
    </div>
  )
}

// ── OpenCode task / task_status card ──────────────────────────────────────────

type OpenCodeTaskInput = {
  description?: string
  prompt?: string
  subagent_type?: string
  task_id?: string
  background?: boolean
  wait?: boolean
}

type OpenCodeTaskParsed = {
  taskId: string | null
  state: 'pending' | 'running' | 'completed' | 'error' | 'cancelled' | null
  bodyText: string
  isErrorBody: boolean
}

/**
 * The `task` tool result envelope follows OpenCode's `format()` / `output()` in
 * `packages/opencode/src/tool/task.ts`:
 *   task_id: <id>
 *   [state: <state>]   ← only for background / task_status
 *
 *   <task_result>…</task_result>     or   <task_error>…</task_error>
 */
function parseOpenCodeTaskResult(raw: string): OpenCodeTaskParsed {
  if (!raw) return { taskId: null, state: null, bodyText: '', isErrorBody: false }
  const idMatch = raw.match(/^task_id:\s*(\S+)/m)
  const stateMatch = raw.match(/^state:\s*(\w+)/m)
  const bodyMatch = raw.match(/<task_(result|error)>([\s\S]*?)<\/task_\1>/)
  const state = stateMatch?.[1] as OpenCodeTaskParsed['state'] | undefined
  return {
    taskId: idMatch?.[1] ?? null,
    state: state ?? null,
    bodyText: (bodyMatch?.[2] ?? '').trim(),
    isErrorBody: bodyMatch?.[1] === 'error',
  }
}

const OPENCODE_TASK_STATE_COLOR: Record<NonNullable<OpenCodeTaskParsed['state']>, string> = {
  pending: 'var(--text-3)',
  running: 'var(--amber)',
  completed: 'var(--green)',
  error: 'var(--red)',
  cancelled: 'var(--text-3)',
}

function OpenCodeTaskCard({ thread }: { thread: ToolThread }) {
  const transcriptOwner = use(ArtifactSessionContext)
  const sessionId = use(SessionContext)
  const hydrated = use(HydrationContext)
  const onOpenSession = use(NavigateSessionContext)
  const [open, setOpen] = useViewFold(false)
  const [hovered, setHovered] = useState(false)
  const [transcriptOpen, setTranscriptOpen] = useState(false)
  const [transcriptMessages, setTranscriptMessages] = useState<SubagentMessage[] | null>(null)
  const [transcriptLoading, setTranscriptLoading] = useState(false)

  const name = thread.toolUse.name
  const input = thread.toolUse.input as OpenCodeTaskInput
  const c = toolColor(name)
  const flat = useColorTreatment() === 'flat'
  const raw = thread.result ? resultToString(thread.result.content) : ''
  const isStatus = name === 'task_status'
  const isResultError = thread.result?.is_error === true

  const parsed = useMemo(() => parseOpenCodeTaskResult(raw), [raw])
  // The sync task tool result omits the state line — if we got a result and it
  // isn't an error, treat it as completed.
  const inferredState: OpenCodeTaskParsed['state'] = parsed.state ?? (parsed.isErrorBody || isResultError ? 'error' : thread.result ? 'completed' : 'running')

  // task_status takes task_id in input; the regular `task` tool returns it in
  // the result body. Either path lands us on the child sessionId.
  const taskId = parsed.taskId ?? input.task_id ?? null
  const shortTaskId = taskId ? taskId.slice(-8) : null
  const description = (input.description ?? '').trim() || (isStatus ? 'task status' : 'subagent task')
  const stateColor = inferredState ? OPENCODE_TASK_STATE_COLOR[inferredState] : 'var(--text-3)'
  const stateLabel = inferredState ?? '…'
  const isBackground = input.background === true || (isStatus && inferredState === 'running')

  const canViewTranscript = !!taskId && !!sessionId

  const loadTranscript = async () => {
    if (transcriptMessages || !taskId || !sessionId) return
    setTranscriptLoading(true)
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(sessionId)}/subagents/${encodeURIComponent(taskId)}/messages?${new URLSearchParams({ provider: 'opencode', ...(transcriptOwner?.providerInstanceId ? { providerInstanceId: transcriptOwner.providerInstanceId } : {}) })}`,
      )
      const data = await readJsonResponse<{ messages?: SubagentMessage[] }>(res)
      setTranscriptMessages(data.messages ?? [])
    } catch {
      setTranscriptMessages([])
    } finally {
      setTranscriptLoading(false)
    }
  }

  const handleTranscriptToggle = () => {
    const next = !transcriptOpen
    setTranscriptOpen(next)
    if (next) void loadTranscript()
  }

  const headerLabel = isStatus ? (isBackground ? 'TASK_STATUS ⟳' : 'TASK_STATUS') : isBackground ? 'TASK ⟳' : 'TASK'

  const transcriptStats = useMemo(() => {
    if (!transcriptMessages) return null
    let inputTokens = 0
    let outputTokens = 0
    for (const msg of transcriptMessages) {
      const usage = msg.message.usage
      if (usage) {
        inputTokens += usage.input_tokens ?? 0
        outputTokens += usage.output_tokens ?? 0
      }
    }
    return { inputTokens, outputTokens }
  }, [transcriptMessages])

  const turnDurations = useMemo(() => {
    if (!transcriptMessages) return null
    return computeTurnDurationsMs(
      transcriptMessages.map((m) => ({
        role: m.message.role,
        uuid: m.uuid,
        timestamp: m.timestamp,
      })),
    )
  }, [transcriptMessages])

  const openChildSession = taskId ? () => onOpenSession?.({ sessionId: taskId, provider: 'opencode' }) : undefined

  return (
    <div style={{ border: '1px solid var(--border)', borderLeft: `2px solid ${c}`, borderRadius: 6, overflow: 'hidden', fontSize: 13, marginTop: 4 }}>
      <div
        onClick={() => (parsed.bodyText ? setOpen((v) => !v) : undefined)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 14px',
          background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
          cursor: parsed.bodyText ? 'pointer' : 'default',
          userSelect: 'none',
          transition: 'background 0.15s ease',
        }}
      >
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
          {headerLabel}
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            color: 'var(--text-2)',
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: 11,
          }}
        >
          {description}
        </span>
        {input.subagent_type && (
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              color: 'var(--text-3)',
              border: '1px solid var(--border)',
              borderRadius: 3,
              padding: '1px 5px',
              flexShrink: 0,
            }}
          >
            @{input.subagent_type}
          </span>
        )}
        {shortTaskId && (
          <span title={taskId ?? undefined} style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)', flexShrink: 0 }}>
            #{shortTaskId}
          </span>
        )}
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: stateColor, flexShrink: 0 }}>{stateLabel}</span>
        {parsed.bodyText && <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>}
      </div>

      {canViewTranscript && (
        <div style={{ borderTop: '1px solid var(--border)', background: 'var(--surface)' }}>
          <button
            type="button"
            className="brumby-hover-control"
            onClick={handleTranscriptToggle}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              width: '100%',
              padding: '4px 12px',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              color: transcriptOpen ? c : 'var(--text-3)',
              textAlign: 'left',
            }}
          >
            <span style={{ opacity: 0.7 }}>↪</span>
            <span>{transcriptOpen ? 'HIDE TRANSCRIPT' : 'VIEW TRANSCRIPT'}</span>
            {transcriptLoading && <span style={{ opacity: 0.5 }}>…</span>}
            {!transcriptLoading && transcriptMessages && (
              <span style={{ opacity: 0.5 }}>
                ({transcriptMessages.length} msgs
                {transcriptStats && (transcriptStats.inputTokens > 0 || transcriptStats.outputTokens > 0) && (
                  <>
                    {' '}
                    · {fmtTokens(transcriptStats.inputTokens)} ctx / {fmtTokens(transcriptStats.outputTokens)} out
                  </>
                )}
                )
              </span>
            )}
            {openChildSession && (
              <span
                role="button"
                onClick={(e) => {
                  e.stopPropagation()
                  openChildSession()
                }}
                title="Open this subagent's own session"
                style={{ marginLeft: 'auto', opacity: 0.75 }}
              >
                Open session ⤢
              </span>
            )}
          </button>
          {transcriptOpen && transcriptMessages && (
            <div style={{ borderTop: '1px solid var(--border)', maxHeight: 420, overflowY: 'auto', background: 'var(--bg)' }}>
              {transcriptMessages.length === 0 ? (
                <div style={{ padding: '10px 14px', fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)' }}>No messages</div>
              ) : (
                transcriptMessages.map((msg) => {
                  const text = extractTextContent(msg.message.content)
                  const tools = extractToolNames(msg.message.content)
                  const isAssistant = msg.message.role === 'assistant'
                  if (!text && tools.length === 0) return null
                  const rowUsage = msg.message.usage
                  const rowDurationMs = turnDurations?.get(msg.uuid)
                  return (
                    <div key={msg.uuid} style={{ borderBottom: '1px solid var(--border)', padding: '6px 14px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3, flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontFamily: "'IBM Plex Mono', monospace",
                            fontSize: 10,
                            fontWeight: 600,
                            color: isAssistant ? c : 'var(--text-3)',
                            letterSpacing: '0.06em',
                          }}
                        >
                          {isAssistant ? 'Agent' : 'You'}
                        </span>
                        {tools.length > 0 && (
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)' }}>{tools.join(', ')}</span>
                        )}
                        <span style={{ flex: 1 }} />
                        {msg.timestamp && (
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)' }}>
                            {hydrated ? formatLocalMessageTime(msg.timestamp) : formatStableMessageTime(msg.timestamp)}
                          </span>
                        )}
                        {rowDurationMs != null && rowDurationMs > 0 && (
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)' }}>
                            ⏱ {formatDurationShort(rowDurationMs)}
                          </span>
                        )}
                        {rowUsage && (
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)' }}>
                            {fmtTokens(rowUsage.input_tokens)}↑ {fmtTokens(rowUsage.output_tokens)}↓
                          </span>
                        )}
                      </div>
                      {text && (
                        <div
                          style={{
                            fontFamily: 'var(--render-font)',
                            fontSize: 12,
                            color: 'var(--text-2)',
                            lineHeight: 1.55,
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                            maxHeight: 120,
                            overflowY: 'auto',
                          }}
                        >
                          {text.length > 500 ? text.slice(0, 500) + '…' : text}
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          )}
        </div>
      )}

      {open && parsed.bodyText && (
        <div
          style={{
            padding: '10px 14px',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface)',
            fontFamily: 'var(--render-font)',
            fontSize: 13,
            color: parsed.isErrorBody ? 'var(--red)' : 'var(--text-2)',
            lineHeight: 1.65,
            maxHeight: 320,
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {parsed.bodyText}
        </div>
      )}
    </div>
  )
}

// ── Plan mode card ────────────────────────────────────────────────────────────

function PlanModeCard({ thread }: { thread: ToolThread }) {
  const isEnter = thread.toolUse.name === 'EnterPlanMode'
  const input = thread.toolUse.input as { allowedPrompts?: unknown[] }
  const color = isEnter ? 'var(--violet)' : 'var(--green)'
  const label = isEnter ? '⊞ PLAN MODE' : '✓ PLAN APPROVED'
  const sub =
    !isEnter && input.allowedPrompts?.length
      ? `${input.allowedPrompts.length} cmd${input.allowedPrompts.length !== 1 ? 's' : ''} approved`
      : isEnter
        ? 'entering'
        : 'exiting'

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0' }}>
      <div style={{ flex: 1, height: 1, background: `linear-gradient(to right, transparent, ${color}44)` }} />
      <div
        style={{
          fontFamily: "'Oxanium', monospace",
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: '0.14em',
          color,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        {label}
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontWeight: 400, fontSize: 11, color: 'var(--text-3)', letterSpacing: '0.04em' }}>{sub}</span>
      </div>
      <div style={{ flex: 1, height: 1, background: `linear-gradient(to left, transparent, ${color}44)` }} />
    </div>
  )
}

// ── Skill card ────────────────────────────────────────────────────────────────

function SkillCard({ thread }: { thread: ToolThread }) {
  const [hovered, setHovered] = useState(false)
  const input = thread.toolUse.input as { skill?: string; args?: string; name?: string }
  const skillName = input.skill ?? input.name ?? (Object.values(input)[0] as string) ?? ''
  const args = input.args ?? ''
  const c = 'var(--violet)'
  const flat = useColorTreatment() === 'flat'

  return (
    <CardShell
      color={c}
      result={thread.result}
      toolName="Skill"
      header={
        <div
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, rgba(139,128,240,${hovered ? '0.14' : '0.08'}) 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            transition: 'background 0.15s ease',
          }}
        >
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
            Skill
          </span>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)', fontSize: 13, fontWeight: 500, flexShrink: 0 }}>{skillName}</span>
          {args && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                color: 'var(--text-2)',
                fontSize: 11,
                flex: 1,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {args}
            </span>
          )}
        </div>
      }
    />
  )
}

// ── MultiEdit card ────────────────────────────────────────────────────────────

function MultiEditCard({ thread }: { thread: ToolThread }) {
  const { toolUse, result } = thread
  const flat = useColorTreatment() === 'flat'
  const input = toolUse.input as {
    file_path?: string
    edits?: { old_string?: string; new_string?: string; replace_all?: boolean }[]
  }
  const filePath = input.file_path ?? ''
  const edits = input.edits ?? []
  const largeDiff = isLargeTextList(edits.flatMap((edit) => [edit.old_string ?? '', edit.new_string ?? '']))
  const [open, setOpen] = useViewFold(true, !largeDiff)
  const [presentation, diffStyle, toggleDiffStyleOverride] = useDiffPresentation()
  const [hovered, setHovered] = useState(false)
  const c = toolColor('MultiEdit')

  const totalDelta = edits.reduce((acc, e) => {
    const oldLines = countLines(e.old_string ?? '')
    const newLines = countLines(e.new_string ?? '')
    return acc + (newLines - oldLines)
  }, 0)
  const deltaLabel = totalDelta > 0 ? `+${totalDelta}` : totalDelta < 0 ? String(totalDelta) : '±0'
  const deltaColor = totalDelta > 0 ? 'var(--green)' : totalDelta < 0 ? 'var(--red)' : 'var(--text-3)'

  return (
    <CardShell
      color={c}
      result={result}
      toolName="MultiEdit"
      header={
        <div
          onClick={() => setOpen((v) => !v)}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          className="brumby-tool-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            userSelect: 'none',
          }}
        >
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
            EDIT
          </span>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text)',
              fontSize: 13,
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {basename(filePath)}
          </span>
          <OpenFileButton path={filePath} />
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              color: 'var(--text-3)',
              flexShrink: 0,
              border: '1px solid var(--border)',
              borderRadius: 3,
              padding: '1px 5px',
            }}
          >
            {edits.length} edit{edits.length !== 1 ? 's' : ''}
          </span>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: deltaColor, flexShrink: 0 }}>{deltaLabel}</span>
          {largeDiff && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 10,
                color: 'var(--amber)',
                border: '1px solid var(--border)',
                borderRadius: 3,
                padding: '1px 5px',
                flexShrink: 0,
              }}
            >
              LARGE
            </span>
          )}
          <DiffStyleToggle diffStyle={diffStyle} onToggle={toggleDiffStyleOverride} />
          <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>
        </div>
      }
      body={
        open ? (
          <>
            <div
              style={{
                padding: '2px 12px',
                background: 'var(--surface)',
                borderTop: '1px solid var(--border)',
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 11,
                color: 'var(--text-3)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {filePath}
            </div>
            {edits.map((edit, i) => (
              <MultiEditDiffRegion
                key={i}
                index={i}
                total={edits.length}
                replaceAll={!!edit.replace_all}
                oldStr={edit.old_string ?? ''}
                newStr={edit.new_string ?? ''}
                filePath={filePath}
                presentation={presentation}
              />
            ))}
          </>
        ) : undefined
      }
    />
  )
}

function MultiEditDiffRegion({
  index,
  total,
  replaceAll,
  oldStr,
  newStr,
  filePath,
  presentation,
}: {
  index: number
  total: number
  replaceAll: boolean
  oldStr: string
  newStr: string
  filePath: string
  presentation: PierreDiffPresentation
}) {
  const diffContext = useMemo(() => buildEditDiffContext(oldStr, newStr), [oldStr, newStr])
  const sendDiffCommentToComposer = useSendDiffCommentToComposer(filePath, diffContext, 'MultiEdit tool diff')
  const comments = useDiffComments(filePath, { onSendToComposer: sendDiffCommentToComposer })
  return (
    <div>
      {total > 1 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '2px 12px',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface)',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: 'var(--text-3)',
            userSelect: 'none',
          }}
        >
          <span>
            {index + 1} / {total}
          </span>
          {replaceAll && <span style={{ color: 'var(--amber)', border: '1px solid var(--border)', borderRadius: 3, padding: '0 4px' }}>replace_all</span>}
        </div>
      )}
      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          padding: '2px 12px 0',
        }}
      >
        <DiffCommentButton
          selectedLines={comments.selectedLines}
          currentSelectionNote={comments.currentSelectionNote}
          onOpenComment={() => {
            if (!comments.selectedLines) return
            comments.onGutterUtilityClick(comments.selectedLines)
          }}
        />
      </div>
      <DiffThreadSummary count={comments.commentCount} />
      <DiffView
        oldStr={oldStr}
        newStr={newStr}
        filePath={filePath}
        presentation={presentation}
        selectedLines={comments.selectedLines}
        onSelectedLinesChange={comments.onSelectedLinesChange}
        lineAnnotations={comments.lineAnnotations}
        renderAnnotation={comments.renderAnnotation}
        onGutterUtilityClick={comments.onGutterUtilityClick}
      />
    </div>
  )
}

// ── WebSearch card ────────────────────────────────────────────────────────────

type WebSearchResult = { url?: string; title?: string; page_age?: string }

function parseWebSearchResults(raw: string): WebSearchResult[] | null {
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) return parsed as WebSearchResult[]
    if (parsed && typeof parsed === 'object') {
      const sub = (parsed as Record<string, unknown>).results ?? (parsed as Record<string, unknown>).data
      if (Array.isArray(sub)) return sub as WebSearchResult[]
    }
  } catch {
    /* not JSON */
  }
  return null
}

function WebSearchCard({ thread }: { thread: ToolThread }) {
  const [open, setOpen] = useViewFold(false)
  const [hovered, setHovered] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const input = thread.toolUse.input as { query?: string; max_uses?: number }
  const query = input.query ?? ''
  const c = 'var(--cyan)'
  const flat = useColorTreatment() === 'flat'
  const raw = thread.result ? resultToString(thread.result.content) : ''
  const isError = thread.result?.is_error ?? false
  const results = raw ? parseWebSearchResults(raw) : null
  const PREVIEW = 3

  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: `2px solid ${c}`,
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
        marginTop: 4,
      }}
    >
      {/* Header */}
      <div
        onClick={() => setOpen((v) => !v)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 14px',
          background: washBg(flat, `linear-gradient(to right, rgba(56,217,245,${hovered ? '0.14' : '0.08'}) 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
          cursor: 'pointer',
          userSelect: 'none',
          transition: 'background 0.15s ease',
        }}
      >
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
          WEBSEARCH
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            color: 'var(--text-2)',
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontSize: 11,
          }}
        >
          {query}
        </span>
        {results !== null && (
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: results.length > 0 ? 'var(--green)' : 'var(--text-3)', flexShrink: 0 }}>
            {results.length} result{results.length !== 1 ? 's' : ''}
          </span>
        )}
        {isError && <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--red)', flexShrink: 0 }}>error</span>}
        <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>
      </div>

      {/* Body */}
      {open &&
        thread.result &&
        (results !== null ? (
          <div style={{ borderTop: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {(expanded ? results : results.slice(0, PREVIEW)).map((r, i) => (
                <div
                  key={i}
                  style={{
                    padding: '8px 12px',
                    borderBottom: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    background: i % 2 === 0 ? 'var(--surface)' : 'transparent',
                  }}
                >
                  {r.title && (
                    <div style={{ fontFamily: 'var(--render-font)', fontSize: 13, fontWeight: 600, color: 'var(--text)', lineHeight: 1.4 }}>{r.title}</div>
                  )}
                  {r.url && (
                    <div
                      style={{
                        fontFamily: "'IBM Plex Mono', monospace",
                        fontSize: 11,
                        color: c,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {r.url}
                    </div>
                  )}
                  {r.page_age && <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)' }}>{r.page_age}</div>}
                </div>
              ))}
            </div>
            {results.length > PREVIEW && (
              <button type="button" className="brumby-hover-control" onClick={() => setExpanded((v) => !v)} style={EXPAND_BTN}>
                {expanded ? '▲ collapse' : `▼ ${results.length - PREVIEW} more result${results.length - PREVIEW !== 1 ? 's' : ''}`}
              </button>
            )}
          </div>
        ) : (
          <GenericResultSection raw={raw} isError={isError} />
        ))}
    </div>
  )
}

// ── WebFetch card ─────────────────────────────────────────────────────────────

function WebFetchCard({ thread }: { thread: ToolThread }) {
  const [hovered, setHovered] = useState(false)
  const input = thread.toolUse.input as { url?: string; max_content_tokens?: number }
  const url = input.url ?? ''
  const c = toolColor('WebFetch')
  const flat = useColorTreatment() === 'flat'

  let hostname = url
  try {
    hostname = new URL(url).hostname
  } catch {
    /* use full url as fallback */
  }

  return (
    <CardShell
      color={c}
      result={thread.result}
      toolName="WebFetch"
      header={
        <div
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            transition: 'background 0.15s ease',
          }}
        >
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>
            WEBFETCH
          </span>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)', fontSize: 13, fontWeight: 500, flexShrink: 0 }}>{hostname}</span>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text-3)',
              fontSize: 11,
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {url}
          </span>
        </div>
      }
    />
  )
}

// ── NotebookEdit card ─────────────────────────────────────────────────────────

function NotebookEditCard({ thread }: { thread: ToolThread }) {
  const [open, setOpen] = useViewFold(true)
  const [hovered, setHovered] = useState(false)
  const { toolUse, result } = thread
  const input = toolUse.input as {
    notebook_path?: string
    cell_number?: number
    new_source?: string
    cell_type?: string
    edit_mode?: string
  }
  const notebookPath = input.notebook_path ?? ''
  const cellNumber = input.cell_number
  const newSource = input.new_source
  const editMode = input.edit_mode ?? 'replace'
  const c = toolColor('NotebookEdit')
  const flat = useColorTreatment() === 'flat'
  const hasBody = !!newSource

  const chipColor = NOTEBOOK_EDIT_MODE_COLOR[editMode] ?? 'var(--text-3)'

  return (
    <CardShell
      color={c}
      result={result}
      toolName={toolUse.name}
      header={
        <div
          onClick={() => hasBody && setOpen((v) => !v)}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            background: washBg(flat, `linear-gradient(to right, ${c}${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
            cursor: hasBody ? 'pointer' : 'default',
            userSelect: 'none',
            transition: 'background 0.15s ease',
          }}
        >
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              color: c,
              fontWeight: 500,
              letterSpacing: '0.06em',
              flexShrink: 0,
            }}
          >
            NOTEBOOK
          </span>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text)',
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontSize: 13,
            }}
          >
            {basename(notebookPath)}
          </span>
          {cellNumber !== undefined && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 11,
                color: 'var(--text-2)',
                background: 'var(--surface-2)',
                border: '1px solid var(--border)',
                borderRadius: 3,
                padding: '1px 5px',
                flexShrink: 0,
              }}
            >
              cell {cellNumber}
            </span>
          )}
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 11,
              color: chipColor,
              background: 'var(--surface-2)',
              border: `1px solid ${chipColor}44`,
              borderRadius: 3,
              padding: '1px 5px',
              flexShrink: 0,
              letterSpacing: '0.04em',
            }}
          >
            {editMode}
          </span>
          {hasBody && <span style={{ color: 'var(--text-3)', fontSize: 11, flexShrink: 0 }}>{open ? '▲' : '▼'}</span>}
        </div>
      }
      body={
        open && hasBody ? (
          <>
            <div
              style={{
                padding: '2px 12px',
                background: 'var(--surface)',
                borderTop: '1px solid var(--border)',
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 11,
                color: 'var(--text-3)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {notebookPath}
            </div>
            <div style={{ borderTop: '1px solid var(--border)' }}>
              <CodeViewer code={newSource ?? ''} filePath={notebookPath} language={input.cell_type === 'markdown' ? 'markdown' : undefined} maxHeight={300} />
            </div>
          </>
        ) : undefined
      }
    />
  )
}

// ── Worktree card ─────────────────────────────────────────────────────────────

function WorktreeCard({ thread }: { thread: ToolThread }) {
  const isEnter = thread.toolUse.name === 'EnterWorktree'
  const input = thread.toolUse.input as { name?: string }
  const color = 'var(--cyan)'

  const label = isEnter ? '⊙ WORKTREE' : '⊙ WORKTREE EXIT'

  let sub = ''
  if (isEnter) {
    sub = input.name ?? ''
  } else {
    const raw = thread.result ? resultToString(thread.result.content) : ''
    sub = raw.split('\n')[0]?.trim() ?? ''
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0' }}>
      <div style={{ flex: 1, height: 1, background: `linear-gradient(to right, transparent, ${color}44)` }} />
      <div
        style={{
          fontFamily: "'Oxanium', monospace",
          fontSize: 11,
          fontWeight: 600,
          letterSpacing: '0.14em',
          color,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        {label}
        {sub && (
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              fontWeight: 400,
              fontSize: 11,
              color: 'var(--text-3)',
              letterSpacing: '0.04em',
            }}
          >
            {sub}
          </span>
        )}
      </div>
      <div style={{ flex: 1, height: 1, background: `linear-gradient(to left, transparent, ${color}44)` }} />
    </div>
  )
}

// ── Task card ─────────────────────────────────────────────────────────────────

// The TaskList tool reports an array (older agents) or `{ tasks: [...] }` (per
// the SDK's TaskListOutput). We keep the rendered record loose since the
// stop-tool variant (no SDK type) shares this shape.
type TaskRecord = Partial<Omit<TaskListOutput['tasks'][number], 'status'>> & { status?: string }
type TaskInput = Partial<TaskCreateInput & TaskGetInput & TaskUpdateInput & { _stopReason?: string }>
type TaskListGroupKey = 'in_progress' | 'blocked' | 'paused' | 'pending' | 'failed' | 'stopped' | 'completed' | 'other'

const TASK_ICON: Record<string, string> = {
  completed: '✓',
  in_progress: '◐',
  running: '◐',
  pending: '○',
  paused: 'Ⅱ',
  failed: '×',
  stopped: '■',
  killed: '■',
  deleted: '✗',
}
const TASK_COLOR: Record<string, string> = {
  completed: 'var(--green)',
  in_progress: 'var(--amber)',
  running: 'var(--amber)',
  pending: 'var(--text-3)',
  paused: 'var(--yellow)',
  failed: 'var(--red)',
  stopped: 'var(--text-3)',
  killed: 'var(--text-3)',
  deleted: 'var(--red)',
}
const TASK_LIST_GROUP_ORDER: TaskListGroupKey[] = ['in_progress', 'blocked', 'paused', 'pending', 'failed', 'stopped', 'completed', 'other']
const TASK_LIST_GROUP_LABEL: Record<TaskListGroupKey, string> = {
  in_progress: 'IN PROGRESS',
  blocked: 'BLOCKED',
  paused: 'PAUSED',
  pending: 'PENDING',
  failed: 'FAILED',
  stopped: 'STOPPED',
  completed: 'COMPLETED',
  other: 'OTHER',
}

function taskListGroupFor(task: TaskRecord, completedSet: Set<string>): TaskListGroupKey {
  const status = task.status ?? 'pending'
  const blockedBy = Array.isArray(task.blockedBy) ? task.blockedBy : []
  const openBlockers = blockedBy.filter((id) => !completedSet.has(id))
  if ((status === 'pending' || status === '') && openBlockers.length > 0) return 'blocked'
  if (status === 'in_progress' || status === 'running') return 'in_progress'
  if (status === 'paused') return 'paused'
  if (status === 'pending' || status === '') return 'pending'
  if (status === 'failed') return 'failed'
  if (status === 'stopped' || status === 'killed') return 'stopped'
  if (status === 'completed') return 'completed'
  return 'other'
}

function groupTaskRecords(tasks: TaskRecord[], completedSet: Set<string>): Array<{ group: TaskListGroupKey; tasks: TaskRecord[] }> {
  const grouped: Record<TaskListGroupKey, TaskRecord[]> = {
    in_progress: [],
    blocked: [],
    paused: [],
    pending: [],
    failed: [],
    stopped: [],
    completed: [],
    other: [],
  }
  for (const task of tasks) grouped[taskListGroupFor(task, completedSet)].push(task)
  return TASK_LIST_GROUP_ORDER.map((group) => ({ group, tasks: grouped[group] })).filter((entry) => entry.tasks.length > 0)
}

function TaskCard({ thread }: { thread: ToolThread }) {
  const [hovered, setHovered] = useState(false)
  const { toolUse, result } = thread
  const name = toolUse.name
  const c = 'var(--amber)'
  const flat = useColorTreatment() === 'flat'
  const input = toolUse.input as TaskInput
  const raw = result ? resultToString(result.content) : ''
  const isError = result?.is_error === true
  const activeForms = use(TaskActiveFormsContext)

  const parsed = useMemo<unknown>(() => {
    if (!raw) return null
    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  }, [raw])

  let tasks: TaskRecord[] | null = null
  if (name === 'TaskList' && parsed) {
    if (Array.isArray(parsed)) tasks = parsed as TaskRecord[]
    else if (typeof parsed === 'object' && Array.isArray((parsed as TaskListOutput).tasks)) {
      tasks = (parsed as TaskListOutput).tasks
    }
  }

  const createdId = name === 'TaskCreate' && parsed && typeof parsed === 'object' ? ((parsed as TaskCreateOutput).task?.id ?? null) : null
  const gotTask = name === 'TaskGet' && parsed && typeof parsed === 'object' ? ((parsed as TaskGetOutput).task ?? null) : null
  const updateOut = name === 'TaskUpdate' && parsed && typeof parsed === 'object' ? (parsed as TaskUpdateOutput) : null

  // TaskStop SDK input field is `task_id` (snake) for the background-process
  // tool; older agents used `taskId`. Accept either.
  const stopId = name === 'TaskStop' ? (input.taskId ?? (toolUse.input as { task_id?: string }).task_id ?? '') : ''
  const taskUpdateInput = input as Partial<TaskUpdateInput>
  const addBlocks = name === 'TaskUpdate' && Array.isArray(taskUpdateInput.addBlocks) ? taskUpdateInput.addBlocks : []
  const addBlockedBy = name === 'TaskUpdate' && Array.isArray(taskUpdateInput.addBlockedBy) ? taskUpdateInput.addBlockedBy : []
  const statusChange = updateOut?.statusChange ?? null

  const headerContent = (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 14px',
        flexWrap: 'wrap',
        background: washBg(flat, `linear-gradient(to right, rgba(245,158,11,${hovered ? '0.14' : '0.08'}) 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
        transition: 'background 0.15s ease',
      }}
    >
      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>TASK</span>
      {name === 'TaskCreate' && (
        <>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text)',
              fontSize: 13,
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}
          >
            {input.subject ?? ''}
          </span>
          {createdId && <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)', flexShrink: 0 }}>#{createdId}</span>}
        </>
      )}
      {name === 'TaskList' && (
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text-2)', fontSize: 11, flex: 1 }}>
          {tasks !== null ? `${tasks.length} task${tasks.length !== 1 ? 's' : ''}` : 'list'}
        </span>
      )}
      {(name === 'TaskGet' || name === 'TaskUpdate') && (
        <>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)', fontSize: 13, flexShrink: 0 }}>#{input.taskId ?? ''}</span>
          {name === 'TaskUpdate' && statusChange && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 11,
                color: TASK_COLOR[statusChange.to] ?? 'var(--text-3)',
                background: 'var(--surface-3)',
                border: '1px solid var(--border)',
                borderRadius: 3,
                padding: '1px 6px',
                flexShrink: 0,
              }}
            >
              {statusChange.from} → {statusChange.to}
            </span>
          )}
          {name === 'TaskUpdate' && !statusChange && input.status && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 11,
                color: TASK_COLOR[input.status] ?? 'var(--text-3)',
                background: 'var(--surface-3)',
                border: '1px solid var(--border)',
                borderRadius: 3,
                padding: '1px 6px',
                flexShrink: 0,
              }}
            >
              {input.status}
            </span>
          )}
          {name === 'TaskUpdate' && addBlockedBy.length > 0 && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 11,
                color: 'var(--text-3)',
                background: 'var(--surface-3)',
                border: '1px solid var(--border)',
                borderRadius: 3,
                padding: '1px 6px',
                flexShrink: 0,
              }}
            >
              +blocked by {addBlockedBy.map((id) => `#${id}`).join(', ')}
            </span>
          )}
          {name === 'TaskUpdate' && addBlocks.length > 0 && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 11,
                color: 'var(--text-3)',
                background: 'var(--surface-3)',
                border: '1px solid var(--border)',
                borderRadius: 3,
                padding: '1px 6px',
                flexShrink: 0,
              }}
            >
              +blocks {addBlocks.map((id) => `#${id}`).join(', ')}
            </span>
          )}
          <span style={{ flex: 1 }} />
        </>
      )}
      {name === 'TaskStop' && (
        <>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)', fontSize: 13, flexShrink: 0 }}>#{stopId}</span>
          <span style={{ flex: 1 }} />
        </>
      )}
      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)', letterSpacing: '0.04em', flexShrink: 0 }}>
        {name === 'TaskCreate'
          ? 'create'
          : name === 'TaskList'
            ? 'list'
            : name === 'TaskGet'
              ? 'get'
              : name === 'TaskUpdate'
                ? 'update'
                : name === 'TaskStop'
                  ? 'stop'
                  : name}
      </span>
    </div>
  )

  const bodyContent = (() => {
    if (name === 'TaskCreate') {
      const description = (input.description ?? '').trim()
      const activeForm = (input.activeForm ?? '').trim()
      if (!description && !activeForm) return null
      return (
        <div
          style={{ padding: '8px 14px', display: 'flex', flexDirection: 'column', gap: 4, background: 'var(--surface)', borderTop: '1px solid var(--border)' }}
        >
          {description && <div style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.45 }}>{description}</div>}
          {activeForm && <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)' }}>active: {activeForm}</div>}
        </div>
      )
    }
    if (name === 'TaskGet' && gotTask) {
      const description = (gotTask.description ?? '').trim()
      const blockedBy = Array.isArray(gotTask.blockedBy) ? gotTask.blockedBy : []
      const blocks = Array.isArray(gotTask.blocks) ? gotTask.blocks : []
      return (
        <div
          style={{ padding: '8px 14px', display: 'flex', flexDirection: 'column', gap: 6, background: 'var(--surface)', borderTop: '1px solid var(--border)' }}
        >
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 13, color: TASK_COLOR[gotTask.status] ?? 'var(--text-3)' }}>
              {TASK_ICON[gotTask.status] ?? '○'}
            </span>
            <span style={{ fontSize: 13, color: 'var(--text)', fontWeight: 500 }}>{gotTask.subject}</span>
          </div>
          {description && <div style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.45, paddingLeft: 20 }}>{description}</div>}
          {blockedBy.length > 0 && (
            <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)', paddingLeft: 20 }}>
              ↳ blocked by {blockedBy.map((id) => `#${id}`).join(', ')}
            </div>
          )}
          {blocks.length > 0 && (
            <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)', paddingLeft: 20 }}>
              ⤴ blocks {blocks.map((id) => `#${id}`).join(', ')}
            </div>
          )}
        </div>
      )
    }
    if (name === 'TaskGet' && parsed && !gotTask && !isError) {
      return (
        <div
          style={{
            padding: '8px 14px',
            fontSize: 12,
            color: 'var(--text-3)',
            fontStyle: 'italic',
            background: 'var(--surface)',
            borderTop: '1px solid var(--border)',
          }}
        >
          task not found
        </div>
      )
    }
    if (name === 'TaskUpdate' && updateOut && (updateOut.updatedFields?.length || updateOut.error)) {
      const fields = updateOut.updatedFields ?? []
      return (
        <div
          style={{ padding: '6px 14px', display: 'flex', flexDirection: 'column', gap: 3, background: 'var(--surface)', borderTop: '1px solid var(--border)' }}
        >
          {fields.length > 0 && (
            <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)' }}>changed: {fields.join(', ')}</div>
          )}
          {updateOut.error && <div style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--red)' }}>{updateOut.error}</div>}
        </div>
      )
    }
    return null
  })()

  // TaskList with parsed tasks: custom layout
  if (name === 'TaskList' && tasks !== null) {
    const completedSet = new Set(tasks.filter((t) => t.status === 'completed' && t.id).map((t) => t.id as string))
    const groupedTasks = groupTaskRecords(tasks, completedSet)
    return (
      <div style={{ border: '1px solid var(--border)', borderLeft: `2px solid ${c}`, borderRadius: 6, overflow: 'hidden', fontSize: 13, marginTop: 4 }}>
        {headerContent}
        {tasks.length > 0 && (
          <div
            style={{
              padding: '8px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              background: 'var(--surface)',
              borderTop: '1px solid var(--border)',
            }}
          >
            {groupedTasks.map(({ group, tasks: groupTasks }) => (
              <section key={group} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div
                  style={{
                    fontFamily: "'IBM Plex Mono', monospace",
                    fontSize: 10,
                    color: 'var(--text-3)',
                    letterSpacing: '0.08em',
                    lineHeight: 1.3,
                  }}
                >
                  {TASK_LIST_GROUP_LABEL[group]} · {groupTasks.length}
                </div>
                {groupTasks.map((t, i) => {
                  const st = t.status ?? 'pending'
                  const blockedBy = Array.isArray(t.blockedBy) ? t.blockedBy : []
                  const openBlockers = blockedBy.filter((id) => !completedSet.has(id))
                  const isBlocked = group === 'blocked'
                  const activeForm = (st === 'in_progress' || st === 'running') && t.id ? activeForms.get(t.id) : undefined
                  const subject = activeForm && activeForm.trim() ? activeForm.trim() : (t.subject ?? t.id ?? '—')
                  const subjectColor = st === 'completed' ? 'var(--text-3)' : isBlocked ? 'var(--text-2)' : 'var(--text)'
                  return (
                    <div key={`${group}-${t.id ?? i}`} style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                        <span
                          style={{
                            fontFamily: "'IBM Plex Mono', monospace",
                            fontSize: 13,
                            color: TASK_COLOR[st] ?? 'var(--text-3)',
                            flexShrink: 0,
                            marginTop: 1,
                            width: 12,
                            textAlign: 'center',
                          }}
                        >
                          {TASK_ICON[st] ?? '○'}
                        </span>
                        <span
                          title={blockedBy.length > 0 ? `blocked by ${blockedBy.map((id) => `#${id}`).join(', ')}` : undefined}
                          style={{
                            fontSize: 13,
                            color: subjectColor,
                            lineHeight: 1.5,
                            flex: 1,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            textDecoration: st === 'completed' ? 'line-through' : 'none',
                            fontStyle: activeForm ? 'italic' : 'normal',
                          }}
                        >
                          {subject}
                        </span>
                        {t.owner && (
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--violet)', flexShrink: 0 }}>@{t.owner}</span>
                        )}
                        {t.id && <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)', flexShrink: 0 }}>#{t.id}</span>}
                      </div>
                      {isBlocked && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 20 }}>
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, color: 'var(--text-3)', flexShrink: 0 }}>↳</span>
                          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)' }}>
                            blocked by {openBlockers.map((id) => `#${id}`).join(', ')}
                          </span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </section>
            ))}
          </div>
        )}
      </div>
    )
  }

  // All others: use CardShell
  return <CardShell color={c} result={result} toolName={name} header={headerContent} body={bodyContent} />
}

// ── Cron card ─────────────────────────────────────────────────────────────────

type CronRecord = { task_id?: string; cron_expression?: string; prompt?: string; next_run?: string }

function CronCard({ thread }: { thread: ToolThread }) {
  const [hovered, setHovered] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const { toolUse, result } = thread
  const name = toolUse.name
  const c = 'var(--t-glob)'
  const flat = useColorTreatment() === 'flat'
  const input = toolUse.input as { cron_expression?: string; prompt?: string; task_id?: string }
  const raw = result ? resultToString(result.content) : ''

  let crons: CronRecord[] | null = null
  if (name === 'CronList' && raw) {
    try {
      const p = JSON.parse(raw)
      if (Array.isArray(p)) crons = p as CronRecord[]
    } catch {
      /* not JSON */
    }
  }

  const CRON_LIMIT = 3

  const headerContent = (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 14px',
        background: washBg(flat, `linear-gradient(to right, var(--t-glob)${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
        transition: 'background 0.15s ease',
      }}
    >
      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>CRON</span>
      {name === 'CronCreate' && (
        <>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)', fontSize: 13, flexShrink: 0 }}>{input.cron_expression ?? ''}</span>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text-2)',
              fontSize: 11,
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {(input.prompt ?? '').slice(0, 80)}
          </span>
        </>
      )}
      {name === 'CronList' && (
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text-2)', fontSize: 11, flex: 1 }}>
          {crons !== null ? `${crons.length} job${crons.length !== 1 ? 's' : ''}` : 'list'}
        </span>
      )}
      {name === 'CronDelete' && (
        <>
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text)',
              fontSize: 13,
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {input.task_id ?? ''}
          </span>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--red)', letterSpacing: '0.04em', flexShrink: 0 }}>delete</span>
        </>
      )}
    </div>
  )

  // CronList with parsed jobs
  if (name === 'CronList' && crons !== null) {
    const visible = expanded ? crons : crons.slice(0, CRON_LIMIT)
    const hidden = crons.length - visible.length
    return (
      <div style={{ border: '1px solid var(--border)', borderLeft: `2px solid ${c}`, borderRadius: 6, overflow: 'hidden', fontSize: 13, marginTop: 4 }}>
        {headerContent}
        {crons.length > 0 && (
          <div style={{ background: 'var(--surface)', borderTop: '1px solid var(--border)' }}>
            {visible.map((job, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 8,
                  padding: '5px 12px',
                  borderBottom: i < visible.length - 1 ? '1px solid var(--border)' : 'none',
                }}
              >
                <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, flexShrink: 0, minWidth: 110 }}>
                  {job.cron_expression ?? '—'}
                </span>
                <span
                  style={{
                    fontFamily: 'var(--render-font)',
                    fontSize: 13,
                    color: 'var(--text-2)',
                    flex: 1,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {job.prompt ?? ''}
                </span>
              </div>
            ))}
            {(hidden > 0 || expanded) && (
              <button type="button" className="brumby-hover-control" onClick={() => setExpanded((v) => !v)} style={EXPAND_BTN}>
                {expanded ? '▲ collapse' : `▼ ${hidden} more`}
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  return <CardShell color={c} result={result} toolName={name} header={headerContent} />
}

// ── MCP card ──────────────────────────────────────────────────────────────────

type McpResource = { uri?: string; name?: string; mimeType?: string }

function McpCard({ thread }: { thread: ToolThread }) {
  const [open, setOpen] = useState(true)
  const [hovered, setHovered] = useState(false)
  const { toolUse, result } = thread
  const name = toolUse.name
  const c = 'var(--t-other)'
  const flat = useColorTreatment() === 'flat'
  const input = toolUse.input as { server?: string; uri?: string }
  const raw = result ? resultToString(result.content) : ''

  let resources: McpResource[] | null = null
  if (name === 'ListMcpResourcesTool' && raw) {
    try {
      const p = JSON.parse(raw)
      if (Array.isArray(p)) resources = p as McpResource[]
    } catch {
      /* not JSON */
    }
  }

  const serverLabel = input.server ?? 'all servers'
  const uri = input.uri ?? ''

  const header = (
    <div
      onClick={() => setOpen((v) => !v)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 14px',
        background: washBg(flat, `linear-gradient(to right, var(--t-other)${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
        cursor: 'pointer',
        userSelect: 'none',
        transition: 'background 0.15s ease',
      }}
    >
      <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>MCP</span>
      {name === 'ListMcpResourcesTool' && (
        <>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text)', fontSize: 13, flexShrink: 0 }}>{serverLabel}</span>
          {resources !== null && (
            <span
              style={{
                fontFamily: "'IBM Plex Mono', monospace",
                fontSize: 11,
                color: 'var(--green)',
                background: 'rgba(45,212,160,0.08)',
                border: '1px solid rgba(45,212,160,0.2)',
                borderRadius: 3,
                padding: '1px 6px',
                flexShrink: 0,
              }}
            >
              {resources.length} resource{resources.length !== 1 ? 's' : ''}
            </span>
          )}
        </>
      )}
      {name === 'ReadMcpResourceTool' && (
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            color: 'var(--text)',
            fontSize: 13,
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {uri.length > 72 ? '…' + uri.slice(-70) : uri}
        </span>
      )}
      <span style={{ flex: 1 }} />
      <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>
    </div>
  )

  // ListMcpResourcesTool: show resource chips when open
  if (name === 'ListMcpResourcesTool') {
    return (
      <div style={{ border: '1px solid var(--border)', borderLeft: `2px solid ${c}`, borderRadius: 6, overflow: 'hidden', fontSize: 13, marginTop: 4 }}>
        {header}
        {open && resources !== null && resources.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '8px 12px', background: 'var(--surface)', borderTop: '1px solid var(--border)' }}>
            {resources.map((r, i) => (
              <span
                key={i}
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 11,
                  color: c,
                  background: 'var(--surface-3)',
                  border: '1px solid var(--border-2)',
                  borderLeft: `2px solid ${c}`,
                  borderRadius: 4,
                  padding: '2px 8px',
                  letterSpacing: '0.02em',
                  maxWidth: 220,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={r.uri}
              >
                {r.name ?? r.uri ?? '—'}
              </span>
            ))}
          </div>
        )}
        {open && result?.is_error && <GenericResultSection raw={raw} isError />}
      </div>
    )
  }

  // ReadMcpResourceTool: use CardShell with collapse on header via body
  return <CardShell color={c} result={open ? result : null} toolName={name} header={header} />
}

// ── Dispatcher ────────────────────────────────────────────────────────────────

// A plugin's presentation of a tool call (lib/plugins/toolCards.ts): its title,
// its lines, and the call's own failure, which a plugin cannot hide. The raw
// input stays one click away.
const PLUGIN_CARD_TONE = { info: 'var(--border-2)', success: 'var(--green, #3fb950)', warning: 'var(--amber, #d29922)', error: 'var(--red, #f85149)' } as const
function PluginToolCard({ thread }: { thread: ToolThread }) {
  const card = thread.toolUse.pluginCard!
  const sessionTarget = use(ArtifactSessionContext)
  const [showRaw, setShowRaw] = useState(false)
  const failed = thread.result?.is_error === true
  return (
    <div
      data-plugin-tool-card={card.pluginId}
      style={{
        border: `1px solid ${failed ? PLUGIN_CARD_TONE.error : PLUGIN_CARD_TONE[card.tone]}`,
        borderRadius: 8,
        padding: '6px 10px',
        fontSize: 12.5,
        background: 'var(--surface)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontWeight: 600, color: 'var(--text)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {card.title}
        </span>
        <button
          type="button"
          onClick={() => {
            reportUiInteraction('toggle', thread.toolUse.name, sessionTarget)
            setShowRaw((value) => !value)
          }}
          style={{ fontSize: 11, color: 'var(--text-2)', background: 'none', border: 0, cursor: 'pointer' }}
        >
          {showRaw ? 'Hide raw data' : thread.toolUse.name}
        </button>
      </div>
      {card.blocks?.length ? (
        <PluginCardBlocks blocks={card.blocks} />
      ) : (
        card.lines.map((text, index) => (
          <div key={index} style={{ color: card.tone === 'error' ? PLUGIN_CARD_TONE.error : 'var(--text-2)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {text}
          </div>
        ))
      )}
      {failed ? <div style={{ color: PLUGIN_CARD_TONE.error }}>tool call failed</div> : null}
      {showRaw && (
        <>
          <pre style={{ marginTop: 6, fontSize: 11, maxHeight: 240, overflow: 'auto', color: 'var(--text-2)' }}>
            {JSON.stringify(thread.toolUse.input, null, 2)}
          </pre>
          {thread.result && <ToolResultSection result={thread.result} toolName={thread.toolUse.name} />}
        </>
      )}
    </div>
  )
}

/** A block a plugin's parser found in message text (lib/blockRegistry.ts), drawn from its card data. */
function PluginBlockCard({ block }: { block: PluginBlock }) {
  const { card } = block
  return (
    <div
      data-plugin-block={block.kind}
      style={{ border: `1px solid ${PLUGIN_CARD_TONE[card.tone]}`, borderRadius: 8, padding: '6px 10px', fontSize: 12.5, background: 'var(--surface)' }}
    >
      <div style={{ fontWeight: 600, color: 'var(--text)' }}>{card.title}</div>
      {card.blocks?.length ? (
        <PluginCardBlocks blocks={card.blocks} />
      ) : (
        card.lines.map((text, index) => (
          <div key={index} style={{ color: 'var(--text-2)', whiteSpace: 'pre-wrap' }}>
            {text}
          </div>
        ))
      )}
    </div>
  )
}

/** The call's own card, then — for a call a generic card draws — a draft card to judge or a way to make one. */
/** What a call did on GitHub or to git history. A running call is not read: its output is not in yet. */
function threadGithubActivities(thread: ToolThread) {
  if (thread.toolUse.pluginCard || !thread.result) return []
  const native = normalizeToolThreadForNativeCard(thread)
  return detectGithubActivities(native.toolUse.name, native.toolUse.input, resultToString(thread.result.content), !!thread.result.is_error)
}

/** A finished call that worked the Beads board. */
function threadBeadActivities(thread: ToolThread) {
  if (thread.toolUse.pluginCard || !thread.result) return []
  const native = normalizeToolThreadForNativeCard(thread)
  return detectBeadActivities(native.toolUse.name, native.toolUse.input, resultToString(thread.result.content), !!thread.result.is_error)
}

function ToolThreadCard({ thread }: { thread: ToolThread }) {
  const { pluginCardDraft } = thread.toolUse
  const github = useMemo(() => threadGithubActivities(thread), [thread])
  const beads = useMemo(() => threadBeadActivities(thread), [thread])
  return (
    <>
      {github.length ? (
        <GithubActivityCard activities={github} pending={!thread.result}>
          <ToolThreadCardBase thread={thread} />
        </GithubActivityCard>
      ) : beads.length ? (
        <BeadsActivityCard activities={beads}>
          <ToolThreadCardBase thread={thread} />
        </BeadsActivityCard>
      ) : (
        <ToolThreadCardBase thread={thread} />
      )}
      {thread.result?.tool_result_meta?.rewritten_by_plugin === true ? (
        <div style={{ fontSize: 12, color: 'var(--text-2)' }}>Result rewritten by a Claude plugin</div>
      ) : null}
      {pluginCardDraft ? <PluginDraftCard card={pluginCardDraft} /> : <DesignCardButton toolUse={thread.toolUse} hasResult={!!thread.result} />}
    </>
  )
}

// The native cards, registered like any plugin's. Names are provider tool names;
// the MCP predicate is last-resort and matches by shape, not by name.
registerToolCard(['Edit'], EditToolCard)
registerToolCard(['MultiEdit'], MultiEditCard)
registerToolCard(['FileChange'], FileChangeCard)
registerToolCard(['Write'], WriteToolCard)
registerToolCard(['Bash'], BashCard)
registerToolCard(['Read'], ReadCard)
registerToolCard(['Grep'], GrepCard)
registerToolCard(['Glob'], GlobCard)
registerToolCard(['TodoWrite'], TodoWriteCard)
registerToolCard(['Agent'], AgentCard)
registerToolCard(['task', 'task_status'], OpenCodeTaskCard)
registerToolCard(['EnterPlanMode', 'ExitPlanMode'], PlanModeCard)
registerToolCard(['Skill'], SkillCard)
registerToolCard(['AskUserQuestion'], AskUserQuestionCard)
registerToolCard(['ToolSearch'], ToolSearchCard)
registerToolCard(['WebSearch'], WebSearchCard)
registerToolCard(['WebFetch'], WebFetchCard)
registerToolCard(['NotebookEdit'], NotebookEditCard)
registerToolCard(['EnterWorktree', 'ExitWorktree'], WorktreeCard)
registerToolCard(['TaskCreate', 'TaskList', 'TaskGet', 'TaskUpdate', 'TaskStop'], TaskCard)
registerToolCard(['CronCreate', 'CronList', 'CronDelete'], CronCard)
registerToolCard(['ListMcpResourcesTool', 'ReadMcpResourceTool'], McpCard)
registerToolCard(isMcpToolName, McpToolCard)

function ToolThreadCardBase({ thread }: { thread: ToolThread }) {
  if (thread.toolUse.pluginCard) return <PluginToolCard thread={thread} />
  if (thread.toolUse.input.asyncUserInput === true && thread.toolUse.name === 'AskUserQuestion') return <AsyncQuestionCard toolUse={thread.toolUse} />
  if (thread.toolUse.mcp) return <McpToolCard thread={thread} />
  const nativeThread = normalizeToolThreadForNativeCard(thread)
  const Card = resolveToolCard(nativeThread.toolUse.name)
  if (Card) return <Card thread={nativeThread} />
  return <GenericToolCard thread={thread} />
}

type ToolResultWhy = {
  headline: string
  details: string[]
}

function explainToolResult(
  result: ToolResultBlock,
  toolName: string,
  raw: string,
  hasImage: boolean,
  readSummary: ClaudeReadFileSummary | null,
): ToolResultWhy {
  const toolLabel = toolName || 'tool'
  const resultId = result.tool_use_id ? `tool_use_id ${result.tool_use_id.slice(0, 8)}` : 'the originating tool call'
  const outputShape = hasImage ? 'image output' : raw.trim() ? `${countLines(raw)} text line${countLines(raw) === 1 ? '' : 's'}` : 'no text output'
  const toolMeta = result.tool_result_meta
  const metaDetails =
    toolMeta && Object.keys(toolMeta).length > 0
      ? [
          `Claude classified this tool result as ${
            Object.entries(toolMeta)
              .filter(([, value]) => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
              .map(([key, value]) => `${key.replace(/_/g, ' ')}: ${String(value)}`)
              .join(' · ') || 'having additional execution metadata'
          }.`,
        ]
      : []

  if (result.is_error) {
    return {
      headline: `${toolLabel} returned an error result.`,
      details: [
        `The provider paired this result with ${resultId} and marked it with is_error.`,
        raw.trim() ? 'The visible output is the error payload returned by the tool runtime.' : 'No additional error text was returned by the tool runtime.',
        ...metaDetails,
      ],
    }
  }

  if (toolName === 'Read' && readSummary) {
    return {
      headline: 'Read output was normalized into a file preview.',
      details: [
        `The result matched ${resultId} and contains ${outputShape}.`,
        `Read metadata identified ${formatClaudeReadKind(readSummary)} content, so Brumby renders it with file-oriented formatting instead of a generic log block.`,
        ...metaDetails,
      ],
    }
  }

  return {
    headline: `${toolLabel} completed successfully.`,
    details: [
      `The result matched ${resultId} and was not marked as an error.`,
      hasImage ? 'The payload includes an image content block, so Brumby renders media instead of text.' : `The payload contains ${outputShape}.`,
      ...metaDetails,
    ],
  }
}

function ToolResultWhyDisclosure({ why }: { why: ToolResultWhy }) {
  return (
    <details className="brumby-tool-result-why">
      <summary>
        <CircleHelp aria-hidden="true" />
        Why?
        <span>{why.headline}</span>
      </summary>
      <div>
        {why.details.map((detail) => (
          <p key={detail}>{detail}</p>
        ))}
      </div>
    </details>
  )
}

const EXPAND_BTN: React.CSSProperties = {
  display: 'block',
  width: '100%',
  padding: '6px 14px',
  fontFamily: "'IBM Plex Mono', monospace",
  fontSize: 12,
  color: 'var(--text-3)',
  background: 'var(--surface)',
  border: 'none',
  borderTop: '1px solid var(--border)',
  cursor: 'pointer',
  textAlign: 'left',
  letterSpacing: '0.04em',
}

function parseFileLines(text: string) {
  const lines = text.split('\n').map((line) => {
    const tab = line.indexOf('\t')
    return tab === -1 ? { num: '', code: line } : { num: line.slice(0, tab), code: line.slice(tab + 1) }
  })
  if (lines.length && lines[lines.length - 1].num === '' && lines[lines.length - 1].code === '') lines.pop()
  return lines
}

function ReadResultSection({ raw, filePath, summary }: { raw: string; filePath?: string; summary?: ClaudeReadFileSummary }) {
  const [expanded, setExpanded] = useState(false)
  const LIMIT = 25
  const displayFilePath = summary?.filePath ?? filePath
  const readMetadata = summary ? formatClaudeReadMetadata(summary) : []

  const parts = useMemo(() => splitResultParts(raw), [raw])
  const textPartLines = useMemo(() => parts.map((part) => (part.kind === 'text' ? parseFileLines(part.text) : null)), [parts])
  const processedParts = useMemo(() => {
    let budget = expanded ? Number.POSITIVE_INFINITY : LIMIT
    return parts.map((part, index) => {
      if (part.kind === 'system_reminder') return { ...part, visibleLines: [] as ReturnType<typeof parseFileLines> }
      const lines = textPartLines[index] ?? []
      const visibleLines = budget > 0 ? lines.slice(0, budget) : []
      budget = Math.max(0, budget - lines.length)
      return { ...part, visibleLines }
    })
  }, [expanded, parts, textPartLines])
  const totalLines = useMemo(() => textPartLines.reduce((count, lines) => count + (lines?.length ?? 0), 0), [textPartLines])
  const hidden = Math.max(0, totalLines - LIMIT)

  return (
    <div style={{ borderTop: '1px solid var(--border)' }}>
      {readMetadata.length > 0 && (
        <div
          style={{
            padding: '4px 12px',
            display: 'flex',
            gap: 10,
            alignItems: 'center',
            flexWrap: 'wrap',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: 'var(--text-3)',
            background: 'var(--surface)',
            borderBottom: '1px solid var(--border)',
          }}
        >
          {readMetadata.map((entry) => (
            <span key={entry} style={{ color: entry === 'token cap' ? 'var(--yellow)' : undefined }}>
              {entry === 'token cap' ? 'Partial read: token cap reached' : entry}
            </span>
          ))}
        </div>
      )}
      {processedParts.map((part, i) =>
        part.kind === 'system_reminder' ? (
          <SystemReminderCard key={i} block={{ type: 'system_reminder', content: part.content }} />
        ) : part.visibleLines.length > 0 ? (
          <div key={i}>
            <CodeViewer
              code={part.visibleLines.map((line) => line.code).join('\n')}
              filePath={displayFilePath}
              showLineNumbers={summary?.structured && summary.startLine != null ? true : shouldShowLineNumbers(part.visibleLines)}
              startingLineNumber={summary?.structured && summary.startLine != null ? summary.startLine : inferStartingLineNumber(part.visibleLines)}
              maxHeight={500}
            />
          </div>
        ) : null,
      )}
      {totalLines > LIMIT && (
        <button type="button" className="brumby-hover-control" onClick={() => setExpanded((v) => !v)} style={EXPAND_BTN}>
          {expanded ? '▲ collapse' : `▼ ${hidden} more lines`}
        </button>
      )}
    </div>
  )
}

type ResultPart = { kind: 'text'; text: string } | { kind: 'system_reminder'; content: string }

function splitResultParts(raw: string): ResultPart[] {
  const matches = [...raw.matchAll(/<system-reminder>([\s\S]*?)<\/system-reminder>/g)]
  if (matches.length === 0) return [{ kind: 'text', text: raw }]
  const parts: ResultPart[] = []
  let lastIndex = 0
  for (const match of matches) {
    const before = raw.slice(lastIndex, match.index)
    if (before.trim()) parts.push({ kind: 'text', text: before })
    const content = match[1].trim()
    if (content) parts.push({ kind: 'system_reminder', content })
    lastIndex = (match.index ?? 0) + match[0].length
  }
  const after = raw.slice(lastIndex)
  if (after.trim()) parts.push({ kind: 'text', text: after })
  return parts
}

function GenericResultSection({ raw, isError = false, note }: { raw: string; isError?: boolean; note?: string }) {
  const [expanded, setExpanded] = useState(false)
  const LIMIT = 20

  const { parts, hasReminders, partLines, totalTextLines } = useMemo(() => {
    const parts = splitResultParts(raw)
    const hasReminders = parts.some((p) => p.kind === 'system_reminder')
    const partLines = parts.map((p) => (p.kind === 'system_reminder' ? null : p.text.split('\n')))
    const totalTextLines = partLines.reduce<number>((n, lines) => n + (lines ? lines.length : 0), 0)
    return { parts, hasReminders, partLines, totalTextLines }
  }, [raw])

  // Pre-compute visible lines across text parts (system-reminder parts don't count toward limit)
  let budget = expanded ? Infinity : LIMIT
  const processedParts = parts.map((part, i) => {
    if (part.kind === 'system_reminder') return { ...part, visibleLines: [] as string[] }
    const lines = partLines[i]!
    const visibleLines = budget > 0 ? lines.slice(0, budget) : []
    budget = Math.max(0, budget - lines.length)
    return { ...part, visibleLines }
  })

  const hidden = Math.max(0, totalTextLines - LIMIT)

  return (
    <div style={{ borderTop: `1px solid ${isError ? 'rgba(240,96,96,0.25)' : 'var(--border)'}` }}>
      <div
        style={{
          padding: '3px 12px',
          fontSize: 11,
          fontFamily: "'IBM Plex Mono', monospace",
          fontWeight: 500,
          letterSpacing: '0.06em',
          color: isError ? 'var(--red)' : 'var(--green)',
          background: isError ? 'rgba(240,96,96,0.06)' : 'rgba(45,212,160,0.05)',
          display: 'flex',
          gap: 8,
        }}
      >
        <span>{isError ? '✗ ERROR' : '✓ OK'}</span>
        {note && <span style={{ fontWeight: 400, color: 'var(--text-3)' }}>{note}</span>}
      </div>

      {!hasReminders ? (
        <pre style={GENERIC_RESULT_PRE_STYLE}>{processedParts[0]?.kind === 'text' ? <AnsiText text={processedParts[0].visibleLines.join('\n')} /> : ''}</pre>
      ) : (
        processedParts.map((part, i) =>
          part.kind === 'system_reminder' ? (
            <SystemReminderCard key={i} block={{ type: 'system_reminder', content: part.content }} />
          ) : part.visibleLines.length > 0 ? (
            <pre key={i} style={GENERIC_RESULT_PRE_STYLE}>
              <AnsiText text={part.visibleLines.join('\n')} />
            </pre>
          ) : null,
        )
      )}

      {totalTextLines > LIMIT && (
        <button type="button" className="brumby-hover-control" onClick={() => setExpanded((v) => !v)} style={EXPAND_BTN}>
          {expanded ? '▲ collapse' : `▼ ${hidden} more lines`}
        </button>
      )}
    </div>
  )
}

/** A picture of the transcript, sent at the size it is shown here. The original opens in a tab of its own. */
function TranscriptPicture({ src, radius }: { src: string; radius: number }) {
  const shown = shownImageUrl(src)
  const picture = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={shown}
      alt=""
      loading="lazy"
      decoding="async"
      style={{ maxWidth: '100%', maxHeight: 480, display: 'block', borderRadius: radius, border: '1px solid var(--border)' }}
    />
  )
  return shown === src ? (
    picture
  ) : (
    <a
      href={src}
      target="_blank"
      rel="noreferrer"
      title="Open the original"
      aria-label="Open the original picture"
      style={{ display: 'inline-block', maxWidth: '100%' }}
    >
      {picture}
    </a>
  )
}

function ImageResultSection({ block }: { block: ImageBlock }) {
  let src = ''
  let mediaType = ''
  let w: number | undefined, h: number | undefined

  if (block.source?.type === 'base64') {
    src = `data:${block.source.media_type};base64,${block.source.data}`
    mediaType = block.source.media_type
  } else if (block.source?.type === 'url') {
    src = block.source.url
    mediaType = block.source.media_type
  } else if (block.file?.base64) {
    src = `data:${block.file.type};base64,${block.file.base64}`
    mediaType = block.file.type
    w = block.file.dimensions?.displayWidth ?? block.file.dimensions?.originalWidth
    h = block.file.dimensions?.displayHeight ?? block.file.dimensions?.originalHeight
  }

  if (!src) return null

  return (
    <div style={{ borderTop: '1px solid var(--border)', background: 'var(--bg)', padding: 12 }}>
      <TranscriptPicture src={src} radius={4} />
      <div style={{ marginTop: 4, fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)' }}>
        {[mediaType, w && h ? `${w} × ${h}` : null].filter(Boolean).join(' · ')}
      </div>
    </div>
  )
}

function ToolResultSection({ result, toolName, filePath }: { result: ToolResultBlock; toolName: string; filePath?: string }) {
  const imageBlock = useMemo(
    () => (Array.isArray(result.content) ? (result.content.find((b): b is ImageBlock => (b as ImageBlock).type === 'image') ?? null) : null),
    [result.content],
  )
  const readSummary = useMemo(() => (toolName === 'Read' ? extractClaudeReadFileSummary(result, filePath) : null), [filePath, result, toolName])
  const raw = useMemo(
    () => (imageBlock ? '' : toolName === 'Read' && readSummary?.content ? readSummary.content : resultToString(result.content)),
    [imageBlock, readSummary?.content, result.content, toolName],
  )
  const nonEmpty = useMemo(() => raw.split('\n').filter((l) => l.trim()), [raw])
  const why = useMemo(() => explainToolResult(result, toolName, raw, Boolean(imageBlock), readSummary), [imageBlock, raw, readSummary, result, toolName])
  const whyNode = <ToolResultWhyDisclosure why={why} />

  if (imageBlock)
    return (
      <>
        {whyNode}
        <ImageResultSection block={imageBlock} />
      </>
    )

  if (result.is_error)
    return (
      <>
        {whyNode}
        <GenericResultSection raw={readSummary?.content ?? raw} isError />
      </>
    )

  if (toolName === 'Read' && readSummary && readSummary.kind !== 'text') {
    const metadata = formatClaudeReadMetadata(readSummary).filter((entry) => entry !== 'token cap')
    return (
      <>
        {whyNode}
        <GenericResultSection raw={readSummary.content} note={metadata.length > 0 ? `· ${metadata.join(' · ')}` : undefined} />
      </>
    )
  }

  if (toolName === 'Read')
    return (
      <>
        {whyNode}
        <ReadResultSection raw={readSummary?.content ?? raw} filePath={filePath} summary={readSummary ?? undefined} />
      </>
    )

  if (nonEmpty.length === 1 && raw.length < 140) {
    return (
      <>
        {whyNode}
        <div
          style={{
            padding: '4px 12px',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: 'var(--green)',
            background: 'rgba(45,212,160,0.05)',
            borderTop: '1px solid rgba(45,212,160,0.15)',
            letterSpacing: '0.03em',
          }}
        >
          ✓ {raw.trim()}
        </div>
      </>
    )
  }

  const persistedMatch = raw.match(/<persisted-output>[\s\S]*?Preview[^\n]*:\n([\s\S]*)/)
  if (persistedMatch)
    return (
      <>
        {whyNode}
        <GenericResultSection raw={persistedMatch[1].trim()} note="· preview" />
      </>
    )

  return (
    <>
      {whyNode}
      <GenericResultSection raw={raw} />
    </>
  )
}

// ── Block renderers ───────────────────────────────────────────────────────────

type InsightPart = { kind: 'insight'; content: string } | { kind: 'text'; text: string }
type TextMediaPart = { kind: 'text'; text: string } | { kind: 'data_image'; src: string; mediaType: string }

const STANDALONE_DATA_IMAGE_RE = /^(?:\[image\]\s*)?(data:(image\/[a-zA-Z0-9.+-]+);base64,[A-Za-z0-9+/=]+)\s*$/

function splitStandaloneDataImages(text: string): TextMediaPart[] {
  const parts: TextMediaPart[] = []
  const textLines: string[] = []

  for (const line of text.split('\n')) {
    const match = line.trim().match(STANDALONE_DATA_IMAGE_RE)
    if (!match) {
      textLines.push(line)
      continue
    }

    const textBeforeImage = textLines.join('\n').trimEnd()
    if (textBeforeImage) parts.push({ kind: 'text', text: textBeforeImage })
    textLines.length = 0
    parts.push({ kind: 'data_image', src: match[1], mediaType: match[2] })
  }

  const remainingText = textLines.join('\n').trimEnd()
  if (remainingText) parts.push({ kind: 'text', text: remainingText })
  return parts.length > 0 ? parts : [{ kind: 'text', text }]
}

function splitInsights(text: string): InsightPart[] {
  const matches = [...text.matchAll(/`★ Insight[^`]*`\n([\s\S]*?)\n`[─]+`/g)]
  if (matches.length === 0) return [{ kind: 'text', text }]

  const parts: InsightPart[] = []
  let lastIndex = 0
  for (const match of matches) {
    const before = text.slice(lastIndex, match.index)
    if (before.trim()) parts.push({ kind: 'text', text: before })
    parts.push({ kind: 'insight', content: match[1].trim() })
    lastIndex = (match.index ?? 0) + match[0].length
  }
  const after = text.slice(lastIndex)
  if (after.trim()) parts.push({ kind: 'text', text: after })
  return parts
}

function InsightCard({ content }: { content: string }) {
  return (
    <div
      style={{
        border: '1px solid var(--amber)',
        borderLeft: '3px solid var(--amber)',
        borderRadius: 6,
        overflow: 'hidden',
        margin: '8px 0',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '4px 10px',
          background: 'var(--amber)14',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <span style={{ fontSize: 13, color: 'var(--amber)' }}>★</span>
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--amber)', fontWeight: 600, letterSpacing: '0.08em' }}>INSIGHT</span>
      </div>
      <div style={{ padding: '8px 14px', fontSize: 13, color: 'var(--text-2)', lineHeight: 1.65 }}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents} urlTransform={transcriptUrlTransform}>
          {content}
        </ReactMarkdown>
      </div>
    </div>
  )
}

function DataImageBlock({ src, mediaType }: { src: string; mediaType: string }) {
  return (
    <div style={{ margin: '8px 0 12px' }}>
      <TranscriptPicture src={src} radius={6} />
      <div style={{ marginTop: 4, fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)' }}>{mediaType}</div>
    </div>
  )
}

// One finished top-level block. Memoized on its own source, so a delta landing
// in the tail of a streaming answer re-renders the tail alone — react-markdown
// re-parses whatever it is handed, and handing it the whole document per delta
// makes the cost of one token grow with everything already written.
const MarkdownBlockView = memo(function MarkdownBlockView({ raw }: { raw: string }) {
  const remarkPlugins = useTranscriptRemarkPlugins()
  return (
    <ReactMarkdown remarkPlugins={remarkPlugins} components={mdComponents} urlTransform={transcriptUrlTransform}>
      {raw}
    </ReactMarkdown>
  )
})

function MarkdownBody({ text }: { text: string }) {
  const [project] = useState(createMarkdownProjector)
  const blocks = useMemo(() => project(text), [project, text])
  return (
    <div className="brumby-message-prose" style={{ fontSize: 15, wordBreak: 'break-word', lineHeight: 1.75 }}>
      {blocks.map((block, i) => (
        // Keyed by position: a block's index is stable while it is being
        // written, and its content is the memo's own input. Keying by content
        // would remount the tail on every delta, which is the work this exists
        // to avoid.
        <MarkdownBlockView key={i} raw={block.raw} />
      ))}
    </div>
  )
}

function RenderMarkdownText({ text }: { text: string }) {
  const parts = useMemo(() => splitInsights(text), [text])
  if (parts.length === 1 && parts[0].kind === 'text') {
    return <MarkdownBody text={text} />
  }
  return <>{parts.map((part, i) => (part.kind === 'insight' ? <InsightCard key={i} content={part.content} /> : <MarkdownBody key={i} text={part.text} />))}</>
}

function RenderText({ block }: { block: TextBlock }) {
  const parts = useMemo(() => splitStandaloneDataImages(block.text), [block.text])
  const context = useMemo(() => readComposerContext(block.text), [block.text])
  if (context.records.length || contextReferences(context.text).length) return <ContextMessage text={context.text} records={context.records} />
  return (
    <>
      {parts.map((part, i) =>
        part.kind === 'data_image' ? <DataImageBlock key={i} src={part.src} mediaType={part.mediaType} /> : <RenderMarkdownText key={i} text={part.text} />,
      )}
    </>
  )
}

function RenderThinking({ block }: { block: ThinkingBlock }) {
  const viewStyle = useWebViewStyle()
  const [open, setOpen] = useState(false)
  if (viewStyle.compactTools && !block.reasoning) {
    if (!block.thinking.trim()) return null
    return (
      <details className="brumby-compact-thought">
        <summary>Thinking</summary>
        <MarkdownBody text={block.thinking} />
      </details>
    )
  }
  if (viewStyle.thinking === 'duration') {
    return (
      <div className="brumby-thinking">
        <button className="brumby-duration-preview" type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          ○ {block.reasoning ? <ReasoningStatus block={block} /> : 'Thought'}
          {!open && block.thinking.trim() ? ` (${block.thinking.trim()})` : ''}
        </button>
        {open && <MarkdownBody text={[block.thinking, block.reasoningText].filter(Boolean).join('\n\n')} />}
      </div>
    )
  }
  if (!hasReasoningContent(block)) return null
  // A wrapper the shown view can hide or restyle (app/view-style.css).
  return <div className="brumby-thinking">{block.reasoning ? <ThinkingSummary block={block} /> : <LegacyThinking block={block} />}</div>
}

function LegacyThinking({ block }: { block: ThinkingBlock }) {
  const [open, setOpen] = useState(false)
  const [hovered, setHovered] = useState(false)
  const flat = useColorTreatment() === 'flat'
  const text = block.thinking
  const firstLine = text.split('\n')[0].slice(0, 110)
  const teaser = firstLine.length < text.length ? firstLine + '…' : firstLine
  const words = text.split(/\s+/).length

  return (
    <div
      style={{
        border: '1px solid rgba(139,128,240,0.2)',
        borderLeft: '2px solid var(--violet)',
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
      }}
    >
      <div
        onClick={() => setOpen((v) => !v)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 8,
          padding: '7px 12px',
          background: washBg(
            flat,
            hovered
              ? 'linear-gradient(to right, rgba(139,128,240,0.14), rgba(139,128,240,0.04))'
              : 'linear-gradient(to right, var(--violet-glow), transparent)',
          ),
          cursor: 'pointer',
          userSelect: 'none',
          transition: 'background 0.15s ease',
        }}
      >
        <span
          style={{
            fontSize: 11,
            color: 'var(--violet)',
            fontWeight: 600,
            flexShrink: 0,
            marginTop: 2,
            background: 'rgba(139,128,240,0.1)',
            border: '1px solid rgba(139,128,240,0.22)',
            borderRadius: 3,
            padding: '1px 5px',
          }}
        >
          Thinking
        </span>
        {!open && (
          <span
            style={{
              fontFamily: 'var(--render-font)',
              color: 'var(--text-2)',
              fontSize: 13,
              fontStyle: 'italic',
              flex: 1,
              lineHeight: 1.45,
            }}
          >
            {teaser}
          </span>
        )}
        {open && <span style={{ flex: 1 }} />}
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            color: 'var(--text-3)',
            fontSize: 11,
            flexShrink: 0,
            marginLeft: 'auto',
          }}
        >
          {words.toLocaleString()} words
        </span>
        <span style={{ color: 'var(--text-3)', fontSize: 11, flexShrink: 0 }}>{open ? '▲' : '▼'}</span>
      </div>
      {open && (
        <div
          style={{
            padding: '12px 14px',
            background: washBg(flat, 'linear-gradient(180deg, rgba(139,128,240,0.04) 0%, var(--surface) 40px)'),
            borderTop: '1px solid rgba(139,128,240,0.15)',
            maxHeight: 420,
            overflowY: 'auto',
          }}
        >
          <p
            style={{
              fontFamily: 'var(--render-font)',
              fontSize: 14,
              color: 'rgba(180,170,255,0.75)',
              lineHeight: 1.75,
              fontStyle: 'italic',
              whiteSpace: 'pre-wrap',
              margin: 0,
            }}
          >
            {text}
          </p>
        </div>
      )}
    </div>
  )
}

// ── System reminder card ──────────────────────────────────────────────────────

// The Coordinator's standing brief: the same instructions at the top of every
// delivered turn. Named and folded, so a coordinated turn opens with what was
// asked rather than with a screen of protocol.
function CoordinatorBriefCard({ block }: { block: CoordinatorBriefBlock }) {
  const [open, setOpen] = useState(false)
  const who = block.role === 'lead' ? 'lead' : `${block.agentName ?? 'agent'} · ${block.role}`
  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: '2px solid var(--text-3)',
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
        marginTop: 4,
        opacity: 0.8,
      }}
    >
      <div
        onClick={() => setOpen((v) => !v)}
        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 10px', background: 'var(--surface)', cursor: 'pointer', userSelect: 'none' }}
      >
        <span
          style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)', fontWeight: 500, letterSpacing: '0.08em', flexShrink: 0 }}
        >
          COORDINATOR
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            color: 'var(--text-3)',
            fontSize: 11,
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {who}
          {block.runId ? ` · run ${block.runId}` : ''} · standing instructions
        </span>
        <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>
      </div>
      {open && (
        <pre
          style={{
            margin: 0,
            padding: '8px 12px',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface)',
            color: 'var(--text-2)',
            fontSize: 12,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {block.text}
        </pre>
      )}
    </div>
  )
}

// Teammates' mail, as who said what. The message id and the routing header it
// arrives under stay out of the way; reply-required and urgent are the two
// things about a message that oblige the reader, so they are the two shown.
function CoordinatorMailCard({ block }: { block: CoordinatorMailBlock }) {
  const mono = "'IBM Plex Mono', monospace"
  if (block.messages.length === 0) {
    return <div style={{ fontFamily: mono, fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>COORDINATOR · no new mail</div>
  }
  return (
    <div style={{ border: '1px solid var(--border)', borderLeft: '2px solid var(--violet)', borderRadius: 6, overflow: 'hidden', fontSize: 13, marginTop: 4 }}>
      <div style={{ padding: '4px 10px', background: 'var(--surface)', fontFamily: mono, fontSize: 11, color: 'var(--text-3)', letterSpacing: '0.08em' }}>
        TEAM MAIL · {block.messages.length}
      </div>
      {block.notes.map((note, index) => (
        <div key={`note-${index}`} style={{ padding: '4px 12px', borderTop: '1px solid var(--border)', color: 'var(--text-3)', fontSize: 12 }}>
          {note}
        </div>
      ))}
      {block.messages.map((message) => {
        const status = message.kind === 'status'
        return (
          <div
            key={message.id}
            title={`message ${message.id}`}
            style={{ padding: status ? '4px 12px' : '8px 12px', borderTop: '1px solid var(--border)', background: 'var(--surface)' }}
          >
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontFamily: mono, fontSize: 11 }}>
              <span style={{ color: 'var(--violet)', fontWeight: 600 }}>{message.from}</span>
              <span style={{ color: 'var(--text-3)' }}>{message.kind}</span>
              {message.replyRequired && <span style={{ color: 'var(--amber)' }}>reply required</span>}
              {message.urgent && <span style={{ color: 'var(--red)' }}>urgent</span>}
              {status && (
                <span
                  style={{ color: 'var(--text-2)', fontFamily: 'inherit', fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {message.body}
                </span>
              )}
            </div>
            {!status && message.body && (
              <div style={{ marginTop: 4, color: 'var(--text)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{message.body}</div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function SystemReminderCard({ block }: { block: SystemReminderBlock }) {
  const [open, setOpen] = useState(false)
  const [hovered, setHovered] = useState(false)
  const c = 'var(--text-3)'

  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: `2px solid ${c}`,
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
        marginTop: 4,
        opacity: 0.7,
      }}
    >
      <div
        onClick={() => setOpen((v) => !v)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '4px 10px',
          background: hovered ? 'var(--surface-2)' : 'var(--surface)',
          cursor: 'pointer',
          userSelect: 'none',
          transition: 'background 0.12s ease',
        }}
      >
        <span
          style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-3)', fontWeight: 500, letterSpacing: '0.08em', flexShrink: 0 }}
        >
          SYSTEM
        </span>
        {!open && (
          <span
            style={{
              fontFamily: "'IBM Plex Mono', monospace",
              color: 'var(--text-3)',
              fontSize: 11,
              flex: 1,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {block.content.split('\n')[0]}
          </span>
        )}
        {open && <span style={{ flex: 1 }} />}
        <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>
      </div>
      {open && (
        <pre
          style={{
            margin: 0,
            padding: '8px 12px',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface)',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 13,
            lineHeight: 1.6,
            color: 'var(--text-3)',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            maxHeight: 300,
            overflowY: 'auto',
          }}
        >
          {block.content}
        </pre>
      )}
    </div>
  )
}

// ── Task notification card ────────────────────────────────────────────────────

function TaskNotificationCard({ block }: { block: TaskNotificationBlock }) {
  const [open, setOpen] = useState(false)
  const [hovered, setHovered] = useState(false)
  const c = 'var(--violet)'
  const flat = useColorTreatment() === 'flat'
  const { summary, result, usage, status } = block
  const hasResult = result.trim().length > 0

  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: `2px solid ${c}`,
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
        marginTop: 4,
      }}
    >
      {/* Header */}
      <div
        onClick={() => hasResult && setOpen((v) => !v)}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 14px',
          background: washBg(flat, `linear-gradient(to right, var(--violet)${hovered ? '22' : '14'} 0%, var(--surface) ${hovered ? '65%' : '50%'})`),
          cursor: hasResult ? 'pointer' : 'default',
          userSelect: 'none',
          transition: 'background 0.15s ease',
        }}
      >
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: c, fontWeight: 500, letterSpacing: '0.01em', flexShrink: 0 }}>TASK</span>
        <span
          style={{
            fontFamily: 'var(--render-font)',
            color: 'var(--text)',
            fontSize: 13,
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {summary}
        </span>
        <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--green)', flexShrink: 0 }}>{status}</span>
        {hasResult && <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{open ? '▲' : '▼'}</span>}
      </div>

      {/* Stats row */}
      {(usage.totalTokens != null || usage.toolUses != null || usage.durationMs != null) && (
        <div
          style={{
            display: 'flex',
            gap: 16,
            padding: '3px 12px',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface)',
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: 'var(--text-3)',
          }}
        >
          {usage.totalTokens != null && <span>⬡ {usage.totalTokens.toLocaleString()} tok</span>}
          {usage.toolUses != null && <span>⚙ {usage.toolUses} tools</span>}
          {usage.durationMs != null && <span>⏱ {(usage.durationMs / 1000).toFixed(1)}s</span>}
        </div>
      )}

      {/* Result body */}
      {open && hasResult && (
        <div
          style={{
            padding: '10px 14px',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface)',
            color: 'var(--text-2)',
            fontSize: 13,
            lineHeight: 1.6,
            whiteSpace: 'pre-wrap',
            fontFamily: "'IBM Plex Mono', monospace",
            maxHeight: 400,
            overflowY: 'auto',
          }}
        >
          {result}
        </div>
      )}
    </div>
  )
}

// ── Slash command card ────────────────────────────────────────────────────────

function SlashCommandCard({ block }: { block: SlashCommandBlock }) {
  const c = 'var(--cyan)'
  const flat = useColorTreatment() === 'flat'
  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: `2px solid ${c}`,
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
        marginTop: 4,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '7px 14px',
          background: washBg(flat, 'linear-gradient(to right, rgba(34,211,238,0.10), var(--surface))'),
        }}
      >
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: c,
            fontWeight: 600,
            letterSpacing: '0.08em',
            flexShrink: 0,
            background: 'rgba(34,211,238,0.10)',
            border: '1px solid rgba(34,211,238,0.22)',
            borderRadius: 3,
            padding: '1px 6px',
          }}
        >
          CMD
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 13,
            color: c,
            fontWeight: 600,
            flexShrink: 0,
          }}
        >
          {block.command}
        </span>
        {block.args && (
          <span
            style={{
              fontFamily: 'var(--render-font)',
              fontSize: 13,
              color: 'var(--text-2)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {block.args}
          </span>
        )}
      </div>
    </div>
  )
}

// ── Local command stdout card ─────────────────────────────────────────────────

function LocalCommandStdoutCard({ block }: { block: LocalCommandStdoutBlock }) {
  const c = 'var(--text-3)'
  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: `2px solid ${c}`,
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
        marginTop: 4,
        opacity: 0.85,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '4px 10px',
          background: 'var(--surface)',
        }}
      >
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 11,
            color: 'var(--text-3)',
            fontWeight: 500,
            letterSpacing: '0.08em',
            flexShrink: 0,
          }}
        >
          STDOUT
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 13,
            color: 'var(--text-2)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          <AnsiText text={block.stdout} />
        </span>
      </div>
    </div>
  )
}

// ── Bash-mode cards (input-box `!command` + its output) ──────────────────────

function BashInputCard({ block }: { block: BashInputBlock }) {
  const c = 'var(--t-bash, var(--green))'
  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: `2px solid ${c}`,
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 13,
        marginTop: 4,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '7px 14px',
          background: 'var(--surface)',
        }}
      >
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 13,
            color: c,
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          !
        </span>
        <span
          style={{
            fontFamily: "'IBM Plex Mono', monospace",
            fontSize: 13,
            color: 'var(--text-1)',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {block.command}
        </span>
      </div>
    </div>
  )
}

function BashOutputCard({ block }: { block: BashOutputBlock }) {
  const c = 'var(--text-3)'
  const hasStdout = block.stdout.length > 0
  const hasStderr = block.stderr.length > 0
  return (
    <div
      style={{
        border: '1px solid var(--border)',
        borderLeft: `2px solid ${c}`,
        borderRadius: 6,
        overflow: 'hidden',
        fontSize: 12.5,
        marginTop: 4,
        opacity: 0.9,
      }}
    >
      <div style={{ padding: '6px 12px', background: 'var(--surface)' }}>
        {!hasStdout && !hasStderr && <span style={{ fontFamily: "'IBM Plex Mono', monospace", color: 'var(--text-3)', fontStyle: 'italic' }}>(no output)</span>}
        {hasStdout && (
          <pre
            style={{
              margin: 0,
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 12.5,
              color: 'var(--text-2)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              maxHeight: 320,
              overflowY: 'auto',
            }}
          >
            <AnsiText text={block.stdout} />
          </pre>
        )}
        {hasStderr && (
          <pre
            style={{
              margin: hasStdout ? '6px 0 0' : 0,
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: 12.5,
              color: 'var(--red, #f87171)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              maxHeight: 320,
              overflowY: 'auto',
            }}
          >
            <AnsiText text={block.stderr} />
          </pre>
        )}
      </div>
    </div>
  )
}

function renderBlock(block: ThreadedBlock, i: number): React.ReactNode {
  if (block.type === 'tool_thread')
    return (
      <div key={i} className="brumby-tool-thread">
        {renderPlainBlock(block, i)}
      </div>
    )
  return renderPlainBlock(block, i)
}

function renderPlainBlock(block: ThreadedBlock, i: number): React.ReactNode {
  if (block.type === 'tool_thread') return <ToolThreadCard key={i} thread={block} />
  if (block.type === 'text') return <RenderText key={i} block={block} />
  if (block.type === 'thinking') return <RenderThinking key={i} block={block} />
  if (block.type === 'image') return <ImageResultSection key={i} block={block as ImageBlock} />
  if (block.type === 'task_notification') return <TaskNotificationCard key={i} block={block as TaskNotificationBlock} />
  if (block.type === 'system_reminder') return <SystemReminderCard key={i} block={block as SystemReminderBlock} />
  if (block.type === 'claude_system') return <ClaudeSystemCard key={i} block={block as ClaudeSystemBlock} />
  if (block.type === 'slash_command') return <SlashCommandCard key={i} block={block as SlashCommandBlock} />
  if (block.type === 'local_command_stdout') return <LocalCommandStdoutCard key={i} block={block as LocalCommandStdoutBlock} />
  if (block.type === 'bash_input') return <BashInputCard key={i} block={block as BashInputBlock} />
  if (block.type === 'bash_output') return <BashOutputCard key={i} block={block as BashOutputBlock} />
  if (block.type === 'plugin_block') return <PluginBlockCard key={i} block={block} />
  if (block.type === 'coordinator_brief') return <CoordinatorBriefCard key={i} block={block} />
  if (block.type === 'coordinator_mail') return <CoordinatorMailCard key={i} block={block} />
  return null
}

// ── Token usage formatting ────────────────────────────────────────────────────

// The SDK sends the host's own CLAUDE_CODE_RESUME_REASON when it set one, and
// the literal 'interrupted_turn' when it did not — so the set is open-ended and
// this formats rather than switches. A host reason the badge has never seen still
// reads as a reason rather than falling through to a generic label.
function formatResumeReason(reason: string): string {
  if (reason === 'interrupted_turn') return 'RE-RUN'
  return `RE-RUN · ${reason.replace(/_/g, ' ').toUpperCase()}`
}

function agentsDensitySpacing(dc: DensityConfig) {
  const isDense = dc.msgGap <= 12
  const isComfortable = dc.msgGap >= 52
  return {
    cardMargin: Math.max(8, Math.round(dc.msgGap * 0.35)),
    cardPaddingY: Math.max(7, Math.round(dc.labelGap + dc.blockGap * 0.25)),
    cardPaddingX: Math.max(12, dc.dotGap),
    toolCardPaddingY: Math.max(5, dc.blockGap),
    toolCardPaddingX: Math.max(8, Math.round(dc.dotGap * 0.65)),
    headerGap: Math.max(6, Math.round(dc.labelGap * 0.8)),
    headerMargin: dc.labelGap,
    headerLabelFontSize: isDense ? 11 : isComfortable ? 13 : 12,
    headerMetaFontSize: isDense ? 11 : 12,
    bodyGap: dc.blockGap,
    bodyFontSize: isDense ? 13 : isComfortable ? 15 : 14,
    bodyLineHeight: isDense ? 1.5 : isComfortable ? 1.75 : 1.62,
    toolGap: Math.max(1, Math.round(dc.blockGap / 3)),
    toolMarginTop: Math.max(6, Math.round(dc.msgGap * 0.33)),
    toolRowGap: Math.max(4, Math.round(dc.labelGap * 0.6)),
    toolRowPaddingY: Math.max(4, Math.round(dc.blockGap * 0.75)),
    toolRowPaddingX: Math.max(8, Math.round(dc.dotGap * 0.55)),
    toolDetailPaddingY: Math.max(4, Math.round(dc.blockGap * 0.75)),
    toolDetailPaddingX: Math.max(7, Math.round(dc.dotGap * 0.45)),
    toolNameFontSize: isDense ? 10 : isComfortable ? 12 : 11,
    toolSummaryFontSize: isDense ? 11 : isComfortable ? 13 : 12,
    toolBadgeFontSize: isDense ? 9 : 10,
    badgePadding: isDense ? '1px 5px' : isComfortable ? '2px 8px' : '2px 7px',
  }
}

// A changed folding preference updates mounted rows in live preview.
// Subsequent streaming updates leave manual opens and closes alone.
function useViewFold(diff: boolean, nativeOpen = false) {
  const mode = use(ViewModeContext)
  const { foldDefault = mode === 'full' ? 'expand-all' : 'default' } = useWebViewStyle()
  const initial = nativeOpen || foldDefault === 'expand-all' || foldDefault === 'tools-open' || (diff && foldDefault === 'diffs-open')
  const [policy, setPolicy] = useState(foldDefault)
  const [open, setOpen] = useState(initial)
  if (policy !== foldDefault) {
    setPolicy(foldDefault)
    setOpen(initial)
  }
  return [open, setOpen] as const
}

function AgentsToolRow({ thread }: { thread: ToolThread }) {
  const [open, setOpen] = useViewFold(isStreamFileUpdateThread(thread))
  const dc = use(MessageDensityContext)
  const spacing = agentsDensitySpacing(dc)
  const name = thread.toolUse.name
  const color = toolColor(name)
  const metaBadges = agentsToolMetaBadges(thread)
  return (
    <div
      style={{
        borderLeft: `2px solid ${color}`,
        background: `color-mix(in srgb, ${color} 8%, transparent)`,
        borderRadius: '0 4px 4px 0',
        margin: 0,
      }}
    >
      <button
        type="button"
        className="brumby-hover-control"
        onClick={() => setOpen((value) => !value)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: spacing.toolRowGap,
          minWidth: 0,
          padding: `${spacing.toolRowPaddingY}px ${spacing.toolRowPaddingX}px`,
          border: 0,
          borderRadius: 0,
          background: 'transparent',
          color: 'var(--text-2)',
          cursor: 'pointer',
          textAlign: 'left',
          fontFamily: "'IBM Plex Mono', monospace",
          userSelect: 'text',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            color: 'var(--text-3)',
            transform: open ? 'rotate(90deg)' : undefined,
            transition: 'transform 150ms ease',
            flexShrink: 0,
          }}
        >
          ›
        </span>
        <span style={{ color, fontSize: spacing.toolNameFontSize, fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0 }}>{name}</span>
        <span
          style={{
            color: 'var(--text-3)',
            fontSize: spacing.toolSummaryFontSize,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            minWidth: 0,
          }}
        >
          {threadGithubActivities(thread).map(describeGithubActivity).join('; ') || summarizeAgentsTool(thread)}
        </span>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {metaBadges.map((badge) => (
            <span
              style={{
                color: badge === 'error' || /^exit\s+(?!0$)/.test(badge) ? 'var(--red)' : 'var(--text-3)',
                background: 'color-mix(in srgb, var(--text) 5%, transparent)',
                border: '1px solid color-mix(in srgb, var(--text) 7%, transparent)',
                borderRadius: 4,
                padding: spacing.badgePadding,
                fontSize: spacing.toolBadgeFontSize,
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
              key={badge}
            >
              {badge}
            </span>
          ))}
        </span>
      </button>
      {open && (
        <div
          style={{
            borderTop: '1px solid var(--border)',
            background: 'color-mix(in srgb, var(--bg) 78%, transparent)',
            padding: `${spacing.toolDetailPaddingY}px ${spacing.toolDetailPaddingX}px ${spacing.toolDetailPaddingY + 2}px`,
          }}
        >
          <ToolThreadCard thread={thread} />
        </div>
      )}
    </div>
  )
}

function streamDensitySpacing(dc: DensityConfig) {
  const isDense = dc.msgGap <= 12
  const isComfortable = dc.msgGap >= 52
  return {
    userMarginBottom: isDense ? 8 : isComfortable ? 24 : 14,
    otherMarginBottom: isDense ? 1 : isComfortable ? 6 : 2,
    userPaddingY: isDense ? 4 : isComfortable ? 10 : 6,
    otherPaddingY: isDense ? 1 : isComfortable ? 5 : 2,
    paddingX: isComfortable ? 10 : 8,
    blockGap: isDense ? 1 : isComfortable ? 5 : 2,
    toolListMarginTop: isDense ? 2 : isComfortable ? 8 : 4,
    toolRowPaddingY: isDense ? 2 : isComfortable ? 6 : 3,
  }
}

type StreamTreePosition = 'branch' | 'last'

function StreamToolRow({
  thread,
  treePosition,
  compactActivity = false,
}: {
  thread: ToolThread
  treePosition?: StreamTreePosition
  compactActivity?: boolean
}) {
  const [open, setOpen] = useViewFold(isStreamFileUpdateThread(thread))
  const viewStyle = useWebViewStyle()
  const spacing = streamDensitySpacing(use(MessageDensityContext))
  const name = canonicalToolName(thread.toolUse.name)
  const status = streamToolStatus(thread)
  const color = toolColor(name)
  const github = useMemo(() => threadGithubActivities(thread), [thread])
  const label = github.length ? 'GitHub' : name === 'Bash' ? 'Ran' : name
  const rawSummary = summarizeAgentsTool(thread)
  const summary = github.length ? github.map(describeGithubActivity).join('; ') : name === 'Bash' ? rawSummary.replace(/^\$\s*/, '') : rawSummary
  const outputSummary = compactActivity ? streamToolOutputSummary(thread) : null
  if (open) {
    return (
      <div className="brumby-stream-expanded-tool">
        <button type="button" className="brumby-stream-collapse brumby-hover-control" onClick={() => setOpen(false)}>
          ‹ collapse details
        </button>
        <ToolThreadCard thread={thread} />
      </div>
    )
  }
  if (viewStyle.toolRows === 'tree-previews' && !treePosition) {
    const isBash = name === 'Bash'
    const heading = isBash ? (thread.result ? 'Ran 1 command' : 'Running 1 command') : `${label} 1 call`
    const dotColor = status.rank >= 2 ? status.color : viewStyle.markerColor === 'cyan' ? 'var(--cyan)' : status.color
    return (
      <div>
        <button
          type="button"
          className="brumby-stream-tool-row brumby-hover-control"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          style={{
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 2,
            minWidth: 0,
            padding: `${spacing.toolRowPaddingY}px ${spacing.paddingX}px`,
            border: 0,
            borderRadius: 4,
            background: 'transparent',
            color: 'var(--text-2)',
            cursor: 'pointer',
            textAlign: 'left',
            fontFamily: "'IBM Plex Mono', monospace",
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 7 }}>
            <span style={{ color: dotColor }}>•</span>
            <strong style={{ color: 'var(--text)', fontWeight: 600 }}>{heading}</strong>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6, paddingLeft: 12, color: 'var(--text-3)', fontSize: 12 }}>
            <span aria-hidden="true">└</span>
            <span style={{ color: 'var(--text-2)' }}>{summary || label}</span>
            <span style={{ color: 'var(--text-3)' }}>(click to expand)</span>
          </span>
        </button>
      </div>
    )
  }
  return (
    <div>
      <button
        type="button"
        data-status={status.marker}
        className={`brumby-stream-tool-row brumby-hover-control${treePosition ? ` brumby-stream-tool-row--nested brumby-stream-tool-row--${treePosition}` : ''}`}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'baseline',
          gap: 7,
          minWidth: 0,
          padding: `${spacing.toolRowPaddingY}px ${spacing.paddingX}px ${spacing.toolRowPaddingY}px ${treePosition ? spacing.paddingX + 10 : spacing.paddingX}px`,
          border: 0,
          borderRadius: 4,
          background: 'transparent',
          color: 'var(--text-2)',
          cursor: 'pointer',
          textAlign: 'left',
          fontFamily: "'IBM Plex Mono', monospace",
        }}
      >
        <span className="brumby-stream-tool-connector" style={{ color: treePosition ? 'var(--text-3)' : status.color }}>
          {treePosition ? '' : viewStyle.toolRows === 'command-previews' && viewStyle.mutedTools && status.rank < 2 ? '▸' : status.marker}
        </span>
        <span className="brumby-stream-tool-label" style={{ color }}>
          {label}
        </span>
        <span className="brumby-stream-tool-command">{summary}</span>
        <span className="brumby-stream-tool-disclosure" aria-hidden="true">
          ›
        </span>
      </button>
      {outputSummary ? (
        <div className="brumby-stream-single-activity-output">
          <span aria-hidden="true">└</span>
          <span>{outputSummary}</span>
        </div>
      ) : null}
    </div>
  )
}

function StreamActivitySummaryRow({ threads }: { threads: ToolThread[] }) {
  const spacing = streamDensitySpacing(use(MessageDensityContext))
  const status = threads.reduce<ReturnType<typeof streamToolStatus>>(
    (current, thread) => {
      const next = streamToolStatus(thread)
      return next.rank > current.rank ? next : current
    },
    { marker: '•' as const, color: 'var(--text-3)', rank: -1 },
  )
  return (
    <div className="brumby-stream-activity" style={{ padding: `${spacing.toolRowPaddingY}px ${spacing.paddingX}px`, cursor: 'default' }}>
      <span aria-hidden="true" style={{ color: status.color, width: 12 }}>
        {status.marker}
      </span>
      <span>
        <strong>Activity</strong>
        <span className="brumby-stream-activity-counts">
          {'  ·  '}
          {streamActivitySummary(threads)}
        </span>
      </span>
    </div>
  )
}

function usePreviewTokens(path: string, source: string) {
  const language = codeLanguageFromPath(path) ?? ''
  const [tokens, setTokens] = useState<{ language: string; source: string; lines: CodeHighlight['lines'] }>()
  useEffect(() => {
    if (!language || !source || source.length > 16000) return
    let active = true
    void highlightCode(source, language).then((result) => {
      if (active && result) setTokens({ language, source, lines: result.lines })
    })
    return () => {
      active = false
    }
  }, [language, source])
  return tokens?.language === language && tokens.source === source ? tokens.lines : undefined
}

function StreamFileUpdateRow({ thread }: { thread: ToolThread }) {
  const [open, setOpen] = useViewFold(true)
  const { detailedEdits } = useWebViewStyle()
  const data = streamFileUpdateData(thread, detailedEdits)
  const tokens = usePreviewTokens(data?.path ?? '', detailedEdits && data && !open ? data.preview.map((line) => line.text).join('\n') : '')
  const status = streamToolStatus(thread)
  if (!data) return <StreamToolRow thread={thread} />
  if (open) {
    return (
      <div className="brumby-stream-expanded-tool">
        <button type="button" className="brumby-stream-collapse brumby-hover-control" onClick={() => setOpen(false)}>
          ‹ collapse diff
        </button>
        <ToolThreadCard thread={thread} />
      </div>
    )
  }
  const inlineStats = detailedEdits && status.marker === '✓'
  const changes = [
    data.additions > 0 ? `Added ${data.additions} ${data.additions === 1 ? 'line' : 'lines'}` : '',
    data.deletions > 0 ? `${data.additions > 0 ? 'removed' : 'Removed'} ${data.deletions} ${data.deletions === 1 ? 'line' : 'lines'}` : '',
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <button type="button" className="brumby-stream-file-update brumby-hover-control" onClick={() => setOpen(true)} aria-expanded={false}>
      <span className="brumby-stream-file-heading">
        {inlineStats ? (
          <>
            <span aria-hidden="true" style={{ color: 'var(--text-3)', paddingLeft: '2ch' }}>
              └
            </span>
            <span>{data.operation}d</span>
            <strong>{data.path}</strong>
            {data.additions > 0 && <span style={{ color: 'var(--green)' }}>+{data.additions}</span>}
            {data.deletions > 0 && <span style={{ color: 'var(--red)' }}>-{data.deletions}</span>}
          </>
        ) : (
          <>
            <span aria-hidden="true" style={{ color: status.color }}>
              {detailedEdits ? '●' : status.marker}
            </span>
            <strong>
              {data.operation}
              {detailedEdits ? <span style={{ fontWeight: 400 }}>({data.path})</span> : `(${data.path})`}
            </strong>
          </>
        )}
        <span className="brumby-stream-details">details</span>
      </span>
      {!inlineStats && changes ? (
        <span className="brumby-stream-change-summary">
          <span aria-hidden="true">└</span> {changes}
        </span>
      ) : null}
      {data.preview.length > 0 ? (
        <span className="brumby-stream-diff-preview">
          {data.preview.map((line, index) => (
            <span key={line.key} className={`brumby-stream-diff-line brumby-stream-diff-line--${line.tone}`}>
              <span className="brumby-stream-diff-gutter">
                {line.newLine ?? line.oldLine ?? ''} {line.tone === 'addition' ? '+' : line.tone === 'deletion' ? '-' : ' '}
              </span>
              <code>
                {line.text && tokens?.[index]?.length
                  ? tokens[index].map((token, i) => (
                      <span key={i} data-token={token.scope?.split('.')[0]}>
                        {token.content}
                      </span>
                    ))
                  : line.text || ' '}
              </code>
            </span>
          ))}
          {data.hiddenLines > 0 ? (
            <span className="brumby-stream-diff-more">{detailedEdits ? `… +${data.hiddenLines} lines` : `… ${data.hiddenLines} more lines`}</span>
          ) : null}
        </span>
      ) : null}
    </button>
  )
}

function NoticeRow({ notice, className }: { notice: NonNullable<ReturnType<typeof backgroundNotice>>; className: string }) {
  return (
    <div className={className} style={{ display: 'flex', gap: '1ch' }}>
      <span aria-hidden="true" style={{ color: notice.tone === 'dim' ? 'var(--text-3)' : `var(--${notice.tone})` }}>
        ●
      </span>
      <span>{notice.text}</span>
    </div>
  )
}

function StreamMessageItem({ message }: { message: ThreadedMessage }) {
  const spacing = streamDensitySpacing(use(MessageDensityContext))
  const isUserMessage = message.role === 'user'
  const viewStyle = useWebViewStyle()
  const textBlocks = message.blocks.filter((block) => block.type === 'text' && block.text.trim().length > 0)
  const toolThreads = dedupeStreamToolThreads(message.blocks.filter((block): block is ToolThread => block.type === 'tool_thread'))
  const countCompleted = viewStyle.toolRows === 'compact-counts' && !viewStyle.commandDigest
  const isCounted = viewStyle.foldSteps ? isFoldableStep : isCountableActivity
  const activityThreads = toolThreads.filter((thread) => isStreamActivityThread(thread) || (countCompleted && isCounted(thread)))
  const failures = countCompleted ? activityThreads.filter((thread) => thread.result?.is_error).length : 0
  const [showCommands, setShowCommands] = useViewFold(false)
  const conciseCommands = viewStyle.toolRows === 'command-previews' && viewStyle.mutedTools
  const counts = viewStyle.toolRows === 'compact-counts'
  const activityLog = viewStyle.toolRows === 'activity-log'
  const collapseCommands =
    (activityLog || counts || viewStyle.commandDigest ? activityThreads.length > 0 : conciseCommands && activityThreads.length > 1) &&
    activityThreads.every(countCompleted ? isCounted : isSuccessfulActivity)
  const summary = !collapseCommands ? '' : counts ? compactStreamSummary(activityThreads) : streamActivitySummary(activityThreads)
  const lastActivity = activityThreads.at(-1)
  const digest =
    viewStyle.commandDigest && collapseCommands && lastActivity
      ? canonicalToolName(lastActivity.toolUse.name) === 'Bash'
        ? foldedCommandSummary(activityThreads.length, summarizeAgentsTool(lastActivity))
        : compactStreamSummary(activityThreads)
      : null
  const hasSingleActivity = activityThreads.length === 1
  let lastActivityIndex = -1
  for (let index = 0; index < toolThreads.length; index += 1) {
    if (isStreamActivityThread(toolThreads[index])) lastActivityIndex = index
  }
  const turnDurations = use(TurnDurationContext)
  const hydrated = use(HydrationContext)
  const notice = viewStyle.noticeMarkers ? backgroundNotice(message) : undefined
  if (notice) return <NoticeRow notice={notice} className="brumby-stream-message" />
  const thoughts = viewStyle.thinking === 'duration' ? message.blocks.filter((block) => block.type === 'thinking') : []
  if (!thoughts.length && textBlocks.length === 0 && toolThreads.length === 0) return null

  const showTime = Boolean(isUserMessage ? viewStyle.promptTimestamps : viewStyle.replyTimestamps) && message.role !== 'system'
  const turnMs = viewStyle.turnFooter && !isUserMessage ? turnDurations?.get(message.uuid) : undefined

  const marker =
    message.role === 'user'
      ? (viewStyle.promptMarker ?? '❯')
      : message.role === 'system'
        ? '▲'
        : viewStyle.replyMarker === 'blank'
          ? '\u00a0'
          : viewStyle.replyMarker && viewStyle.replyMarker !== 'tone'
            ? viewStyle.replyMarker
            : '•'
  const markerColor =
    message.role === 'user'
      ? viewStyle.markerColor === 'plain' || viewStyle.markerColor === 'cyan'
        ? 'var(--text)'
        : 'var(--cyan)'
      : message.role === 'system'
        ? 'var(--amber)'
        : viewStyle.markerColor === 'cyan'
          ? 'var(--cyan)'
          : 'var(--text-3)'
  // Origin kind carries the spawn chain (`subagent:parent/child`); indent the
  // whole message behind one ↪ per nesting level so subagent activity reads as
  // nested inside the stream.
  const originKind = message.origin?.kind ?? ''
  const spawnPath = originKind.startsWith('subagent:') ? originKind.slice('subagent:'.length).split('/') : []
  const subagentArrows = spawnPath.length > 0 ? '↪'.repeat(Math.min(spawnPath.length, 3)) : ''
  const body = (
    <>
      {thoughts.map((block, index) => renderBlock(block, index + textBlocks.length))}
      {textBlocks.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7, minWidth: 0 }}>
          <span aria-hidden="true" className="brumby-stream-marker" style={{ color: markerColor, flexShrink: 0, fontFamily: "'IBM Plex Mono', monospace" }}>
            {marker}
          </span>
          <div style={{ display: 'flex', flex: 1, minWidth: 0, flexDirection: 'column', gap: spacing.blockGap }}>
            {textBlocks.map((block, index) =>
              renderBlock(
                viewStyle.attachmentLabels && isUserMessage && block.type === 'text' ? { ...block, text: labelPromptImages(block.text) } : block,
                index,
              ),
            )}
          </div>
          {showTime && message.timestamp ? (
            <span className="brumby-stream-time">{hydrated ? formatLocalMessageTime(message.timestamp) : formatStableMessageTime(message.timestamp)}</span>
          ) : null}
        </div>
      )}
      {toolThreads.length > 0 && (
        <div
          className={activityThreads.length > 0 ? 'brumby-stream-activity-group' : undefined}
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 0,
            marginTop: textBlocks.length > 0 ? spacing.toolListMarginTop : 0,
          }}
        >
          {collapseCommands && activityLog ? (
            <button className="brumby-activity-log" type="button" aria-expanded={showCommands} onClick={() => setShowCommands((open) => !open)}>
              {activityLogBatches(activityThreads).map(({ verb, label }, i) => (
                <span key={i}>
                  <span style={{ color: 'var(--green)' }}>● </span>
                  <b>{verb}</b>
                  {label}
                </span>
              ))}
            </button>
          ) : collapseCommands ? (
            <button className="brumby-command-summary" type="button" aria-expanded={showCommands} onClick={() => setShowCommands((open) => !open)}>
              {digest ? (
                <>
                  {showCommands ? '▾' : '▸'} {digest}
                </>
              ) : counts ? (
                <>
                  {summary.split(/(\d+)/).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}
                  {failures > 0 && (
                    <>
                      {' '}
                      · <span style={{ color: 'var(--red)' }}>{failures} failed</span>
                    </>
                  )}
                </>
              ) : (
                <>
                  {showCommands ? '▾' : '▸'} {activityThreads.length} tool calls · {summary}
                </>
              )}
            </button>
          ) : activityThreads.length > 1 ? (
            <StreamActivitySummaryRow threads={activityThreads} />
          ) : null}
          {toolThreads
            .filter((thread) => !collapseCommands || showCommands || !(countCompleted ? isCounted(thread) : isStreamActivityThread(thread)))
            .map((thread, index) =>
              isStreamFileUpdateThread(thread) ? (
                <StreamFileUpdateRow key={thread.toolUse.id ?? `${thread.toolUse.name}:${index}`} thread={thread} />
              ) : (
                <StreamToolRow
                  key={thread.toolUse.id ?? `${thread.toolUse.name}:${index}`}
                  thread={thread}
                  compactActivity={!conciseCommands && hasSingleActivity && isStreamActivityThread(thread)}
                  treePosition={!hasSingleActivity && isStreamActivityThread(thread) ? (index === lastActivityIndex ? 'last' : 'branch') : undefined}
                />
              ),
            )}
        </div>
      )}
    </>
  )
  return (
    <SessionContext.Provider value={message.sessionId}>
      <div
        className={isUserMessage ? 'brumby-stream-message brumby-stream-message--user' : 'brumby-stream-message'}
        data-subagent={spawnPath.length > 0 || undefined}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: spacing.blockGap,
          marginBottom: isUserMessage ? spacing.userMarginBottom : spacing.otherMarginBottom,
          width: '100%',
          padding: isUserMessage ? `${spacing.userPaddingY}px ${spacing.paddingX}px` : `${spacing.otherPaddingY}px ${spacing.paddingX}px`,
        }}
      >
        {subagentArrows ? (
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7, minWidth: 0 }}>
            <span
              aria-hidden="true"
              title={spawnPath.length > 1 ? `subagent · spawned via ${spawnPath.join(' ▸ ')}` : 'subagent'}
              style={{ color: 'var(--t-agent)', flexShrink: 0, fontFamily: "'IBM Plex Mono', monospace" }}
            >
              {subagentArrows}
            </span>
            <div style={{ display: 'flex', flex: 1, minWidth: 0, flexDirection: 'column', gap: spacing.blockGap }}>{body}</div>
          </div>
        ) : (
          body
        )}
        {turnMs ? (
          <div className="brumby-stream-time">{`${message.provider ? `${getAssistantDisplayName(message.provider)} · ` : ''}${formatDurationShort(turnMs)}`}</div>
        ) : null}
      </div>
    </SessionContext.Provider>
  )
}

function AgentsViewMessageItem({
  message,
  showSession,
  hydrated,
  roleLabel,
}: {
  message: ThreadedMessage
  showSession?: boolean
  hydrated: boolean
  roleLabel: string
}) {
  const dc = use(MessageDensityContext)
  const spacing = agentsDensitySpacing(dc)
  const toolThreads = message.blocks.filter((block): block is ToolThread => block.type === 'tool_thread')
  const nonToolBlocks = message.blocks.filter((block) => block.type !== 'tool_thread')
  const toolOnly = toolThreads.length > 0 && nonToolBlocks.length === 0
  const roleColor = message.role === 'assistant' ? 'var(--violet)' : message.role === 'user' ? 'var(--cyan)' : 'var(--yellow)'
  const roleBackground =
    message.role === 'assistant'
      ? 'color-mix(in srgb, var(--violet) 8%, var(--surface))'
      : message.role === 'user'
        ? 'color-mix(in srgb, var(--cyan) 8%, var(--surface))'
        : 'color-mix(in srgb, var(--yellow) 8%, var(--surface))'
  const roleInitial = message.role === 'assistant' ? 'A' : message.role === 'user' ? 'U' : 'S'

  if (toolOnly) {
    return (
      <SessionContext.Provider value={message.sessionId}>
        <section
          style={{
            borderLeft: '3px solid var(--amber)',
            borderRadius: '0 7px 7px 0',
            background: 'color-mix(in srgb, var(--amber) 8%, transparent)',
            padding: `${spacing.toolCardPaddingY}px ${spacing.toolCardPaddingX}px`,
            marginBottom: spacing.cardMargin,
          }}
        >
          <header
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: spacing.headerGap,
              color: 'var(--amber)',
              marginBottom: Math.max(4, spacing.headerMargin - 2),
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>⚙</span>
            <span style={{ fontSize: spacing.headerLabelFontSize, fontWeight: 600 }}>
              {toolThreads.length} tool {toolThreads.length === 1 ? 'call' : 'calls'}
            </span>
            <span aria-hidden="true" style={{ color: 'var(--text-3)', fontSize: spacing.headerLabelFontSize }}>
              ⧉
            </span>
            {message.timestamp && (
              <span style={{ marginLeft: 'auto', color: 'var(--text-3)', fontSize: spacing.headerMetaFontSize, fontWeight: 400 }}>
                {hydrated ? formatLocalMessageTime(message.timestamp) : formatStableMessageTime(message.timestamp)}
              </span>
            )}
          </header>
          <div style={{ display: 'flex', flexDirection: 'column', gap: spacing.toolGap }}>
            {toolThreads.map((thread, index) => (
              <AgentsToolRow key={thread.toolUse.id ?? index} thread={thread} />
            ))}
          </div>
        </section>
      </SessionContext.Provider>
    )
  }

  return (
    <SessionContext.Provider value={message.sessionId}>
      <article
        style={{
          borderLeft: `4px solid ${roleColor}`,
          borderRadius: '0 7px 7px 0',
          background: roleBackground,
          padding: `${spacing.cardPaddingY}px ${spacing.cardPaddingX}px`,
          marginBottom: spacing.cardMargin,
        }}
      >
        <header style={{ display: 'flex', alignItems: 'center', gap: spacing.headerGap, marginBottom: spacing.headerMargin, minWidth: 0 }}>
          <span
            style={{
              width: dc.msgGap <= 12 ? 18 : 22,
              height: dc.msgGap <= 12 ? 18 : 22,
              borderRadius: 999,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: dc.msgGap <= 12 ? 10 : 11,
              fontWeight: 800,
              flexShrink: 0,
              color: 'var(--bg)',
              background: roleColor,
              lineHeight: 1,
            }}
          >
            {roleInitial}
          </span>
          <span style={{ color: roleColor, fontSize: spacing.headerLabelFontSize, fontWeight: 600, letterSpacing: '0.01em' }}>{roleLabel}</span>
          <div
            style={{
              marginLeft: 'auto',
              display: 'flex',
              alignItems: 'center',
              gap: spacing.headerGap,
              minWidth: 0,
              color: 'var(--text-3)',
              fontFamily: "'IBM Plex Mono', monospace",
              fontSize: spacing.headerMetaFontSize,
            }}
          >
            {message.usage && (
              <span>
                {fmtTokens(message.usage.input_tokens)} ctx / {fmtTokens(message.usage.output_tokens)} out
              </span>
            )}
            {toolThreads.length > 0 && (
              <span
                style={{
                  color: 'var(--text-3)',
                  background: 'color-mix(in srgb, var(--text) 5%, transparent)',
                  border: '1px solid color-mix(in srgb, var(--text) 7%, transparent)',
                  borderRadius: 4,
                  padding: spacing.badgePadding,
                  whiteSpace: 'nowrap',
                }}
              >
                turn · {toolThreads.length} {toolThreads.length === 1 ? 'call' : 'calls'}
              </span>
            )}
            {showSession && message.provider && <span>{getAssistantDisplayName(message.provider)}</span>}
            {message.timestamp && <span>{hydrated ? formatLocalMessageTime(message.timestamp) : formatStableMessageTime(message.timestamp)}</span>}
          </div>
        </header>
        {nonToolBlocks.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: spacing.bodyGap, fontSize: spacing.bodyFontSize, lineHeight: spacing.bodyLineHeight }}>
            {nonToolBlocks.map((block, index) => renderBlock(block, index))}
          </div>
        )}
        {toolThreads.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: spacing.toolGap, marginTop: nonToolBlocks.length > 0 ? spacing.toolMarginTop : 0 }}>
            {toolThreads.map((thread, index) => (
              <AgentsToolRow key={thread.toolUse.id ?? index} thread={thread} />
            ))}
          </div>
        )}
      </article>
    </SessionContext.Provider>
  )
}

// ── Timeline message item ─────────────────────────────────────────────────────

const ROLE_STYLE = {
  assistant: { dot: 'var(--violet)', glow: 'var(--violet-glow)', labelColor: 'var(--violet)' },
  user: { dot: 'var(--cyan)', glow: 'var(--cyan-glow)', label: 'You', labelColor: 'var(--cyan)' },
  system: { dot: 'var(--yellow)', glow: 'rgba(251,191,36,0.18)', label: 'System', labelColor: 'var(--yellow)' },
} as const

export type MessageDensity = 'comfortable' | 'balanced' | 'dense'
export type WebViewMode = 'conversation' | 'full' | 'continue' | 'stream' | 'agents'

type DensityConfig = { msgGap: number; blockGap: number; labelGap: number; dotGap: number }

function densityConfig(d: MessageDensity): DensityConfig {
  switch (d) {
    case 'comfortable':
      return { msgGap: 52, blockGap: 12, labelGap: 12, dotGap: 22 }
    case 'dense':
      return { msgGap: 12, blockGap: 5, labelGap: 6, dotGap: 14 }
    default:
      return { msgGap: 36, blockGap: 8, labelGap: 10, dotGap: 18 }
  }
}

const MessageDensityContext = createContext<DensityConfig>(densityConfig('balanced'))
const HydrationContext = createContext(false)
const SessionContext = createContext<string | undefined>(undefined)
const ArtifactSessionContext = createContext<Pick<Session, 'sessionId' | 'provider' | 'providerInstanceId' | 'cwd'> | undefined>(undefined)
const ViewModeContext = createContext<WebViewMode>('conversation')
const DiffStyleContext = createContext<PierreDiffStyle>('stacked')

const DiffOptionsContext = createContext<DiffOptions>(DEFAULT_DIFF_OPTIONS)

/** Opens a session that may not be in the current sidebar/tab list — used by
 * inline subagent cards' "Open session" action (real child sessions only,
 * e.g. OpenCode task subagents). No-op when the host view didn't wire one up. */
const NavigateSessionContext = createContext<((session: Session) => void) | undefined>(undefined)

/** Elapsed wall-clock ms per turn (see computeTurnDurationsMs), keyed by
 * message uuid, computed once over the full transcript by the host view. */
const TurnDurationContext = createContext<Map<string, number> | undefined>(undefined)

export function MessageDensityProvider({
  density,
  children,
  onOpenSession,
  turnDurations,
  session,
}: {
  session?: Session
  density: MessageDensity
  children: React.ReactNode
  onOpenSession?: (session: Session) => void
  turnDurations?: Map<string, number>
}) {
  const [hydrated, setHydrated] = useState(false)
  const value = useMemo(() => densityConfig(density), [density])
  const artifactSession = useMemo(
    () =>
      session ? { sessionId: session.sessionId, provider: session.provider, providerInstanceId: session.providerInstanceId, cwd: session.cwd } : undefined,
    [session?.sessionId, session?.provider, session?.providerInstanceId, session?.cwd],
  )

  useEffect(() => {
    setHydrated(true)
  }, [])

  return (
    <MessageDensityContext.Provider value={value}>
      <HydrationContext.Provider value={hydrated}>
        <NavigateSessionContext.Provider value={onOpenSession}>
          <TurnDurationContext.Provider value={turnDurations}>
            <ArtifactSessionContext.Provider value={artifactSession}>{children}</ArtifactSessionContext.Provider>
          </TurnDurationContext.Provider>
        </NavigateSessionContext.Provider>
      </HydrationContext.Provider>
    </MessageDensityContext.Provider>
  )
}

export function ViewModeProvider({ mode, children }: { mode: WebViewMode; children: React.ReactNode }) {
  return <ViewModeContext.Provider value={mode}>{children}</ViewModeContext.Provider>
}

export function DiffStyleProvider({ diffStyle, children }: { diffStyle: PierreDiffStyle; children: React.ReactNode }) {
  return <DiffStyleContext.Provider value={diffStyle}>{children}</DiffStyleContext.Provider>
}

export function DiffOptionsProvider({ options, children }: { options: DiffOptions; children: React.ReactNode }) {
  return <DiffOptionsContext.Provider value={options}>{children}</DiffOptionsContext.Provider>
}

function useEffectiveDiffStyle(): [PierreDiffStyle, () => void] {
  const defaultStyle = use(DiffStyleContext)
  const [override, setOverride] = useState<PierreDiffStyle | null>(null)
  const diffStyle = override ?? defaultStyle
  return [diffStyle, () => setOverride(toggleDiffStyle(diffStyle))]
}

function useDiffPresentation(): [PierreDiffPresentation, PierreDiffStyle, () => void] {
  const [diffStyle, toggleDiffStyleOverride] = useEffectiveDiffStyle()
  const options = use(DiffOptionsContext)
  const presentation = useMemo<PierreDiffPresentation>(() => ({ ...options, diffStyle }), [options, diffStyle])
  return [presentation, diffStyle, toggleDiffStyleOverride]
}

function activityBlocks(blocks: ThreadedBlock[], group: boolean, toolsOpen: boolean, everyStep: boolean) {
  const folds = everyStep ? isFoldableStep : isSuccessfulActivity
  const nodes: React.ReactNode[] = []
  for (let i = 0; i < blocks.length;) {
    const block = blocks[i]
    if (everyStep && isPlainStep(block) && !isFoldableStep(block)) {
      nodes.push(<StreamToolRow key={(block as ToolThread).toolUse.id} thread={block} />)
      i++
      continue
    }
    if (!folds(block)) {
      nodes.push(renderBlock(block, i++))
      continue
    }
    const threads = [block]
    i++
    while (group && i < blocks.length) {
      const next = blocks[i]
      if (!folds(next)) break
      threads.push(next)
      i++
    }
    const rows = threads.map((thread) =>
      isStreamFileUpdateThread(thread) ? (
        <StreamFileUpdateRow key={thread.toolUse.id} thread={thread} />
      ) : (
        <StreamToolRow key={thread.toolUse.id} thread={thread} />
      ),
    )
    const failed = threads.filter((thread) => thread.result?.is_error).length
    if (threads.length === 1 && !everyStep) nodes.push(rows[0])
    else {
      const commands = threads.every((thread) => canonicalToolName(thread.toolUse.name) === 'Bash')
      nodes.push(
        <details className="brumby-activity-summary" data-failed={failed > 0 || undefined} open={toolsOpen} key={block.toolUse.id}>
          <summary>
            {everyStep ? (
              <>
                {compactStreamSummary(threads)}
                {failed ? (
                  <>
                    {' '}
                    · <span style={{ color: 'var(--red)' }}>{failed} failed</span>
                  </>
                ) : null}
              </>
            ) : commands ? (
              `Ran ${threads.length} commands`
            ) : (
              `Completed ${threads.length} tool calls`
            )}
          </summary>
          {rows}
        </details>,
      )
    }
  }
  return nodes
}

function MessageItemInner({ message, showSession }: { message: ThreadedMessage; showSession?: boolean }) {
  const hydrated = use(HydrationContext)
  const turnDurations = use(TurnDurationContext)
  const turnDurationMs = turnDurations?.get(message.uuid)
  const dc = use(MessageDensityContext)
  const viewMode = use(ViewModeContext)
  const { groupActivity = false, compactTools, attachmentLabels, foldDefault, foldSteps = false, noticeMarkers } = useWebViewStyle()
  const toolsOpen = foldDefault === 'tools-open' || foldDefault === 'expand-all' || viewMode === 'full'
  const displayBlocks =
    attachmentLabels && message.role === 'user'
      ? message.blocks.map((block) => (block.type === 'text' ? { ...block, text: labelPromptImages(block.text) } : block))
      : message.blocks
  const isBridgeMessage = message.origin?.kind === 'bridge'
  const style = ROLE_STYLE[message.role]
  const flatItem = useColorTreatment() === 'flat'
  const roleLabel = message.role === 'assistant' ? getAssistantDisplayName(message.provider) : ROLE_STYLE[message.role].label

  if (viewMode === 'agents' && !isBridgeMessage) {
    return <AgentsViewMessageItem message={message} showSession={showSession} hydrated={hydrated} roleLabel={roleLabel} />
  }

  // Bridge messages (CLI bridge ephemeral responses) rendered distinctly
  if (isBridgeMessage) {
    const textBlocks = message.blocks.filter((b) => b.type === 'text')
    const bridgeLabel = message.role === 'user' ? '↳ sent' : '↲ reply'
    return (
      <div style={{ marginBottom: dc.blockGap, marginLeft: 8, paddingLeft: 8, borderLeft: `2px solid var(--accent-dim, rgba(255,165,0,0.3))` }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 5 }}>
          <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 10, fontWeight: 600, color: 'var(--text-3)', letterSpacing: '0.05em' }}>
            🔌 {bridgeLabel}
          </span>
          {message.timestamp && (
            <span style={{ fontFamily: "'IBM Plex Mono', monospace", fontSize: 11, color: 'var(--text-4)' }}>
              {hydrated ? formatLocalMessageTime(message.timestamp) : formatStableMessageTime(message.timestamp)}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, lineHeight: 1.5 }}>
          {textBlocks.length > 0 ? (
            textBlocks.map((block, i) => renderBlock(block, i))
          ) : (
            <span style={{ color: 'var(--text-3)' }}>({message.role === 'user' ? 'message sent' : 'no reply'})</span>
          )}
        </div>
      </div>
    )
  }

  if (viewMode === 'stream') {
    return <StreamMessageItem message={message} />
  }

  const notice = noticeMarkers ? backgroundNotice(message) : undefined
  if (notice) return <NoticeRow notice={notice} className="brumby-notice-row" />

  return (
    <SessionContext.Provider value={message.sessionId}>
      <div
        className={`msg msg--${message.role}`}
        data-subagent={message.origin?.kind?.startsWith('subagent:') || undefined}
        style={{ display: 'flex', gap: dc.dotGap, marginBottom: dc.msgGap }}
      >
        {/* Left column: dot */}
        <div className="msg-dot" style={{ width: 20, flexShrink: 0, paddingTop: 3 }}>
          <div
            style={{
              width: 13,
              height: 13,
              borderRadius: '50%',
              background: style.dot,
              boxShadow: flatItem ? `0 0 0 2px var(--bg)` : `0 0 0 2px var(--bg), 0 0 10px 3px ${style.glow}`,
              margin: '0 auto',
            }}
          />
        </div>

        {/* Right column */}
        <div className="msg-body" style={{ flex: 1, minWidth: 0 }}>
          {/* Label row */}
          <div
            className="msg-label"
            data-essential={
              message.aborted || message.resumeReason || message.subagentRetry || message.origin?.kind || showSession || message.role === 'system' || undefined
            }
            style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 10px', marginBottom: dc.labelGap }}
          >
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: style.labelColor,
              }}
            >
              {roleLabel}
            </span>
            {message.aborted && (
              <span
                title="Claude interrupted this assistant turn before the stream completed."
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 10,
                  fontWeight: 600,
                  color: 'var(--yellow)',
                  background: 'rgba(234,179,8,0.1)',
                  border: '1px solid rgba(234,179,8,0.25)',
                  borderRadius: 3,
                  padding: '1px 5px',
                  letterSpacing: '0.04em',
                }}
              >
                ABORTED PARTIAL
              </span>
            )}
            {/* A re-run's reply is otherwise indistinguishable from the interrupted
              attempt's, so the turn reads as answered twice with no explanation.
              The badge says the CLI restarted it and why. */}
            {message.resumeReason && (
              <span
                title={`This turn was automatically re-run after a worker restart (${message.resumeReason}). The reply above answers the interrupted turn's prompt.`}
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 10,
                  fontWeight: 600,
                  color: 'var(--cyan, #22d3ee)',
                  background: 'rgba(34,211,238,0.1)',
                  border: '1px solid rgba(34,211,238,0.25)',
                  borderRadius: 3,
                  padding: '1px 5px',
                  letterSpacing: '0.04em',
                }}
              >
                {formatResumeReason(message.resumeReason)}
              </span>
            )}
            {message.subagentRetry && (
              <span
                title="Claude reported a retry for this subagent tool call."
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 10,
                  fontWeight: 600,
                  color: 'var(--yellow)',
                  background: 'rgba(234,179,8,0.1)',
                  border: '1px solid rgba(234,179,8,0.25)',
                  borderRadius: 3,
                  padding: '1px 5px',
                  letterSpacing: '0.04em',
                }}
              >
                SUBAGENT RETRY
              </span>
            )}
            {message.timestamp && (
              <span
                className="msg-meta"
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 11,
                  color: 'var(--text-3)',
                }}
              >
                {hydrated ? formatLocalMessageTime(message.timestamp) : formatStableMessageTime(message.timestamp)}
              </span>
            )}
            {message.usage && (
              <span
                className="msg-meta"
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 11,
                  color: 'var(--text-3)',
                  letterSpacing: '0.03em',
                }}
              >
                {fmtTokens(message.usage.input_tokens)}↑ {fmtTokens(message.usage.output_tokens)}↓
                {(message.usage.cache_read_input_tokens ?? 0) > 0 && (
                  <span title={`${fmtTokens(message.usage.cache_read_input_tokens!)} cache read`} style={{ color: 'var(--green)', marginLeft: 5 }}>
                    ⚡{fmtTokens(message.usage.cache_read_input_tokens!)}
                  </span>
                )}
              </span>
            )}
            {turnDurationMs != null && turnDurationMs > 0 && (
              <span
                className="msg-meta"
                title="Elapsed time for this turn"
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 11,
                  color: 'var(--text-3)',
                }}
              >
                ⏱ {formatDurationShort(turnDurationMs)}
              </span>
            )}
            {message.origin?.kind &&
              message.origin.kind !== 'task-notification' &&
              (() => {
                const isSubagent = message.origin.kind.startsWith('subagent:')
                const isPeerSend = message.origin.subkind === 'peer-send-message'
                // Origin kind carries the spawn chain (`subagent:parent/child`);
                // repeat the arrow per nesting level for depth-2+ agents.
                const spawnPath = isSubagent ? message.origin.kind.slice('subagent:'.length).split('/') : []
                const depth = spawnPath.length
                const label = isSubagent ? `${'↪'.repeat(Math.min(Math.max(depth, 1), 3))} SUBAGENT` : isPeerSend ? '⇄ Peer send' : message.origin.kind
                const color = isSubagent ? 'var(--t-agent)' : 'var(--t-other)'
                const bg = isSubagent ? 'rgba(244,114,182,0.08)' : 'rgba(139,128,240,0.08)'
                const bdr = isSubagent ? '1px solid rgba(244,114,182,0.22)' : '1px solid rgba(139,128,240,0.2)'
                const title = depth > 1 ? `spawned via ${spawnPath.join(' ▸ ')}` : isPeerSend ? 'Pushed in by another session’s SendMessage tool' : undefined
                return (
                  <span
                    title={title}
                    style={{
                      fontFamily: "'IBM Plex Mono', monospace",
                      fontSize: 10,
                      fontWeight: 600,
                      letterSpacing: '0.1em',
                      color,
                      background: bg,
                      border: bdr,
                      borderRadius: 3,
                      padding: '1px 5px',
                    }}
                  >
                    {label}
                  </span>
                )
              })()}
            {message.taskDescription && message.origin?.kind?.startsWith('subagent:') && (
              <span
                title={message.taskDescription}
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 11,
                  color: 'var(--text-3)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  minWidth: 0,
                  maxWidth: '40ch',
                }}
              >
                Task: {message.taskDescription}
              </span>
            )}
            {message.requestId && (
              <span
                title={message.requestId}
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 10,
                  color: 'var(--text-3)',
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 3,
                  padding: '1px 5px',
                  letterSpacing: '0.04em',
                }}
              >
                req · {message.requestId.slice(0, 10)}
              </span>
            )}
            {showSession && message.provider && (
              <span
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: '0.08em',
                  color:
                    message.provider === 'codex'
                      ? 'var(--cyan)'
                      : message.provider === 'opencode'
                        ? 'var(--green)'
                        : message.provider === 'copilot'
                          ? 'var(--amber)'
                          : 'var(--violet)',
                  background:
                    message.provider === 'codex'
                      ? 'rgba(56,217,245,0.08)'
                      : message.provider === 'opencode'
                        ? 'rgba(45,212,160,0.08)'
                        : message.provider === 'copilot'
                          ? 'rgba(234,170,64,0.08)'
                          : 'rgba(139,128,240,0.08)',
                  border: `1px solid ${
                    message.provider === 'codex'
                      ? 'rgba(56,217,245,0.2)'
                      : message.provider === 'opencode'
                        ? 'rgba(45,212,160,0.2)'
                        : message.provider === 'copilot'
                          ? 'rgba(234,170,64,0.2)'
                          : 'rgba(139,128,240,0.2)'
                  }`,
                  borderRadius: 999,
                  padding: '1px 6px',
                }}
              >
                {getAssistantDisplayName(message.provider)}
              </span>
            )}
            {showSession && message.sessionId && (
              <span
                style={{
                  fontFamily: "'IBM Plex Mono', monospace",
                  fontSize: 10,
                  letterSpacing: '0.06em',
                  color: 'var(--text-3)',
                  background: 'var(--surface-3)',
                  border: '1px solid var(--border)',
                  borderRadius: 3,
                  padding: '1px 6px',
                }}
              >
                {message.sessionId.slice(-10)}
              </span>
            )}
          </div>

          {/* Content blocks */}
          <div className="msg-blocks" style={{ display: 'flex', flexDirection: 'column', gap: dc.blockGap }}>
            {compactTools || groupActivity ? activityBlocks(displayBlocks, groupActivity, toolsOpen, foldSteps) : displayBlocks.map(renderBlock)}
          </div>
        </div>
      </div>
    </SessionContext.Provider>
  )
}

// Threading keeps the reference of an unchanged message, so that is the usual answer. A full
// rebuild makes new objects, compared by content: a reply that is streaming and a tool that has just
// finished keep their uuid, timestamp and block count, so comparing only those froze both on screen.
const MessageItem = memo(MessageItemInner, (prev, next) => prev.showSession === next.showSession && threadedMessageEqual(prev.message, next.message))

export default MessageItem
