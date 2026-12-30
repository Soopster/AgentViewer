import type { AgentProvider } from '../../lib/types'
import type { Session } from '../../lib/types'
import type { SessionMessage } from '../../lib/types'
import type { RefObject } from 'react'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import type { SessionCapabilities } from '../../lib/types'
import Link from 'next/link'
import { type ContextUsage, type SessionInfo } from '@/lib/types'
import { type ThreadedMessage } from '@/lib/threading'
import { Button } from '@/components/ui/button'
import { dispatchPluginCommand } from '@/lib/plugins/commandBus'
import { FileDiff, ClipboardCheck, ChartNetwork, Fullscreen, Maximize2, PanelRight, Terminal } from 'lucide-react'
import { type MessageDensity, type WebViewMode } from '../MessageItem'
import { type PierreDiffStyle } from '../PierreDiffView'
import { type DiffOptions } from '../messageItemShared'
import CodeThemeToggle from '../CodeThemeToggle'
import RenderFontToggle from '../RenderFontToggle'
import { applyColorTreatment, type ColorTreatment } from '@/lib/colorTreatment'
import { WEB_TOOLBAR_PLUGIN_COMMANDS } from './lazyPanels'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { setHeaderStatusSlot, useHeaderSlot } from '../shell/headerSlot'
import { useOptionalSidebar } from '@/components/ui/sidebar'
import { BUILTIN_VIEW_SPECS, TRANSCRIPT_VIEW_DISPLAY_NAMES, webSettingsFromSpec, type CustomViewOverrides, type ViewSpec } from '@/tui/viewSpec'
import { useWebViewStyle, WEB_VIEW_PANELS_EVENT, publishWebViewStyle, webViewStyleOf } from './webViewStyle'
import { useWebViews } from './useWebViews'
import { PageMark } from './PageMark'
import dynamic from 'next/dynamic'
import type { ActiveTranscriptFilter } from './types'

const quickViews = [
  { mode: 'conversation', label: 'Full', hint: 'all cards' },
  { mode: 'quiet', hint: 'focused chat' },
  { mode: 'phone', hint: 'bubbles, folded steps' },
  { mode: 'codex', hint: 'CLI' },
  { mode: 'claude-code', hint: 'CLI' },
  { mode: 'antigravity', hint: 'CLI' },
  { mode: 'continue', hint: 'no tools' },
  { mode: 'stream', hint: 'plain text' },
  { mode: 'agents', hint: 'AgentsView cards' },
] as const

const WebViewStudio = dynamic(() => import('./WebViewStudio').then((module) => module.WebViewStudio), { ssr: false })

type MessageViewTopBarProps = {
  tabTools?: HTMLDivElement | null
  maximized: boolean
  colorTreatment: ColorTreatment
  isProject: boolean
  dirName: string
  projectView: { key: string; sessionCount: number; providerMode: 'current' | 'all' }
  session: Session | null
  sessionInfo: SessionInfo | null
  contextUsage: ContextUsage | null
  disabledPlugins: ReadonlySet<string>
  loading: boolean
  threaded: ThreadedMessage[]
  messages: SessionMessage[]
  viewDropdownRef: RefObject<HTMLDivElement | null>
  setViewDropdownOpen: Dispatch<SetStateAction<boolean>>
  setActionsDropdownOpen: Dispatch<SetStateAction<boolean>>
  viewDropdownOpen: boolean
  setShowVisualizer: Dispatch<SetStateAction<boolean>>
  setShowReviewMode: Dispatch<SetStateAction<boolean>>
  showVisualizer: boolean
  showReviewMode: boolean
  readerMenu: import('react').ReactNode
  setViewMode: Dispatch<SetStateAction<WebViewMode>>
  viewMode: WebViewMode
  setDensity: Dispatch<SetStateAction<MessageDensity>>
  density: MessageDensity
  setTimelineWidth: Dispatch<SetStateAction<'full' | 'centered'>>
  timelineWidth: 'full' | 'centered'
  setStickyHeaders: Dispatch<SetStateAction<boolean>>
  stickyHeaders: boolean
  setDiffStyle: Dispatch<SetStateAction<PierreDiffStyle>>
  diffStyle: PierreDiffStyle
  setDiffOptions: Dispatch<SetStateAction<DiffOptions>>
  diffOptions: DiffOptions
  onToggleMaximized: (() => void) | undefined
  onToggleRightPanel: (() => void) | undefined
  rightPanelOpen: boolean | undefined
  onEnterFullscreen: (() => void) | undefined
  actionsDropdownRef: RefObject<HTMLDivElement | null>
  actionsDropdownOpen: boolean
  handleFork: () => Promise<void>
  forking: boolean
  cliCommand: string | null
  cliPopoverRef: RefObject<HTMLDivElement | null>
  setCliPopoverOpen: Dispatch<SetStateAction<boolean>>
  cliPopoverOpen: boolean
  handleExport: () => Promise<void>
  exporting: boolean
  activeProvider: AgentProvider | undefined
  sessionCapabilities: SessionCapabilities | undefined
  runSessionAction: (action: string) => Promise<void>
  sessionActionLoading: string | null
  handleDeleteSession: () => Promise<void>
  deleting: boolean
  toggleLiveFollow: () => void
  autoFollow: boolean
  /** Lets a view's "prompts only" filter reach the transcript filter chips. */
  setTranscriptFilters?: Dispatch<SetStateAction<ActiveTranscriptFilter[]>>
}

export function MessageViewTopBar(props: MessageViewTopBarProps) {
  // Transcript views shared with the TUI: choosing or previewing one sets the
  // display settings below, which stay individually toggleable.
  const viewLibrary = useWebViews()
  const [viewStudioOpen, setViewStudioOpen] = useState(false)
  const sidebar = useOptionalSidebar()
  const applyView = (spec: ViewSpec, base: ViewSpec, overrides?: CustomViewOverrides) => {
    publishWebViewStyle(webViewStyleOf(spec, base))
    if (spec.sidebarView !== base.sidebarView || spec.sidePanel !== base.sidePanel) {
      window.dispatchEvent(new CustomEvent(WEB_VIEW_PANELS_EVENT, { detail: { sidebarView: spec.sidebarView, sidePanel: spec.sidePanel } }))
    }
    const web = webSettingsFromSpec(spec, base, overrides)
    props.setViewMode(web.viewMode)
    if (web.density) props.setDensity(web.density)
    if (web.timelineWidth) props.setTimelineWidth(web.timelineWidth)
    if (web.stickyHeaders !== null) props.setStickyHeaders(web.stickyHeaders)
    if (web.diffStyle) props.setDiffStyle(web.diffStyle)
    if (web.filters && props.setTranscriptFilters) props.setTranscriptFilters(web.filters)
    if (web.sidebarOpen !== null && sidebar && sidebar.open !== web.sidebarOpen) sidebar.setOpen(web.sidebarOpen)
    if (web.rightPanelOpen && props.rightPanelOpen === false) props.onToggleRightPanel?.()
  }
  const activeViewLabel = (() => {
    const active = viewLibrary.active
    if (!active) return null
    if (active.kind === 'custom') return viewLibrary.views.find((view) => view.id === active.id)?.name ?? null
    return TRANSCRIPT_VIEW_DISPLAY_NAMES[active.view]
  })()
  const {
    maximized,
    colorTreatment,
    isProject,
    dirName,
    projectView,
    session,
    sessionInfo,
    contextUsage,
    disabledPlugins,
    loading,
    threaded,
    messages,
    viewDropdownRef,
    setViewDropdownOpen,
    setActionsDropdownOpen,
    viewDropdownOpen,
    setShowVisualizer,
    setShowReviewMode,
    showVisualizer,
    showReviewMode,
    readerMenu,
    viewMode,
    setDensity,
    density,
    setTimelineWidth,
    timelineWidth,
    setStickyHeaders,
    stickyHeaders,
    setDiffStyle,
    diffStyle,
    setDiffOptions,
    diffOptions,
    onToggleMaximized,
    onToggleRightPanel,
    rightPanelOpen,
    onEnterFullscreen,
    actionsDropdownRef,
    actionsDropdownOpen,
    handleFork,
    forking,
    cliCommand,
    cliPopoverRef,
    setCliPopoverOpen,
    cliPopoverOpen,
    handleExport,
    exporting,
    activeProvider,
    sessionCapabilities,
    runSessionAction,
    sessionActionLoading,
    handleDeleteSession,
    deleting,
    toggleLiveFollow,
    autoFollow,
  } = props
  const shellSlot = useHeaderSlot('tools')
  const { iconToolbar: icons, compactHeader } = useWebViewStyle()
  const selectedPreset = viewLibrary.active?.kind === 'builtin' ? viewLibrary.active.view : viewMode
  const headerSlot = compactHeader ? (props.tabTools ?? shellSlot) : shellSlot
  const [showWidgets, setShowWidgets] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const reviewRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!reviewOpen) return
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !reviewRef.current?.contains(event.target as Node)) setReviewOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [reviewOpen])
  // Feature plugin commands (lib/plugins/catalog.ts), under Review or ⋯.
  const pluginCommandButtons = (review: boolean, done: () => void) =>
    isProject
      ? null
      : WEB_TOOLBAR_PLUGIN_COMMANDS.filter((command) => !disabledPlugins.has(command.pluginId) && (command.webToolbarMenu === 'review') === review).map(
          (command) => (
            <button
              key={command.id}
              type="button"
              className="brumby-hover-control"
              title={command.label}
              onClick={() => {
                done()
                dispatchPluginCommand(command.id)
              }}
            >
              {command.webToolbarLabel}
            </button>
          ),
        )
  const toolbar = maximized ? null : (
    <div
      className={headerSlot ? 'brumby-reader-toolbar brumby-reader-toolbar-merged' : 'brumby-reader-toolbar'}
      aria-label="Transcript controls"
      role="group"
      style={
        headerSlot
          ? undefined
          : {
              borderBottom: '1px solid var(--border)',
              background: colorTreatment === 'flat' ? 'var(--surface)' : 'linear-gradient(to right, rgba(139,128,240,0.05) 0%, var(--surface) 40%)',
            }
      }
    >
      <div className="brumby-reader-toolbar-context">
        {/* Project / session name (project view only — single-session view shows the full cwd instead) */}
        {isProject && (
          <span
            className="brumby-reader-toolbar-location"
            title={dirName}
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text)',
            }}
          >
            {dirName}
          </span>
        )}

        {/* Project view badge */}
        {isProject && (
          <>
            <span
              style={{
                fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                fontSize: 10,
                fontWeight: 600,
                color: 'var(--violet)',
                background: 'rgba(139,128,240,0.1)',
                border: '1px solid rgba(139,128,240,0.25)',
                borderRadius: 3,
                padding: '2px 7px',
                flexShrink: 0,
              }}
            >
              All sessions
            </span>
            <span
              style={{
                fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                fontSize: 10,
                fontWeight: 600,
                color: projectView.providerMode === 'all' ? 'var(--green)' : 'var(--text-3)',
                background: projectView.providerMode === 'all' ? 'rgba(45,212,160,0.1)' : 'var(--surface-2)',
                border: `1px solid ${projectView.providerMode === 'all' ? 'rgba(45,212,160,0.25)' : 'var(--border)'}`,
                borderRadius: 3,
                padding: '2px 7px',
                flexShrink: 0,
              }}
            >
              {projectView.providerMode === 'all' ? 'All providers' : 'Current provider'}
            </span>
          </>
        )}

        {!loading && (
          <span className="brumby-reader-toolbar-stats" title={isProject ? undefined : `${messages.length} events`}>
            {isProject ? `${projectView!.sessionCount} sessions · ` : ''}
            {threaded.length} turns
          </span>
        )}
      </div>

      <div className="brumby-reader-toolbar-controls">
        {/* Without a top-bar header this toolbar is the header. */}
        {headerSlot ? null : <div ref={setHeaderStatusSlot} className="brumby-header-status" />}
        <div className="brumby-reader-toolbar-group" role="group" aria-label="Tools">
          {compactHeader && onToggleRightPanel && (
            <button
              type="button"
              className="brumby-header-button brumby-hover-control"
              title={rightPanelOpen ? 'Hide right panel' : 'Show right panel'}
              aria-expanded={rightPanelOpen}
              onClick={onToggleRightPanel}
            >
              <PanelRight size={15} />
            </button>
          )}
          {compactHeader && !rightPanelOpen && session?.cwd && !disabledPlugins.has('git') && (
            <button
              type="button"
              className="brumby-header-button brumby-hover-control"
              title="Open Git diff panel"
              onClick={() => window.dispatchEvent(new CustomEvent(WEB_VIEW_PANELS_EVENT, { detail: { sidePanel: 'diff' } }))}
            >
              {icons ? <FileDiff size={15} /> : 'Diff'}
            </button>
          )}
          <Link
            href="/terminal"
            prefetch={false}
            transitionTypes={['route']}
            className="brumby-header-button brumby-header-link brumby-hover-control"
            title="Embedded TUI terminal"
          >
            <Terminal size={13} aria-hidden="true" />
            Terminal
          </Link>
          <div ref={reviewRef} style={{ position: 'relative', flexShrink: 0 }}>
            {!isProject && session && (
              <button
                type="button"
                className="brumby-header-button brumby-hover-control"
                aria-expanded={reviewOpen}
                title="Review"
                aria-label="Review"
                onClick={() => {
                  setReviewOpen((open) => !open)
                  setActionsDropdownOpen(false)
                  setViewDropdownOpen(false)
                }}
              >
                {icons ? <ClipboardCheck size={15} /> : 'Review ▾'}
              </button>
            )}
            {reviewOpen && (
              <div className="brumby-header-menu">
                {session?.cwd && (
                  <button
                    type="button"
                    className="brumby-hover-control"
                    onClick={() => {
                      setShowReviewMode((open) => !open)
                      setShowVisualizer(false)
                      setReviewOpen(false)
                    }}
                  >
                    {showReviewMode ? 'Back to transcript' : 'Review changes'}
                  </button>
                )}
                {pluginCommandButtons(true, () => setReviewOpen(false))}
              </div>
            )}
          </div>
        </div>

        <div className="brumby-reader-toolbar-group" role="group" aria-label="View settings">
          {/* VIEW dropdown — display settings */}
          <div ref={viewDropdownRef} style={{ position: 'relative', flexShrink: 0 }}>
            {viewDropdownOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: 32,
                  right: 0,
                  zIndex: 60,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: '6px 0',
                  minWidth: 200,
                  boxShadow: '0 4px 24px rgba(0,0,0,0.35)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 0,
                  maxHeight: 'calc(100vh - 64px)',
                  overflowY: 'auto',
                }}
              >
                {/* Visualiser toggle */}
                <button
                  type="button"
                  className="brumby-hover-control"
                  onClick={() => {
                    setShowVisualizer((v) => !v)
                    setShowReviewMode(false)
                    setViewDropdownOpen(false)
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 14px',
                    background: 'transparent',
                    border: 0,
                    cursor: 'pointer',
                    color: showVisualizer ? 'var(--cyan)' : 'var(--text-2)',
                    fontSize: 12,
                    textAlign: 'left',
                  }}
                >
                  <ChartNetwork style={{ width: 13, height: 13, flexShrink: 0 }} />
                  {showVisualizer ? 'Transcript' : 'Visualiser'}
                </button>
                {readerMenu}
                <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                {/* Views shared with the terminal */}
                <button
                  type="button"
                  className="brumby-hover-control"
                  data-testid="open-view-studio"
                  onClick={() => {
                    setViewStudioOpen(true)
                    setViewDropdownOpen(false)
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '6px 14px',
                    background: 'transparent',
                    border: 0,
                    cursor: 'pointer',
                    color: 'var(--cyan)',
                    fontSize: 12,
                    textAlign: 'left',
                  }}
                >
                  ◧ Views{activeViewLabel ? ` · ${activeViewLabel}` : ''} — customise…
                </button>
                <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                {/* View mode */}
                <div style={{ padding: '4px 14px 2px', fontSize: 11, fontWeight: 600, color: 'var(--text-3)' }}>Messages</div>
                {quickViews.map((item) => {
                  const { mode, hint } = item
                  return (
                    <button
                      key={mode}
                      type="button"
                      className="brumby-hover-control"
                      onClick={() => {
                        const ref = { kind: 'builtin', view: mode } as const
                        const base = BUILTIN_VIEW_SPECS[mode]
                        const spec = viewLibrary.specFor(ref) ?? base
                        viewLibrary.choose(ref)
                        applyView(spec, base, viewLibrary.builtins[mode])
                        setViewDropdownOpen(false)
                      }}
                      style={{
                        padding: '6px 14px',
                        background: selectedPreset === mode || (mode === 'conversation' && selectedPreset === 'full') ? 'rgba(139,92,246,0.1)' : 'transparent',
                        border: 0,
                        cursor: 'pointer',
                        color: selectedPreset === mode || (mode === 'conversation' && selectedPreset === 'full') ? 'var(--violet)' : 'var(--text-2)',
                        fontSize: 12,
                        textAlign: 'left',
                      }}
                    >
                      {'label' in item ? item.label : TRANSCRIPT_VIEW_DISPLAY_NAMES[mode]}
                      <span style={{ color: 'var(--text-3)', marginLeft: 8, fontSize: 10 }}>{hint}</span>
                    </button>
                  )
                })}
                <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                {/* Density */}
                <div style={{ padding: '4px 14px 2px', fontSize: 11, fontWeight: 600, color: 'var(--text-3)' }}>Density</div>
                {(['comfortable', 'balanced', 'dense'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    className="brumby-hover-control"
                    onClick={() => {
                      setDensity(d)
                      setViewDropdownOpen(false)
                    }}
                    style={{
                      padding: '6px 14px',
                      background: density === d ? 'rgba(56,217,245,0.08)' : 'transparent',
                      border: 0,
                      cursor: 'pointer',
                      color: density === d ? 'var(--cyan)' : 'var(--text-2)',
                      fontSize: 12,
                      textAlign: 'left',
                    }}
                  >
                    {d === 'comfortable' ? 'Comfortable' : d === 'balanced' ? 'Balanced' : 'Dense'}
                  </button>
                ))}
                <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                {/* Timeline width */}
                <div style={{ padding: '4px 14px 2px', fontSize: 11, fontWeight: 600, color: 'var(--text-3)' }}>Width</div>
                {(['centered', 'full'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    className="brumby-hover-control"
                    onClick={() => {
                      setTimelineWidth(w)
                      setViewDropdownOpen(false)
                    }}
                    style={{
                      padding: '6px 14px',
                      background: timelineWidth === w ? 'rgba(56,217,245,0.08)' : 'transparent',
                      border: 0,
                      cursor: 'pointer',
                      color: timelineWidth === w ? 'var(--cyan)' : 'var(--text-2)',
                      fontSize: 12,
                      textAlign: 'left',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {w === 'centered' ? 'Centered' : 'Full width'}
                    <span style={{ color: 'var(--text-3)', marginLeft: 8, fontSize: 11 }}>{w === 'centered' ? 'readable column' : 'whole window'}</span>
                  </button>
                ))}
                <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                <button
                  type="button"
                  className="brumby-hover-control"
                  onClick={() => {
                    setStickyHeaders((on) => !on)
                    setViewDropdownOpen(false)
                  }}
                  style={{
                    padding: '6px 14px',
                    background: stickyHeaders ? 'rgba(56,217,245,0.08)' : 'transparent',
                    border: 0,
                    cursor: 'pointer',
                    color: stickyHeaders ? 'var(--cyan)' : 'var(--text-2)',
                    fontSize: 12,
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {stickyHeaders ? '☑' : '☐'} Sticky prompt headers
                </button>
                <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                {/* Color treatment */}
                <div style={{ padding: '4px 14px 2px', fontSize: 11, fontWeight: 600, color: 'var(--text-3)' }}>Color</div>
                {(['gradient', 'flat'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className="brumby-hover-control"
                    onClick={() => {
                      applyColorTreatment(c)
                      setViewDropdownOpen(false)
                    }}
                    style={{
                      padding: '6px 14px',
                      background: colorTreatment === c ? 'rgba(56,217,245,0.08)' : 'transparent',
                      border: 0,
                      cursor: 'pointer',
                      color: colorTreatment === c ? 'var(--cyan)' : 'var(--text-2)',
                      fontSize: 12,
                      textAlign: 'left',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {c === 'gradient' ? 'Gradient' : 'Flat'}
                    <span style={{ color: 'var(--text-3)', marginLeft: 8, fontSize: 11 }}>{c === 'gradient' ? 'themed washes & glows' : 'flat surfaces'}</span>
                  </button>
                ))}
                <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                {/* Diff style */}
                <div style={{ padding: '4px 14px 2px', fontSize: 11, fontWeight: 600, color: 'var(--text-3)' }}>Diff style</div>
                {(['stacked', 'split'] as const).map((style) => (
                  <button
                    key={style}
                    type="button"
                    className="brumby-hover-control"
                    onClick={() => {
                      setDiffStyle(style)
                      setViewDropdownOpen(false)
                    }}
                    style={{
                      padding: '6px 14px',
                      background: diffStyle === style ? 'rgba(56,217,245,0.08)' : 'transparent',
                      border: 0,
                      cursor: 'pointer',
                      color: diffStyle === style ? 'var(--cyan)' : 'var(--text-2)',
                      fontSize: 12,
                      textAlign: 'left',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {style === 'stacked' ? 'Stacked' : 'Split'}
                    <span style={{ color: 'var(--text-3)', marginLeft: 8, fontSize: 11 }}>{style === 'stacked' ? 'one column' : 'side by side'}</span>
                  </button>
                ))}
                <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                {/* Change indicators */}
                <div style={{ padding: '4px 14px 2px', fontSize: 11, fontWeight: 600, color: 'var(--text-3)' }}>Change indicators</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '2px 14px 3px' }}>
                  {(['classic', 'bars', 'none'] as const).map((style) => (
                    <button
                      key={style}
                      type="button"
                      className="brumby-hover-control"
                      onClick={() => {
                        setDiffOptions((prev) => ({ ...prev, changeStyle: style }))
                        setViewDropdownOpen(false)
                      }}
                      style={{
                        padding: '4px 8px',
                        borderRadius: 4,
                        background: diffOptions.changeStyle === style ? 'var(--surface-3)' : 'transparent',
                        border: '1px solid transparent',
                        cursor: 'pointer',
                        color: diffOptions.changeStyle === style ? 'var(--text)' : 'var(--text-2)',
                        fontSize: 11,
                      }}
                    >
                      {style === 'classic' ? 'Classic' : style === 'bars' ? 'Bars' : 'None'}
                    </button>
                  ))}
                </div>
                <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                {/* Inline diff highlighting */}
                <div style={{ padding: '4px 14px 2px', fontSize: 11, fontWeight: 600, color: 'var(--text-3)' }}>Inline diff</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '2px 14px 3px' }}>
                  {(['word-alt', 'word', 'char', 'none'] as const).map((style) => (
                    <button
                      key={style}
                      type="button"
                      className="brumby-hover-control"
                      onClick={() => {
                        setDiffOptions((prev) => ({ ...prev, inlineDiffStyle: style }))
                        setViewDropdownOpen(false)
                      }}
                      style={{
                        padding: '4px 8px',
                        borderRadius: 4,
                        background: diffOptions.inlineDiffStyle === style ? 'var(--surface-3)' : 'transparent',
                        border: '1px solid transparent',
                        cursor: 'pointer',
                        color: diffOptions.inlineDiffStyle === style ? 'var(--text)' : 'var(--text-2)',
                        fontSize: 11,
                      }}
                    >
                      {style === 'word-alt' ? 'Word (alt)' : style === 'word' ? 'Word' : style === 'char' ? 'Character' : 'None'}
                    </button>
                  ))}
                </div>
                <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                {/* Display toggles */}
                <div style={{ padding: '4px 14px 2px', fontSize: 11, fontWeight: 600, color: 'var(--text-3)' }}>Display</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0, padding: '0 6px' }}>
                  {(
                    [
                      {
                        key: 'backgrounds',
                        label: 'Backgrounds',
                        active: diffOptions.showBackgrounds,
                        toggle: () => setDiffOptions((prev) => ({ ...prev, showBackgrounds: !prev.showBackgrounds })),
                      },
                      { key: 'wrap', label: 'Wrap', active: diffOptions.wrap, toggle: () => setDiffOptions((prev) => ({ ...prev, wrap: !prev.wrap })) },
                      {
                        key: 'lineNumbers',
                        label: 'Line numbers',
                        active: diffOptions.showLineNumbers,
                        toggle: () => setDiffOptions((prev) => ({ ...prev, showLineNumbers: !prev.showLineNumbers })),
                      },
                      {
                        key: 'hunkHeaders',
                        label: 'Hunk headers',
                        active: diffOptions.showHunkHeaders,
                        toggle: () => setDiffOptions((prev) => ({ ...prev, showHunkHeaders: !prev.showHunkHeaders })),
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      className="brumby-hover-control"
                      onClick={opt.toggle}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '5px 8px',
                        background: 'transparent',
                        border: 0,
                        cursor: 'pointer',
                        color: opt.active ? 'var(--cyan)' : 'var(--text-2)',
                        fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                        fontSize: 10,
                        textAlign: 'left',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {opt.active ? '☑' : '☐'} {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="brumby-reader-toolbar-group" role="group" aria-label="Transcript actions">
          {/* ··· actions dropdown — session actions */}
          {
            <div ref={actionsDropdownRef} style={{ position: 'relative', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => {
                  setActionsDropdownOpen((v) => !v)
                  setViewDropdownOpen(false)
                }}
                aria-label="More actions"
                aria-expanded={actionsDropdownOpen}
                className="brumby-hover-control brumby-ghost"
                style={{
                  height: 26,
                  padding: '0 10px',
                  borderRadius: 5,
                  cursor: 'pointer',
                  background: actionsDropdownOpen ? 'var(--surface-3)' : 'transparent',
                  border: '1px solid transparent',
                  color: 'var(--text-2)',
                  fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                  fontSize: 13,
                }}
              >
                ···
              </button>
              {actionsDropdownOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: 32,
                    right: 0,
                    zIndex: 60,
                    background: 'var(--surface-2)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: '10px 0',
                    minWidth: 160,
                    boxShadow: '0 4px 24px rgba(0,0,0,0.35)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 0,
                  }}
                >
                  <div className="brumby-header-menu-list">
                    {compactHeader && shellSlot && (
                      <button
                        type="button"
                        className="brumby-hover-control"
                        onClick={() => {
                          setShowWidgets((value) => !value)
                          setActionsDropdownOpen(false)
                        }}
                      >
                        {showWidgets ? 'Hide workspace bar' : 'Show workspace bar'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="brumby-hover-control"
                      onClick={() => {
                        setActionsDropdownOpen(false)
                        setViewDropdownOpen(true)
                      }}
                    >
                      View settings…
                    </button>
                    <div className="brumby-header-menu-toggles">
                      <RenderFontToggle />
                      <CodeThemeToggle />
                    </div>
                    {!isProject && onToggleMaximized ? (
                      <button
                        type="button"
                        className="brumby-hover-control"
                        onClick={() => {
                          setActionsDropdownOpen(false)
                          onToggleMaximized()
                        }}
                      >
                        <Maximize2 size={13} aria-hidden="true" />
                        Maximize transcript
                      </button>
                    ) : null}
                    {onToggleRightPanel ? (
                      <button
                        type="button"
                        className="brumby-hover-control"
                        onClick={() => {
                          setActionsDropdownOpen(false)
                          onToggleRightPanel()
                        }}
                      >
                        <PanelRight size={13} aria-hidden="true" />
                        {rightPanelOpen ? 'Hide right panel' : 'Show right panel'}
                      </button>
                    ) : null}
                    {!isProject && onEnterFullscreen ? (
                      <button
                        type="button"
                        className="brumby-hover-control"
                        onClick={() => {
                          setActionsDropdownOpen(false)
                          onEnterFullscreen()
                        }}
                      >
                        <Fullscreen size={13} aria-hidden="true" />
                        Enter fullscreen
                      </button>
                    ) : null}
                    <hr />
                    {pluginCommandButtons(false, () => setActionsDropdownOpen(false))}
                    <Link href="/analytics" transitionTypes={['route']} className="brumby-hover-control" title="Cross-session analytics">
                      Analytics
                    </Link>
                    {!isProject && session ? <hr /> : null}
                  </div>
                  {!isProject && session && (
                    <>
                      {session?.provider !== 'copilot' && (
                        <button
                          type="button"
                          className="brumby-hover-control"
                          onClick={() => {
                            void handleFork()
                            setActionsDropdownOpen(false)
                          }}
                          disabled={forking}
                          style={{
                            padding: '7px 14px',
                            background: 'transparent',
                            border: 0,
                            cursor: forking ? 'not-allowed' : 'pointer',
                            color: 'var(--text-2)',
                            fontSize: 12,
                            textAlign: 'left',
                            opacity: forking ? 0.5 : 1,
                          }}
                        >
                          {forking ? 'Forking…' : 'Fork session'}
                        </button>
                      )}
                      {cliCommand && (
                        <div ref={cliPopoverRef} style={{ position: 'relative' }}>
                          <button
                            type="button"
                            className="brumby-hover-control"
                            onClick={() => setCliPopoverOpen((v) => !v)}
                            style={{
                              width: '100%',
                              padding: '7px 14px',
                              background: cliPopoverOpen ? 'rgba(56,217,245,0.08)' : 'transparent',
                              border: 0,
                              cursor: 'pointer',
                              color: cliPopoverOpen ? 'var(--cyan)' : 'var(--text-2)',
                              fontSize: 12,
                              textAlign: 'left',
                            }}
                          >
                            Resume in CLI
                          </button>
                          {cliPopoverOpen && (
                            <div
                              style={{
                                position: 'absolute',
                                top: 0,
                                right: 170,
                                zIndex: 70,
                                background: 'var(--surface-2)',
                                border: '1px solid var(--border)',
                                borderRadius: 8,
                                padding: '10px 12px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 8,
                                minWidth: 320,
                                boxShadow: '0 4px 24px rgba(0,0,0,0.35)',
                              }}
                            >
                              <code
                                style={{
                                  fontSize: 11,
                                  fontFamily: "'IBM Plex Mono', monospace",
                                  color: 'var(--cyan)',
                                  wordBreak: 'break-all',
                                  userSelect: 'all',
                                }}
                              >
                                {cliCommand}
                              </code>
                              <button
                                type="button"
                                className="brumby-hover-control"
                                style={{
                                  alignSelf: 'flex-end',
                                  height: 24,
                                  fontSize: 11,
                                  padding: '0 10px',
                                  cursor: 'pointer',
                                  background: 'rgba(56,217,245,0.07)',
                                  border: '1px solid rgba(56,217,245,0.25)',
                                  borderRadius: 4,
                                  color: 'var(--cyan)',
                                  fontFamily: "'IBM Plex Sans', system-ui, sans-serif",
                                }}
                                onClick={() => {
                                  void navigator.clipboard.writeText(cliCommand)
                                  setCliPopoverOpen(false)
                                  setActionsDropdownOpen(false)
                                }}
                              >
                                Copy
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                      <button
                        type="button"
                        className="brumby-hover-control"
                        onClick={() => {
                          void handleExport()
                          setActionsDropdownOpen(false)
                        }}
                        disabled={exporting}
                        style={{
                          padding: '7px 14px',
                          background: 'transparent',
                          border: 0,
                          cursor: exporting ? 'not-allowed' : 'pointer',
                          color: 'var(--text-2)',
                          fontSize: 12,
                          textAlign: 'left',
                          opacity: exporting ? 0.6 : 1,
                        }}
                      >
                        {exporting ? 'Exporting…' : 'Export'}
                      </button>
                      {activeProvider === 'opencode' && (
                        <>
                          {sessionCapabilities?.shareSession && (
                            <button
                              type="button"
                              className="brumby-hover-control"
                              onClick={() => {
                                void runSessionAction('share')
                                setActionsDropdownOpen(false)
                              }}
                              disabled={!!sessionActionLoading}
                              style={{
                                padding: '7px 14px',
                                background: 'transparent',
                                border: 0,
                                cursor: 'pointer',
                                color: 'var(--text-2)',
                                fontSize: 12,
                                textAlign: 'left',
                                opacity: sessionActionLoading ? 0.55 : 1,
                              }}
                            >
                              Share
                            </button>
                          )}
                          {sessionCapabilities?.unshareSession && (
                            <button
                              type="button"
                              className="brumby-hover-control"
                              onClick={() => {
                                void runSessionAction('unshare')
                                setActionsDropdownOpen(false)
                              }}
                              disabled={!!sessionActionLoading}
                              style={{
                                padding: '7px 14px',
                                background: 'transparent',
                                border: 0,
                                cursor: 'pointer',
                                color: 'var(--text-2)',
                                fontSize: 12,
                                textAlign: 'left',
                                opacity: sessionActionLoading ? 0.55 : 1,
                              }}
                            >
                              Unshare
                            </button>
                          )}
                          {sessionCapabilities?.summarizeSession && (
                            <button
                              type="button"
                              className="brumby-hover-control"
                              onClick={() => {
                                void runSessionAction('summarize')
                                setActionsDropdownOpen(false)
                              }}
                              disabled={!!sessionActionLoading}
                              style={{
                                padding: '7px 14px',
                                background: 'transparent',
                                border: 0,
                                cursor: 'pointer',
                                color: 'var(--text-2)',
                                fontSize: 12,
                                textAlign: 'left',
                                opacity: sessionActionLoading ? 0.55 : 1,
                              }}
                            >
                              Summarize
                            </button>
                          )}
                          {sessionCapabilities?.unrevertSession && (
                            <button
                              type="button"
                              className="brumby-hover-control"
                              onClick={() => {
                                void runSessionAction('unrevert')
                                setActionsDropdownOpen(false)
                              }}
                              disabled={!!sessionActionLoading}
                              style={{
                                padding: '7px 14px',
                                background: 'transparent',
                                border: 0,
                                cursor: 'pointer',
                                color: 'var(--text-2)',
                                fontSize: 12,
                                textAlign: 'left',
                                opacity: sessionActionLoading ? 0.55 : 1,
                              }}
                            >
                              Unrevert
                            </button>
                          )}
                        </>
                      )}
                      {sessionCapabilities?.deleteSession && (
                        <>
                          <div style={{ height: 1, background: 'var(--border)', margin: '4px 0' }} />
                          <button
                            type="button"
                            className="brumby-hover-control"
                            onClick={() => {
                              void handleDeleteSession()
                              setActionsDropdownOpen(false)
                            }}
                            disabled={deleting}
                            style={{
                              padding: '7px 14px',
                              background: 'transparent',
                              border: 0,
                              cursor: deleting ? 'not-allowed' : 'pointer',
                              color: deleting ? 'var(--red, #f87171)' : 'rgba(248,113,113,0.8)',
                              fontSize: 12,
                              textAlign: 'left',
                              opacity: deleting ? 0.55 : 1,
                            }}
                          >
                            {deleting ? 'Deleting…' : 'Delete session'}
                          </button>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          }

          {/* Live follow toggle — the dot is the live indicator, the button is the control */}
          <Button
            onClick={toggleLiveFollow}
            aria-label={autoFollow ? 'Pause live follow' : 'Resume live follow'}
            title={autoFollow ? 'Following new messages — click to pause' : 'Paused — click to follow new messages'}
            aria-pressed={autoFollow}
            variant="outline"
            size="sm"
            className="brumby-hover-control brumby-ghost brumby-compact-follow"
            style={{
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              height: 26,
              padding: '0 10px',
              borderRadius: 999,
              border: `1px solid ${autoFollow ? 'rgba(45,212,160,0.26)' : 'var(--border)'}`,
              background: autoFollow ? 'rgba(45,212,160,0.10)' : 'transparent',
              color: autoFollow ? 'var(--green)' : 'var(--text-3)',
              fontSize: 12,
              cursor: 'pointer',
            }}
          >
            <span
              aria-hidden
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: autoFollow ? 'var(--green)' : 'var(--text-3)',
                display: 'inline-block',
                animation: autoFollow ? 'live-pulse 2.5s ease-in-out infinite' : undefined,
              }}
            />
            {compactHeader ? (autoFollow ? null : 'Follow live') : autoFollow ? 'Live' : 'Paused'}
          </Button>
        </div>
      </div>
    </div>
  )
  return (
    <>
      {viewStudioOpen ? <WebViewStudio library={viewLibrary} apply={applyView} onClose={() => setViewStudioOpen(false)} /> : null}
      {compactHeader && shellSlot && !showWidgets && toolbar ? <PageMark name="hide-workspace-bar" /> : null}
      {headerSlot && toolbar ? createPortal(toolbar, headerSlot) : toolbar}
    </>
  )
}
