// A transcript view is data. Every view the `v` menu lists used to be a
// bundle of choices decided by `transcriptView === '…'` checks spread across
// the reader, the card and the composer; this record is those choices, one
// field each, and the built-in views are presets of it. A custom view is a
// built-in base plus the fields the user changed (stored as that diff, so a
// preset that improves carries its views along).
//
// No React and no Node imports: lib/tuiState.ts validates stored views with it.
import type { SubagentGlyphSet } from '../lib/subagentActivity'
import type { TuiDensity, TuiTranscriptView } from './theme'

export type ViewFlow = 'cards' | 'stream'
export type ViewCursor = 'card' | 'none'
export type ViewComposer = 'docked' | 'inline'
export type ViewCardFilter = 'all' | 'prose' | 'no-system' | 'prompts'
export type ViewToolGrouping = 'none' | 'agents' | 'stream'
export type ViewAgentCards = 'none' | 'operational' | 'all'
/** Which cards start open: none of the tools, only diffs, diffs and tool output, or every card. */
export type ViewFoldDefault = 'default' | 'diffs-open' | 'tools-open' | 'expand-all'
export type ViewTurnBoundaries = 'rules' | 'summary-only' | 'summary-line' | 'varied-line' | 'timed-line' | 'gaps' | 'none'
export type ViewMessageLayout = 'markers' | 'continuous' | 'bubbles'
// Window border glyphs (tui/opentui/borderThemes.ts draws them); 'none' hides borders.
export const VIEW_BORDER_THEMES = ['square', 'rounded', 'heavy', 'double', 'mixed', 'dashed', 'heavy-dashed', 'dotted', 'ascii'] as const
export type ViewBorderTheme = (typeof VIEW_BORDER_THEMES)[number]
export type ViewIconSet = 'standard' | 'nerd-font' | 'powerline' | 'diamond' | 'slant' | 'pixel' | 'flame'
export type ViewScrollbarStyle = 'solid' | 'thin' | 'pill' | 'dotted' | 'bar' | 'double' | 'ascii'
export type ViewPromptMarker = '❯' | '›' | '>' | '▸' | '$'
/** `tone` picks the glyph from the reply's first line (● result, × error, ▲ system, • text) and lights the cursor card ❯. */
export type ViewReplyMarker = 'blank' | 'tone' | '•' | '●' | '◦' | '·' | '▹'
export type ViewMarkerColor = 'role' | 'plain' | 'cyan'
export type ViewPromptBand = 'ruled' | 'stream' | 'continuous' | 'surface' | 'soft' | 'raised' | 'contrast' | 'faint' | 'plain'
export type ViewThinking = 'tone' | 'muted-italic' | 'amber-italic' | 'compact' | 'details-only' | 'duration'
export type ViewToolRows = 'default' | 'dim' | 'shell-bold' | 'dollar-shell' | 'activity-log' | 'compact-counts' | 'command-previews' | 'tree-previews'
/** How the glyph of a running tool animates: `static` never ticks, so settled cards never re-render. */
export type ViewActivityMarker = 'static' | 'flash' | 'pulse' | 'spinner' | 'fill' | 'dots'
/** Title glyphs of the card-style agents view (strings, so they cannot animate). */
export type ViewAgentToolMarker = '⚙' | '●' | '•' | '▸' | '◆'
export type ViewAgentRunningMarker = '○' | '◐' | '…' | '▸'
export type ViewAgentFailedMarker = '×' | 'X' | '!' | '▲'
export type ViewAgentUserMarker = '▸' | '❯' | '›' | '>' | '$'
export type ViewAgentReplyMarker = '●' | '•' | '◦' | '·' | '▸'
/** The branch glyphs under a grouped tool row and its output. */
export type ViewTreeConnector = 'box' | 'rounded' | 'ascii' | 'arrow'
/** Status glyphs of a stream tool row: succeeded, failed, warned. */
export type ViewStatusOkMarker = '●' | '✓' | '•' | '+'
export type ViewStatusFailedMarker = '×' | '✗' | '!' | 'x'
export type ViewStatusWarnMarker = '▲' | '△' | '!' | '~'
/** The glyph that marks the card under the cursor: on stream rows, and on card titles. */
export type ViewCursorMarker = '❯' | '>' | '▶' | '›'
export type ViewCardSelectedMarker = ':' | '+' | '•' | '*'
/** Glyphs of a compact thinking row: expanded and folded. */
export type ViewThinkingFold = 'chevron' | 'triangle' | 'sign' | 'circle'
/** What replaces the end of a card title that does not fit. */
export type ViewTruncationMarker = '…' | '...' | '⋯' | '~'
/** The frame set of the composer's waiting spinner and the idle ticker; `auto` picks one per session. */
export type ViewSpinnerFrames = 'auto' | 'braille' | 'sweep' | 'circle' | 'arc' | 'quadrant' | 'ascii' | 'dots'
/** The line drawn between turns and around a compaction notice. */
export type ViewTurnRuleGlyph = '─' | '━' | '═' | '-' | '·'
/** The `+`/`-` column of a diff drawn in the transcript. */
export type ViewDiffMarkers = 'plain' | 'bars' | 'arrows' | 'dots'
/** `auto` keeps each place's own habit: 24-hour message times, the locale's turn-summary time. */
export type ViewTimeFormat = 'auto' | '24h' | '12h'
/** The colour of a tool's name and marker: a colour per tool, one accent, or plain text. */
export type ViewToolColors = 'themed' | 'accent' | 'mono'
/** Border drawn around a card outside the stream views, and the bar left of your prompts. */
export type ViewCardBorder = 'single' | 'rounded' | 'double' | 'heavy'
/** Task-list checkboxes in rendered markdown. */
export type ViewTaskMarkers = 'box' | 'brackets' | 'circles'
/** How a folded tool row spells the tool's name. */
export type ViewToolLabels = 'default' | 'title' | 'upper' | 'lower'
/** Session-rail glyphs: the selected-row bar, activity, pin, settled and fold marks. */
export type ViewRailSelectedMarker = '▎' | '▌' | '▶' | '│'
export type ViewRailActivityGlyphs = 'default' | 'plain' | 'bright'
export type ViewRailPinGlyphs = 'stars' | 'dots' | 'diamonds'
export type ViewRailSettledMarker = '✓' | '✔' | '●' | 'x'
export type ViewRailFoldMarkers = 'triangles' | 'chevrons' | 'signs'
/** The glyph before the composer's text; `auto` is `❯` while focused and `›` otherwise. */
export type ViewComposerPrompt = 'auto' | '❯' | '>' | '›' | '$'
/** The permission-mode mark in the composer's border: the Claude Code style, arrows, or words only. */
export type ViewPermissionGlyphs = 'default' | 'arrows' | 'none'
export type ViewRailSnoozeMarker = 'z' | '☾' | '◷'
/** The glyph leading the composer's turn status; `auto` follows the status style (▌ rail, ● dot). */
export type ViewComposerStatusMarker = 'auto' | '▌' | '●' | '◆' | '›'
export type ViewQueueMarker = 'numbers' | 'bullets' | 'arrows'
export type ViewTaskFold = 'triangles' | 'chevrons' | 'signs'
export type ViewRailTitle = 'sessions' | 'chats' | 'threads' | 'work'
export type ViewRailSortLabels = 'words' | 'short' | 'icon'
export type ViewDateLabels = 'words' | 'upper' | 'short'
export type ViewSubagentGlyphs = SubagentGlyphSet
/** Where a session's sub-agents are named: a row over the transcript, or a list under the composer. */
export type ViewAgentList = 'strip' | 'list' | 'none'
export type ViewStickyPromptLabel = 'prompt' | 'bar' | 'none'
/** How far one wheel tick moves a transcript. */
/** Whether a transcript sticks to the newest output, or stays where it is until you scroll. */
/** How often streamed text is drawn in the terminal. Auto follows the terminal (about every 16ms, slower on Windows Terminal). */
export type ViewStreamRefresh = 'auto' | 'fast' | 'smooth' | 'relaxed' | 'slow'
/** Behaviour: how much the app reads ahead, how often it polls and how fast it animates. Each default is what shipped. */
export type ViewPrefetch = 'off' | 'next' | 'near' | 'default'
export type ViewOpenDelay = 'instant' | 'default' | 'patient'
export type ViewAnimationSpeed = 'slow' | 'default' | 'fast'
export type ViewDoubleClick = 'quick' | 'default' | 'relaxed'
export type ViewNotifyAfter = 'never' | '4s' | 'default' | '30s' | '2m'
export type ViewPollRate = 'fast' | 'default' | 'slow'
/** The wording of the app's own status text: full sentences, or brief forms. */
export type ViewWording = 'default' | 'brief'
export type ViewFleetLabel = 'fleet' | 'agents' | 'none'
export type ViewComposerPlaceholder = 'default' | 'minimal' | 'none'
export type ViewStreamReveal = 'live' | 'lines' | 'paragraphs' | 'steps'
export type ViewToolsRow = 'all' | 'running' | 'count' | 'off'
export type ViewToolsLatest = 'all' | '3' | '1'
export type ViewToolsLabel = 'default' | 'running' | 'none'
export type ViewToolsMarks = 'default' | 'ascii' | 'none'
export type ViewToolsSeparator = 'spaces' | 'dots' | 'bars'
export type ViewFollowOutput = 'follow' | 'manual'
export type ViewWheelScroll = 'accelerated' | 'steady' | 'fast' | 'gentle'
export type ViewPromptRuleStyle = 'heavy' | 'single' | 'double'
/** Blank rows between stream cards; `auto` follows the density. */
export type ViewCardGap = 'auto' | 'none' | 'tight' | 'loose'
/** Tints every marker not already coloured by state; `default` leaves them to the view. */
export type ViewMarkerAccent = 'default' | 'amber' | 'green' | 'violet' | 'cyan' | 'red'
/** A column cap on stream prose narrower than the transcript width. */
export type ViewProseColumns = 'auto' | '80' | '100' | '120'
/** How wide a stream view's tool rows run: as before (`auto`), as wide as its prose, the whole pane, or a column cap. */
export type ViewToolWidth = 'auto' | 'prose' | 'full' | '80' | '100' | '120'
export type ViewWorkingAnimation = 'spinner' | 'pulse' | 'steady' | 'status-text' | 'flash'
export type ViewTextWidth = 'measure' | 'full'
export type ViewTranscriptWidth = 'readable' | 'centered' | 'full'
export type ViewDiffLayout = 'stack' | 'split'
export type ViewTabStyle = 'chrome' | 'underline' | 'pills' | 'boxed' | 'minimal' | 'windows' | 'powerline' | 'bubbles' | 'slant' | 'pixel' | 'flame'
export type ViewTabWidth = 'fill' | 'fit' | 'compact' | 'wide'
/** A panel background: halfway to the window surface, the surface, the app background, raised, accent-tinted, or deep. */
export const VIEW_SURFACE_FILLS = [
  { value: 'surface', label: 'surface' },
  { value: 'blend', label: 'blend' },
  { value: 'bg', label: 'background' },
  { value: 'raised', label: 'raised' },
  { value: 'tinted', label: 'tinted' },
  { value: 'deep', label: 'deep' },
] as const
export type ViewSurfaceFill = (typeof VIEW_SURFACE_FILLS)[number]['value']

export type ViewSpec = {
  historyBottom: boolean
  neutralSelection: boolean
  providerIcons: boolean
  limitBubbles: boolean
  attachmentLabels: boolean
  tightTools: boolean
  mutedTools: boolean
  singlePaneTitle: boolean
  currentTarget: boolean
  briefHints: boolean
  viewTheme: string | null
  centerWelcome: boolean
  compactHeader: boolean
  centeredWidth: 'auto' | '640' | '736' | '840' | '960' | '1040'
  selectedTab: 'auto' | 'filled' | 'accent' | 'text'
  cardMetadata: 'all' | 'project' | 'title'
  sidebarFooter: 'all' | 'essential' | 'hidden'
  recentExpanded: boolean
  settledExpanded: boolean
  promptShape: 'bubble' | 'compact' | 'band'
  proseSize: 'auto' | '13' | '14' | '15' | '16' | '18'
  proseLeading: 'auto' | '1.35' | '1.5' | '1.65' | '1.8'
  composerRadius: 'auto' | '0' | '6' | '12' | '16' | '24'
  compactTools: boolean
  iconToolbar: boolean
  reviewTabs: boolean
  activitySidebar: boolean
  sessionCards: boolean
  groupActivity: boolean
  compactComposer: boolean
  systemTypography: boolean
  groupImportedTools: boolean
  terminalText: boolean
  paddedPrompts: boolean
  terminalCode: boolean
  innerTables: boolean
  /** Fenced code: as the renderer always drew it, or on a panel under its language. */
  codeBlocks: 'plain' | 'card'
  /** `records` gives each row a panel of labelled values; `auto` does that only when the columns would be too narrow. */
  tableLayout: 'grid' | 'records' | 'auto'
  /** File edits and every other finished tool join the counted summary. */
  foldSteps: boolean
  singleRowComposer: boolean
  focusStripe: boolean
  insetPanels: boolean
  hideToolbar: boolean
  terminalComposer: boolean
  terminalSessionTitle: boolean
  commandDigest: boolean
  timingBeforeReply: boolean
  noticeMarkers: boolean
  detailedEdits: boolean
  neutralEmphasis: boolean
  detailedStrip: boolean
  stripClock: boolean
  stripHost: boolean
  hideIdleStatus: boolean
  hidePrBanner: boolean
  usageBanner: boolean

  // Layout
  flow: ViewFlow
  cursor: ViewCursor
  readerHeader: boolean
  composer: ViewComposer
  idleTicker: boolean
  liveReasoning: boolean
  completedTurnHint: boolean
  appTabs: boolean
  contextSidebar: boolean
  /** A prompt navigation bar above the transcript, tracking the turn on screen (in place of the floating sticky prompt). */
  promptNavigation: boolean
  /** The transcript's scrollbar: with the prompt/error/result markers, plain, or none. */
  scrollbar: 'markers' | 'plain' | 'hidden'
  scrollbarStyle: ViewScrollbarStyle
  /** The scrollbar's prompt markers jump to their card when clicked. */
  scrollMarkerJump: boolean
  // Content
  cardFilter: ViewCardFilter
  toolGrouping: ViewToolGrouping
  agentCards: ViewAgentCards
  foldDefault: ViewFoldDefault
  dimAutoFolded: boolean
  turnBoundaries: ViewTurnBoundaries
  turnFooter: boolean
  showThinking: boolean
  showClaudeSummaries: boolean
  showBackgroundNotifications: boolean
  showSubagents: boolean
  /** Day separators and time-gap rules. */
  timeMarkers: boolean
  // Style
  iconSet: ViewIconSet
  toolbarIconSet: ViewIconSet | null
  transcriptIconSet: ViewIconSet | null
  scrollbarIconSet: ViewIconSet | null
  windowIconSet: ViewIconSet | null
  popupIconSet: ViewIconSet | null
  workspaceIconSet: ViewIconSet | null
  messageLayout: ViewMessageLayout
  promptMarker: ViewPromptMarker
  replyMarker: ViewReplyMarker
  markerColor: ViewMarkerColor
  promptBand: ViewPromptBand
  promptRule: boolean
  userBold: boolean
  thinking: ViewThinking
  toolRows: ViewToolRows
  activityMarker: ViewActivityMarker
  turnRuleGlyph: ViewTurnRuleGlyph
  diffMarkers: ViewDiffMarkers
  toolHints: boolean
  timeFormat: ViewTimeFormat
  toolColors: ViewToolColors
  toolLabels: ViewToolLabels
  cardBorder: ViewCardBorder
  promptRuleStyle: ViewPromptRuleStyle
  taskMarkers: ViewTaskMarkers
  tableBorder: ViewCardBorder
  hangIndent: boolean
  cardGap: ViewCardGap
  markerAccent: ViewMarkerAccent
  proseColumns: ViewProseColumns
  toolWidth: ViewToolWidth
  cursorMarker: ViewCursorMarker
  cardCursorMarker: ViewCursorMarker
  cardSelectedMarker: ViewCardSelectedMarker
  thinkingFold: ViewThinkingFold
  truncationMarker: ViewTruncationMarker
  spinnerFrames: ViewSpinnerFrames
  treeConnector: ViewTreeConnector
  statusOkMarker: ViewStatusOkMarker
  statusFailedMarker: ViewStatusFailedMarker
  statusWarnMarker: ViewStatusWarnMarker
  agentToolMarker: ViewAgentToolMarker
  agentRunningMarker: ViewAgentRunningMarker
  agentFailedMarker: ViewAgentFailedMarker
  agentUserMarker: ViewAgentUserMarker
  agentReplyMarker: ViewAgentReplyMarker
  promptTimestamps: boolean
  replyTimestamps: boolean
  diffPreview: boolean
  textWidth: ViewTextWidth
  // Composer
  /** The live reply's text above the composer while it streams (the stream views draw it in the transcript). */
  liveText: boolean
  /** The dock's border title: who the draft goes to. */
  composerTitle: boolean
  /** The turn-status row above the composer: a ▌ rail on a raised band, or a ● dot inline with the text. */
  composerStatus: 'rail' | 'dot'
  workingAnimation: ViewWorkingAnimation
  composerBorder: 'rounded' | 'square' | 'heavy' | 'rules'
  /** The dock's resting height: grows with the draft, or keeps a floor of rows. */
  composerSize: 'auto' | 'compact' | 'tall'
  /** The dock spans the terminal, or only the reader column beside the rail. */
  composerWidth: 'full' | 'reader'
  composerIconSet: ViewIconSet | null
  composerPrompt: ViewComposerPrompt
  railTitle: ViewRailTitle
  railSnoozeMarker: ViewRailSnoozeMarker
  composerStatusMarker: ViewComposerStatusMarker
  queueMarker: ViewQueueMarker
  taskFold: ViewTaskFold
  railSortLabels: ViewRailSortLabels
  dateLabels: ViewDateLabels
  subagentGlyphs: ViewSubagentGlyphs
  agentList: ViewAgentList
  /** Says how many background agents are still at work once the turn has ended. */
  agentWaiting: boolean
  stickyPromptLabel: ViewStickyPromptLabel
  wheelScroll: ViewWheelScroll
  followOutput: ViewFollowOutput
  toolsRow: ViewToolsRow
  toolsLatest: ViewToolsLatest
  toolsLabel: ViewToolsLabel
  toolsMarks: ViewToolsMarks
  toolsSeparator: ViewToolsSeparator
  fleetLabel: ViewFleetLabel
  composerPlaceholder: ViewComposerPlaceholder
  wording: ViewWording
  prefetch: ViewPrefetch
  openDelay: ViewOpenDelay
  idleTickerSpeed: ViewAnimationSpeed
  workingSpeed: ViewAnimationSpeed
  doubleClick: ViewDoubleClick
  notifyAfter: ViewNotifyAfter
  gitPoll: ViewPollRate
  livePoll: ViewPollRate
  streamRefresh: ViewStreamRefresh
  streamReveal: ViewStreamReveal
  permissionGlyphs: ViewPermissionGlyphs
  railSelectedMarker: ViewRailSelectedMarker
  railActivityGlyphs: ViewRailActivityGlyphs
  railPinGlyphs: ViewRailPinGlyphs
  railSettledMarker: ViewRailSettledMarker
  railFoldMarkers: ViewRailFoldMarkers
  // The status strip on the composer's bottom border. A permission mode or a
  // provider mode other than the default is always shown.
  stripBadge: 'filled' | 'brackets' | 'dot' | 'text' | 'off'
  stripSeparator: '·' | '•' | '│' | '|' | '/' | '›' | '❯' | 'space'
  stripColor: 'default' | 'muted' | 'accent' | 'bright'
  stripLabels: 'full' | 'short' | 'none'
  stripContextStyle: 'default' | 'percent' | 'bar'
  /** Which comes first. A permission-mode warning leads either way. */
  stripOrder: 'settings' | 'location'
  stripFolderStyle: 'name' | 'parent'
  stripModel: boolean
  stripEffort: boolean
  /** A context or plan-limit meter that needs attention is shown even when off. */
  stripContext: boolean
  stripCost: boolean
  stripFolder: boolean
  stripGit: 'full' | 'branch' | 'off'
  /** Plan windows. One at 75% or more is shown whatever this says. */
  stripLimits: 'tightest' | 'all' | 'off'
  stripPr: boolean
  stripTokens: boolean
  stripCache: boolean
  stripLines: boolean
  stripDuration: boolean
  /** Readings plugins add to the strip (`stripItems` in a plugin manifest). */
  stripPlugins: boolean
  /** Two rows give the plan limits, pull request and session readings a row of their own. */
  stripRows: 'one' | 'two'
  /** The idle key hints at the strip's right end. */
  stripHints: boolean
  /** Whether stats lead on the left or key hints lead on the left (with stats right-aligned). */
  stripLayout: 'stats-left' | 'hints-left'
  // Tabs: how the session tab strip draws.
  tabStyle: ViewTabStyle
  workspaceSwitcher: boolean
  workspaceTabStyle: 'standard' | 'powerline' | 'bubbles' | 'slant' | 'pixel' | 'flame' | null
  tabIconSet: ViewIconSet | null
  tabWidth: ViewTabWidth
  tabClose: 'active' | 'all' | 'never'
  tabNumbers: boolean
  tabIcons: 'status' | 'provider' | 'none'
  tabSeparators: boolean
  tabTitle: 'title' | 'folder' | 'folder-title'
  /** What the strip behind inactive tabs is painted: halfway to the window surface, the surface, or the app background. */
  tabStripFill: ViewSurfaceFill
  /** How an inactive tab under the pointer is marked. */
  tabHover: 'tint' | 'pill' | 'raise' | 'underline' | 'text' | 'accent' | 'none'
  /** Draw the active tab (or every tab's provider initial) in its provider's colour. */
  tabAccent: 'off' | 'active' | 'all'
  /** A mark on tabs whose turn is running or finished unread. */
  tabActivity: 'spinner' | 'dot' | 'off'
  /** Tabs past the strip: scroll arrows, or a +N button that opens the tab list. */
  tabOverflow: 'scroll' | 'more'
  /** Where a long title is cut. */
  tabTruncate: 'end' | 'middle'
  // Panels: null keeps whatever the app has. Pins hold while the view is
  // shown; "on entering" values are applied when the view is chosen.
  sessionRail: boolean | null
  railIconSet: ViewIconSet | null
  sidebarView: 'sessions' | 'coordinator' | null
  /** How the sessions list is drawn: the rail's own rows, or an editor's file explorer. */
  railStyle: 'standard' | 'explorer'
  /** Split the rail into sections picked from an activity bar at its foot or head. */
  railSections: 'off' | 'bottom' | 'top'
  /** What the session rail is painted: the window surface, or one of the strip fills. */
  railFill: ViewSurfaceFill
  /** What transcript windows are painted, from the same fills as the rail. */
  transcriptFill: ViewSurfaceFill
  /** What the docked composer is painted, from the same fills. */
  composerFill: ViewSurfaceFill
  tabs: boolean | null
  tabOrientation: 'horizontal' | 'vertical' | null
  focusMode: boolean | null
  borders: boolean | null
  /** The glyphs every plain window border is drawn with; 'none' hides borders altogether. */
  borderTheme: ViewBorderTheme | 'none'
  fleetStrip: boolean | null
  taskPanel: 'open' | 'closed' | null
  /** 'closed', or a side-panel surface kind (built-in or a plugin's) to open. */
  sidePanel: string | null
  sidePanelPlacement: 'right' | 'bottom' | null
  // Overrides: null keeps the global setting.
  density: TuiDensity | null
  transcriptWidth: ViewTranscriptWidth | null
  showToolCalls: boolean | null
  diffLayout: ViewDiffLayout | null
  lightweight: boolean | null
  stickyHeaders: boolean | null
}

export type ViewSpecKey = keyof ViewSpec

/** What a card needs of a view. Identity is stable per spec (see `viewCardStyle`). */
export type ViewCardStyle = Pick<
  ViewSpec,
  | 'foldSteps'
  | 'commandDigest'
  | 'noticeMarkers'
  | 'detailedEdits'
  | 'neutralEmphasis'
  | 'terminalText'
  | 'paddedPrompts'
  | 'limitBubbles'
  | 'attachmentLabels'
  | 'tightTools'
  | 'mutedTools'
  | 'promptShape'
  | 'iconSet'
  | 'messageLayout'
  | 'promptMarker'
  | 'replyMarker'
  | 'markerColor'
  | 'promptBand'
  | 'promptRule'
  | 'userBold'
  | 'thinking'
  | 'toolRows'
  | 'activityMarker'
  | 'turnRuleGlyph'
  | 'diffMarkers'
  | 'toolHints'
  | 'timeFormat'
  | 'toolColors'
  | 'toolLabels'
  | 'cardBorder'
  | 'promptRuleStyle'
  | 'taskMarkers'
  | 'tableBorder'
  | 'hangIndent'
  | 'cardGap'
  | 'markerAccent'
  | 'proseColumns'
  | 'toolWidth'
  | 'cursorMarker'
  | 'cardCursorMarker'
  | 'cardSelectedMarker'
  | 'thinkingFold'
  | 'truncationMarker'
  | 'treeConnector'
  | 'statusOkMarker'
  | 'statusFailedMarker'
  | 'statusWarnMarker'
  | 'agentToolMarker'
  | 'agentRunningMarker'
  | 'agentFailedMarker'
  | 'agentUserMarker'
  | 'agentReplyMarker'
  | 'promptTimestamps'
  | 'replyTimestamps'
  | 'diffPreview'
  | 'textWidth'
> & {
  /** Turn rules drawn between messages (false drops `turn` landmarks; `break` gaps stay). */
  turnRules: boolean
  plainTurnSummary?: boolean | 'clock' | 'varied'
}

// ── built-in presets ───────────────────────────────────────────────────────

// These presentation options have the same meaning on every base, including plugin views.
export const PRESENTATION_DEFAULTS = {
  groupImportedTools: false,
  terminalText: false,
  paddedPrompts: false,
  hideToolbar: false,
  terminalComposer: false,
  terminalSessionTitle: false,
  commandDigest: false,
  timingBeforeReply: false,
  noticeMarkers: false,
  detailedEdits: false,
  neutralEmphasis: false,
  detailedStrip: false,
  stripClock: false,
  stripHost: false,
  hideIdleStatus: false,
  hidePrBanner: false,
  codeBlocks: 'plain',
  tableLayout: 'grid',
  foldSteps: false,
  singleRowComposer: false,
  terminalCode: false,
  innerTables: false,
  focusStripe: true,
  insetPanels: false,
  historyBottom: false,
  neutralSelection: false,
  providerIcons: false,
  limitBubbles: false,
  attachmentLabels: false,
  tightTools: false,
  mutedTools: false,
  viewTheme: null,
  centerWelcome: false,
  compactHeader: false,
  centeredWidth: 'auto',
  selectedTab: 'auto',
  cardMetadata: 'all',
  sidebarFooter: 'all',
  recentExpanded: false,
  settledExpanded: true,
  promptShape: 'bubble',
  proseSize: 'auto',
  proseLeading: 'auto',
  composerRadius: 'auto',
  compactTools: false,
  iconToolbar: false,
  reviewTabs: false,
  activitySidebar: false,
  sessionCards: false,
  groupActivity: false,
  compactComposer: false,
  systemTypography: false,
  usageBanner: false,
} as const satisfies Partial<ViewSpec>
export const PRESENTATION_KEYS = Object.keys(PRESENTATION_DEFAULTS) as (keyof typeof PRESENTATION_DEFAULTS)[]

const CARDS: ViewSpec = {
  singlePaneTitle: true,
  currentTarget: true,
  briefHints: false,
  ...PRESENTATION_DEFAULTS,
  flow: 'cards',
  cursor: 'card',
  readerHeader: true,
  composer: 'docked',
  idleTicker: true,
  liveReasoning: true,
  completedTurnHint: false,
  appTabs: false,
  contextSidebar: false,
  promptNavigation: false,
  scrollMarkerJump: false,
  scrollbar: 'markers',
  scrollbarStyle: 'solid',
  liveText: true,
  composerTitle: true,
  composerStatus: 'rail',
  workingAnimation: 'spinner',
  composerBorder: 'rounded',
  composerSize: 'auto',
  composerWidth: 'full',
  stripBadge: 'filled',
  stripSeparator: '·',
  stripColor: 'default',
  stripLabels: 'full',
  stripContextStyle: 'default',
  stripOrder: 'settings',
  stripFolderStyle: 'name',
  stripModel: true,
  stripEffort: true,
  stripContext: true,
  stripCost: true,
  stripFolder: true,
  stripGit: 'full',
  stripHints: true,
  stripLayout: 'stats-left',
  stripLimits: 'tightest',
  stripPr: false,
  stripTokens: false,
  stripCache: false,
  stripLines: false,
  stripDuration: false,
  stripPlugins: true,
  stripRows: 'one',
  cardFilter: 'all',
  toolGrouping: 'none',
  agentCards: 'none',
  foldDefault: 'default',
  dimAutoFolded: false,
  turnBoundaries: 'rules',
  turnFooter: false,
  showThinking: true,
  showClaudeSummaries: true,
  showBackgroundNotifications: true,
  showSubagents: true,
  timeMarkers: true,
  iconSet: 'standard',
  messageLayout: 'markers',
  promptMarker: '❯',
  replyMarker: 'tone',
  markerColor: 'role',
  promptBand: 'stream',
  promptRule: true,
  userBold: true,
  thinking: 'tone',
  toolRows: 'default',
  activityMarker: 'static',
  turnRuleGlyph: '─',
  diffMarkers: 'plain',
  toolHints: true,
  timeFormat: 'auto',
  toolColors: 'themed',
  toolLabels: 'default',
  cardBorder: 'single',
  promptRuleStyle: 'heavy',
  taskMarkers: 'box',
  tableBorder: 'single',
  hangIndent: true,
  cardGap: 'auto',
  markerAccent: 'default',
  proseColumns: 'auto',
  toolWidth: 'auto',
  cursorMarker: '❯',
  cardCursorMarker: '>',
  cardSelectedMarker: ':',
  thinkingFold: 'chevron',
  truncationMarker: '…',
  spinnerFrames: 'auto',
  treeConnector: 'box',
  statusOkMarker: '●',
  statusFailedMarker: '×',
  statusWarnMarker: '▲',
  agentToolMarker: '⚙',
  agentRunningMarker: '○',
  agentFailedMarker: '×',
  agentUserMarker: '▸',
  agentReplyMarker: '●',
  promptTimestamps: false,
  replyTimestamps: false,
  diffPreview: true,
  textWidth: 'measure',
  tabStyle: 'chrome',
  workspaceSwitcher: true,
  workspaceTabStyle: null,
  tabWidth: 'fill',
  tabClose: 'active',
  tabNumbers: false,
  tabIcons: 'status',
  tabSeparators: true,
  tabTitle: 'title',
  tabStripFill: 'blend',
  tabHover: 'tint',
  tabAccent: 'off',
  tabActivity: 'spinner',
  tabOverflow: 'scroll',
  tabTruncate: 'end',
  sessionRail: null,
  sidebarView: null,
  railStyle: 'standard',
  railSections: 'off',
  railFill: 'surface',
  transcriptFill: 'surface',
  composerFill: 'surface',
  tabs: null,
  tabOrientation: null,
  focusMode: null,
  borders: null,
  borderTheme: 'square',
  fleetStrip: null,
  taskPanel: null,
  sidePanel: null,
  sidePanelPlacement: null,
  density: null,
  transcriptWidth: null,
  showToolCalls: null,
  diffLayout: null,
  lightweight: null,
  stickyHeaders: null,
  toolbarIconSet: null,
  transcriptIconSet: null,
  scrollbarIconSet: 'standard',
  windowIconSet: null,
  popupIconSet: null,
  workspaceIconSet: null,
  composerIconSet: null,
  tabIconSet: null,
  railIconSet: null,
  railTitle: 'sessions',
  railSnoozeMarker: 'z',
  composerStatusMarker: 'auto',
  queueMarker: 'numbers',
  taskFold: 'triangles',
  railSortLabels: 'words',
  dateLabels: 'words',
  subagentGlyphs: 'default',
  agentList: 'strip',
  agentWaiting: false,
  stickyPromptLabel: 'prompt',
  wheelScroll: 'accelerated',
  followOutput: 'follow',
  toolsRow: 'all',
  toolsLatest: 'all',
  toolsLabel: 'default',
  toolsMarks: 'default',
  toolsSeparator: 'spaces',
  fleetLabel: 'fleet',
  composerPlaceholder: 'default',
  wording: 'default',
  prefetch: 'next',
  openDelay: 'default',
  idleTickerSpeed: 'default',
  workingSpeed: 'default',
  doubleClick: 'default',
  notifyAfter: 'default',
  gitPoll: 'default',
  livePoll: 'default',
  streamRefresh: 'auto',
  streamReveal: 'live',
  composerPrompt: 'auto',
  permissionGlyphs: 'default',
  railSelectedMarker: '▎',
  railActivityGlyphs: 'default',
  railPinGlyphs: 'stars',
  railSettledMarker: '✓',
  railFoldMarkers: 'triangles',
}
const STREAM: ViewSpec = {
  ...CARDS,
  flow: 'stream',
  cardFilter: 'no-system',
  toolGrouping: 'stream',
  agentCards: 'operational',
  liveText: false,
  composerTitle: false,
  composerStatus: 'dot',
  readerHeader: false,
  idleTicker: false,
  liveReasoning: false,
  completedTurnHint: true,
}
const SCROLLBACK: ViewSpec = { ...STREAM, cursor: 'none', turnBoundaries: 'summary-only' }
const SCROLLBACK_CLI: ViewSpec = { ...SCROLLBACK, turnBoundaries: 'gaps', promptRule: false, userBold: false }
const TERMINAL_READER: ViewSpec = {
  ...SCROLLBACK_CLI,
  hideIdleStatus: true,
  hidePrBanner: true,
  groupImportedTools: true,
  viewTheme: 'canvas-slate',
  terminalText: true,
  terminalComposer: true,
  singlePaneTitle: false,
  borders: false,
  tabStyle: 'minimal',
  selectedTab: 'filled',
  tabStripFill: 'bg',
  tabSeparators: false,
  transcriptFill: 'bg',
  scrollbar: 'hidden',
  stickyHeaders: false,
  currentTarget: false,
  composerWidth: 'reader',
  briefHints: true,
  cardGap: 'tight',
  mutedTools: true,
  tightTools: true,
  attachmentLabels: true,
  replyMarker: '•',
  markerColor: 'plain',
}

const QUIET: ViewSpec = {
  ...SCROLLBACK_CLI,
  iconToolbar: true,
  reviewTabs: true,
  activitySidebar: true,
  sessionCards: true,
  sidebarFooter: 'hidden',
  groupActivity: true,
  compactComposer: true,
  systemTypography: true,
  usageBanner: true,
  historyBottom: true,
  neutralSelection: true,
  providerIcons: true,
  limitBubbles: true,
  attachmentLabels: true,
  tightTools: true,
  mutedTools: true,
  singlePaneTitle: false,
  currentTarget: false,
  briefHints: true,
  viewTheme: 'canvas-black',
  centerWelcome: true,
  compactHeader: true,
  centeredWidth: '736',
  selectedTab: 'filled',
  proseSize: '15',
  proseLeading: '1.65',
  compactTools: true,
  messageLayout: 'bubbles',
  promptBand: 'surface',
  timeMarkers: false,
  turnBoundaries: 'none',
  liveReasoning: true,
  completedTurnHint: false,
  proseColumns: '80',
  cardGap: 'loose',
  composerWidth: 'reader',
  stripHints: false,
  stripBadge: 'off',
  stripLabels: 'short',
  stripCost: false,
  stripGit: 'branch',
  tabStyle: 'minimal',
  tabTitle: 'title',
  tabStripFill: 'bg',
  transcriptFill: 'bg',
  borders: false,
  scrollbar: 'hidden',
  stickyHeaders: false,
  toolRows: 'compact-counts',
}
/** The phone app's look (mobile/src/api/look.ts), made only of settings any view can use. */
const PHONE: ViewSpec = {
  ...QUIET,
  viewTheme: null,
  foldSteps: true,
  diffPreview: false,
  showThinking: false,
  noticeMarkers: true,
  codeBlocks: 'card',
  tableLayout: 'auto',
  singleRowComposer: true,
  composerRadius: '24',
  composerBorder: 'rounded',
  proseSize: '16',
  tableBorder: 'rounded',
  cardBorder: 'rounded',
  transcriptWidth: 'centered',
  proseColumns: '100',
  cardGap: 'tight',
  tightTools: false,
}

/**
 * Every built-in view in one table, in menu order: its name, one line for the
 * menu and its spec. The label, menu, description, validation and base lists
 * below are all derived from it, so adding a view is one entry. A view that is
 * not a `base` (ENGINEERING owns its frame and state scope) cannot be the base
 * of a custom view.
 */
const BUILTIN_VIEWS: readonly {
  readonly id: TuiTranscriptView
  readonly label: string
  readonly description: string
  readonly base?: false
  readonly spec: ViewSpec
}[] = [
  { id: 'conversation', label: 'Conversation', description: 'Conversation with technical details folded', spec: { ...CARDS, dimAutoFolded: true } },
  { id: 'full', label: 'Full', description: 'Every transcript card expanded', spec: { ...CARDS, foldDefault: 'expand-all' } },
  { id: 'continue', label: 'Continue', description: 'Focus on the latest continuation', spec: { ...CARDS, cardFilter: 'prose' } },
  { id: 'stream', label: 'Stream', description: 'Chronological Claude-style activity stream', spec: STREAM },
  {
    id: 'agents',
    label: 'Agents',
    description: 'Group tool activity by agent',
    spec: { ...CARDS, composer: 'inline', idleTicker: false, toolGrouping: 'agents', agentCards: 'all', dimAutoFolded: true },
  },
  {
    id: 'chat',
    label: 'Chat',
    description: 'Composer flows inline with the conversation, no dock',
    spec: { ...STREAM, composer: 'inline', readerHeader: true, idleTicker: false, liveReasoning: true, completedTurnHint: false },
  },
  { id: 'quiet', label: 'Quiet', description: 'Centered conversation with right-aligned prompts and a compact dock', spec: QUIET },
  { id: 'phone', label: 'Phone', description: 'The phone app’s look: prompt bubbles, one line per run of steps, code and wide tables as cards', spec: PHONE },
  {
    id: 'transcript',
    label: 'Transcript',
    description: 'One continuous transcript, a rule per message',
    spec: {
      ...STREAM,
      agentCards: 'none',
      readerHeader: true,
      idleTicker: true,
      liveReasoning: true,
      completedTurnHint: false,
      turnBoundaries: 'none',
      turnFooter: true,
      messageLayout: 'continuous',
      promptBand: 'continuous',
      userBold: false,
    },
  },
  { id: 'scrollback', label: 'Scrollback', description: 'One long text transcript that scrolls by line, no card cursor', spec: SCROLLBACK },
  {
    id: 'codex',
    label: 'Codex',
    description: 'Codex CLI-style scrollback with shaded prompts and compact activity',
    spec: {
      ...TERMINAL_READER,
      commandDigest: true,
      timingBeforeReply: true,
      paddedPrompts: true,
      terminalSessionTitle: true,
      stripBadge: 'off',
      stripLabels: 'none',
      stripCost: false,
      stripContext: false,
      stripGit: 'off',
      stripLimits: 'off',
      stripPlugins: false,
      composerPrompt: '›',
      promptMarker: '›',
      promptBand: 'surface',
      toolRows: 'command-previews',
      turnBoundaries: 'timed-line',
      thinking: 'details-only',
      timeMarkers: false,
      density: 'dense',
      textWidth: 'full',
      transcriptWidth: 'full',
      showToolCalls: true,
      workingAnimation: 'status-text',
    },
  },
  {
    id: 'claude-code',
    label: 'Claude',
    description: 'Claude Code-style scrollback with slim prompts and muted tool activity',
    spec: {
      ...TERMINAL_READER,
      viewTheme: 'canvas-graphite',
      terminalCode: true,
      stripClock: true,
      stripHost: true,
      tightTools: false,
      replyMarker: '●',
      noticeMarkers: true,
      detailedEdits: true,
      neutralEmphasis: true,
      promptMarker: '❯',
      promptBand: 'raised',
      composerPrompt: '❯',
      composerBorder: 'rules',
      composerFill: 'bg',
      detailedStrip: true,
      stripOrder: 'location',
      stripSeparator: '/',
      stripBadge: 'off',
      stripLabels: 'none',
      stripDuration: true,
      stripLines: true,
      stripGit: 'branch',
      agentList: 'list',
      agentWaiting: true,
      subagentGlyphs: 'circles',
      groupActivity: true,
      toolRows: 'compact-counts',
      turnBoundaries: 'varied-line',
      thinking: 'compact',
      timeMarkers: false,
      density: 'dense',
      textWidth: 'full',
      transcriptWidth: 'full',
      showToolCalls: true,
      workingAnimation: 'pulse',
    },
  },
  {
    id: 'antigravity',
    label: 'Antigravity',
    description: 'Antigravity CLI-style scrollback with short prompt rules, compact activity and ruled composer',
    spec: {
      ...TERMINAL_READER,
      promptMarker: '>',
      replyMarker: 'blank',
      markerColor: 'cyan',
      promptBand: 'ruled',
      terminalCode: true,
      innerTables: true,
      taskMarkers: 'brackets',
      permissionGlyphs: 'none',
      userBold: true,
      neutralEmphasis: true,
      mutedTools: false,
      composerPrompt: '>',
      composerPlaceholder: 'none',
      composerFill: 'bg',
      stripPlugins: false,
      toolRows: 'activity-log',
      turnBoundaries: 'gaps',
      thinking: 'duration',
      timeMarkers: false,
      completedTurnHint: false,
      stickyHeaders: false,
      density: 'dense',
      textWidth: 'full',
      transcriptWidth: 'full',
      showToolCalls: true,
      workingAnimation: 'spinner',
      composerBorder: 'rules',
      composerTitle: false,
      composerStatus: 'dot',
      stripLayout: 'hints-left',
      stripBadge: 'off',
      stripLabels: 'none',
      stripSeparator: '·',
      stripModel: true,
      stripEffort: true,
      stripContext: false,
      stripCost: false,
      stripFolder: false,
      stripGit: 'off',
      stripLimits: 'off',
      stripHints: true,
    },
  },
  {
    id: 'copilot',
    label: 'Copilot',
    description: 'GitHub Copilot CLI-style transcript with app tabs and timestamps',
    spec: {
      ...SCROLLBACK_CLI,
      promptMarker: '❯',
      replyMarker: '●',
      markerColor: 'cyan',
      promptBand: 'faint',
      thinking: 'muted-italic',
      toolRows: 'shell-bold',
      promptTimestamps: true,
      textWidth: 'full',
      appTabs: true,
    },
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    description: 'OpenCode-style continuous transcript with context sidebar',
    spec: {
      ...SCROLLBACK,
      turnBoundaries: 'gaps',
      messageLayout: 'continuous',
      promptBand: 'continuous',
      userBold: false,
      thinking: 'amber-italic',
      toolRows: 'dollar-shell',
      textWidth: 'full',
      turnFooter: true,
      contextSidebar: true,
    },
  },
  {
    id: 'engineering',
    label: 'Engineering',
    description: 'Engineering workspace with changes, checks, tasks and attention',
    base: false,
    spec: { ...STREAM, completedTurnHint: false, promptNavigation: true, scrollMarkerJump: true },
  },
]

export const BUILTIN_VIEW_SPECS: Readonly<Record<TuiTranscriptView, ViewSpec>> = Object.fromEntries(
  BUILTIN_VIEWS.map((view) => [view.id, view.spec]),
) as Record<TuiTranscriptView, ViewSpec>
export const TRANSCRIPT_VIEWS: readonly TuiTranscriptView[] = BUILTIN_VIEWS.map((view) => view.id)
/** Menu name in capitals (the terminal's convention); `viewDisplayName` is the title-case form the Web shows. */
export const TRANSCRIPT_VIEW_LABELS: Readonly<Record<TuiTranscriptView, string>> = Object.fromEntries(
  BUILTIN_VIEWS.map((view) => [view.id, view.label.toUpperCase()]),
) as Record<TuiTranscriptView, string>
export const TRANSCRIPT_VIEW_DISPLAY_NAMES: Readonly<Record<TuiTranscriptView, string>> = Object.fromEntries(
  BUILTIN_VIEWS.map((view) => [view.id, view.label]),
) as Record<TuiTranscriptView, string>
export const TRANSCRIPT_VIEW_DESCRIPTIONS: Readonly<Record<TuiTranscriptView, string>> = Object.fromEntries(
  BUILTIN_VIEWS.map((view) => [view.id, view.description]),
) as Record<TuiTranscriptView, string>

/** Built-ins a custom view may start from. ENGINEERING has its own frame and state scope. */
export const VIEW_SPEC_BASES: readonly TuiTranscriptView[] = BUILTIN_VIEWS.filter((view) => view.base !== false).map((view) => view.id)

// ── the field registry the studio renders ──────────────────────────────────

export const VIEW_SPEC_SECTIONS = [
  'Layout',
  'Content',
  'Messages',
  'Tools',
  'Cards',
  'Agents',
  'Composer',
  'Strip',
  'Tabs',
  'Rail',
  'Panels',
  'Scroll',
  'Text',
  'Diffs',
  'Activity',
  'Stats',
  'Behaviour',
  'Icons',
] as const
export type ViewSpecSection = (typeof VIEW_SPEC_SECTIONS)[number]

export type ViewSpecFieldOption = { value: ViewSpec[ViewSpecKey]; label: string; terminalOnly?: boolean }
export type ViewSpecField = {
  webOnly?: boolean
  key: ViewSpecKey
  section: ViewSpecSection
  label: string
  help: string
  options: readonly ViewSpecFieldOption[]
}

const ON_OFF = [
  { value: true, label: 'on' },
  { value: false, label: 'off' },
] as const
const INHERIT = { value: null, label: 'global' } as const
const KEEP = { value: null, label: 'leave as is' } as const
const BASIC_ICONS = [
  { value: 'standard', label: 'Standard' },
  { value: 'nerd-font', label: 'Nerd Font' },
] as const
// Segment families from Oh My Posh's themes (ohmyposh.dev/docs/themes).
const SEGMENT_ICONS = [
  { value: 'powerline', label: 'Powerline' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'slant', label: 'Slanted' },
  { value: 'pixel', label: 'Pixelated' },
  { value: 'flame', label: 'Flame' },
] as const
const SEGMENT_TAB_STYLES = [
  { value: 'powerline', label: 'Powerline' },
  { value: 'bubbles', label: 'Bubbles' },
  { value: 'slant', label: 'Slanted' },
  { value: 'pixel', label: 'Pixelated' },
  { value: 'flame', label: 'Flame' },
] as const
const AREA_ICONS = [{ value: null, label: 'inherit view' }, ...BASIC_ICONS] as const

export const VIEW_SPEC_FIELDS: readonly ViewSpecField[] = [
  // Layout
  {
    key: 'viewTheme',
    section: 'Layout',
    label: 'View theme',
    help: 'Follow the global theme or select a theme just for this view. Unavailable themes fall back to global.',
    options: [INHERIT],
  },
  {
    key: 'flow',
    section: 'Layout',
    label: 'Message flow',
    help: 'Boxed cards, or one borderless chronological stream.',
    options: [
      { value: 'cards', label: 'cards' },
      { value: 'stream', label: 'stream' },
    ],
  },
  {
    key: 'density',
    section: 'Layout',
    label: 'Density',
    help: 'Pin a density for this view; global follows d.',
    options: [INHERIT, { value: 'comfortable', label: 'comfortable' }, { value: 'balanced', label: 'balanced' }, { value: 'dense', label: 'dense' }],
  },
  {
    key: 'transcriptWidth',
    section: 'Layout',
    label: 'Transcript width',
    help: 'Pin readable, centred or full width for this view.',
    options: [INHERIT, { value: 'readable', label: 'readable' }, { value: 'centered', label: 'centred' }, { value: 'full', label: 'full' }],
  },
  {
    key: 'centeredWidth',
    section: 'Layout',
    label: 'Centered width',
    webOnly: true,
    help: 'Limit the centered transcript and composer in pixels. Full width ignores this setting.',
    options: [
      { value: 'auto', label: 'auto' },
      { value: '640', label: '640' },
      { value: '736', label: '736' },
      { value: '840', label: '840' },
      { value: '960', label: '960' },
      { value: '1040', label: '1040' },
    ],
  },
  {
    key: 'textWidth',
    section: 'Layout',
    label: 'Prose width',
    help: 'Keep prose to a readable measure, or use the full width.',
    options: [
      { value: 'measure', label: 'measure' },
      { value: 'full', label: 'full' },
    ],
  },
  {
    key: 'proseColumns',
    section: 'Layout',
    label: 'Prose columns',
    help: 'Cap stream prose at this many columns.',
    options: [
      { value: 'auto', label: 'auto' },
      { value: '80', label: '80' },
      { value: '100', label: '100' },
      { value: '120', label: '120' },
    ],
  },
  { key: 'centerWelcome', section: 'Layout', label: 'Centered welcome', help: 'Center a project greeting in empty conversations.', options: ON_OFF },
  { key: 'readerHeader', section: 'Layout', label: 'Reader header', help: 'The view label, title and context row above the transcript.', options: ON_OFF },
  {
    key: 'singlePaneTitle',
    section: 'Layout',
    label: 'Single pane title',
    help: 'Show the session name on the frame even with one tabbed pane.',
    options: ON_OFF,
  },
  { key: 'compactHeader', section: 'Layout', label: 'Single row header', webOnly: true, help: 'Move workspace controls into the tab bar.', options: ON_OFF },
  {
    key: 'hideToolbar',
    section: 'Layout',
    label: 'Hide top toolbar',
    help: 'Hide top widgets. On Web, hover the top edge or focus the header to reveal controls.',
    options: ON_OFF,
  },
  { key: 'iconToolbar', section: 'Layout', label: 'Toolbar icons', webOnly: true, help: 'Use compact icons for review and diff actions.', options: ON_OFF },

  // Content
  {
    key: 'cardFilter',
    section: 'Content',
    label: 'Show',
    help: 'Every card, prose only, or everything but system rows.',
    options: [
      { value: 'all', label: 'everything' },
      { value: 'no-system', label: 'no system rows' },
      { value: 'prose', label: 'prose only' },
      { value: 'prompts', label: 'my prompts only' },
    ],
  },
  {
    key: 'showThinking',
    section: 'Content',
    label: 'Thinking',
    help: "Show or hide the model's reasoning blocks.",
    options: [
      { value: true, label: 'shown' },
      { value: false, label: 'hidden' },
    ],
  },
  {
    key: 'thinking',
    section: 'Content',
    label: 'Thinking style',
    help: 'How reasoning lines are drawn.',
    options: [
      { value: 'tone', label: 'tone colour' },
      { value: 'muted-italic', label: 'muted italic' },
      { value: 'amber-italic', label: 'amber italic' },
      { value: 'compact', label: 'one-line preview' },
      { value: 'duration', label: 'duration (Thought for Ns)' },
      { value: 'details-only', label: 'expanded only', terminalOnly: true },
    ],
  },
  {
    key: 'thinkingFold',
    section: 'Content',
    label: 'Thinking fold glyphs',
    help: 'Open and folded glyphs of a one-line thinking preview.',
    options: [
      { value: 'chevron', label: '▾ ○' },
      { value: 'triangle', label: '▾ ▸' },
      { value: 'sign', label: '- +' },
      { value: 'circle', label: '● ○' },
    ],
  },
  {
    key: 'showClaudeSummaries',
    section: 'Content',
    label: 'Claude summaries',
    help: 'Show standalone Claude thinking text as progress summaries.',
    options: [
      { value: true, label: 'shown' },
      { value: false, label: 'hidden' },
    ],
  },
  {
    key: 'showBackgroundNotifications',
    section: 'Content',
    label: 'Background notices',
    help: 'Show task notifications, including completed and failed background commands.',
    options: [
      { value: true, label: 'shown' },
      { value: false, label: 'hidden' },
    ],
  },
  {
    key: 'noticeMarkers',
    section: 'Content',
    label: 'Task status dots',
    help: 'Show background notices as rows of their own, with green dots for completed tasks and red dots for failures.',
    options: ON_OFF,
  },
  {
    key: 'turnBoundaries',
    section: 'Content',
    label: 'Turn boundaries',
    help: 'What separates one turn from the next.',
    options: [
      { value: 'rules', label: 'rules' },
      { value: 'summary-only', label: 'summary rules' },
      { value: 'summary-line', label: 'summary line' },
      { value: 'varied-line', label: 'varied verb and weekday' },
      { value: 'timed-line', label: 'duration and time' },
      { value: 'gaps', label: 'blank gaps' },
      { value: 'none', label: 'none' },
    ],
  },
  {
    key: 'turnRuleGlyph',
    section: 'Content',
    label: 'Turn rule glyph',
    help: 'The line drawn between turns and around a compaction notice.',
    options: [
      { value: '─', label: '─' },
      { value: '━', label: '━' },
      { value: '═', label: '═' },
      { value: '-', label: '-' },
      { value: '·', label: '·' },
    ],
  },
  { key: 'timeMarkers', section: 'Content', label: 'Dates and gaps', help: 'Day separators and "2h later" rules between messages.', options: ON_OFF },
  {
    key: 'timeFormat',
    section: 'Content',
    label: 'Time format',
    help: 'Prompt and reply times as 24-hour or 12-hour.',
    options: [
      { value: 'auto', label: 'automatic' },
      { value: '24h', label: '24-hour' },
      { value: '12h', label: '12-hour' },
    ],
  },
  { key: 'promptTimestamps', section: 'Content', label: 'Prompt times', help: 'HH:MM at the end of each prompt.', options: ON_OFF },
  { key: 'replyTimestamps', section: 'Content', label: 'Reply times', help: "HH:MM at the end of each reply's first line.", options: ON_OFF },
  { key: 'turnFooter', section: 'Content', label: 'Turn footer', help: "Who answered and how long it took, under a turn's last reply.", options: ON_OFF },
  {
    key: 'timingBeforeReply',
    section: 'Content',
    label: 'Timing before reply',
    help: 'Place the turn summary line above the final answer when available.',
    options: ON_OFF,
  },
  { key: 'completedTurnHint', section: 'Content', label: 'Turn-done hint', help: 'A summary line once a turn has finished.', options: ON_OFF },
  {
    key: 'wording',
    section: 'Content',
    label: 'Status wording',
    help: "The app's own status text: turn summaries, the new-messages notice and the earlier-messages pager.",
    options: [
      { value: 'default', label: 'full' },
      { value: 'brief', label: 'brief' },
    ],
  },

  // Messages
  {
    key: 'messageLayout',
    section: 'Messages',
    label: 'Message layout',
    help: 'Use markers, continuous prose or right-aligned prompts.',
    options: [
      { value: 'markers', label: 'markers' },
      { value: 'continuous', label: 'continuous' },
      { value: 'bubbles', label: 'right-aligned prompts' },
    ],
  },
  {
    key: 'promptMarker',
    section: 'Messages',
    label: 'Prompt marker',
    help: 'The glyph before each of your prompts.',
    options: [
      { value: '❯', label: '❯' },
      { value: '›', label: '›' },
      { value: '>', label: '>' },
      { value: '▸', label: '▸' },
      { value: '$', label: '$' },
    ],
  },
  {
    key: 'replyMarker',
    section: 'Messages',
    label: 'Reply marker',
    help: 'The glyph before a reply: by tone (● result, × error, ▲ system, • text; the cursor card ❯), or one fixed glyph.',
    options: [
      { value: 'blank', label: 'indent only' },
      { value: 'tone', label: 'by tone' },
      { value: '•', label: '•' },
      { value: '●', label: '●' },
      { value: '◦', label: '◦' },
      { value: '·', label: '·' },
      { value: '▹', label: '▹' },
    ],
  },
  {
    key: 'markerColor',
    section: 'Messages',
    label: 'Marker colour',
    help: 'Accent prompts, plain prompts, or cyan replies.',
    options: [
      { value: 'role', label: 'accent' },
      { value: 'plain', label: 'plain' },
      { value: 'cyan', label: 'cyan' },
    ],
  },
  {
    key: 'markerAccent',
    section: 'Messages',
    label: 'Marker accent',
    help: 'Tint every marker the state does not already colour.',
    options: [
      { value: 'default', label: 'default' },
      { value: 'amber', label: 'amber' },
      { value: 'green', label: 'green' },
      { value: 'violet', label: 'violet' },
      { value: 'cyan', label: 'cyan' },
      { value: 'red', label: 'red' },
    ],
  },
  {
    key: 'promptShape',
    section: 'Messages',
    label: 'Prompt shape',
    help: 'Choose the width and padding of right-aligned prompts.',
    options: [
      { value: 'bubble', label: 'bubble' },
      { value: 'compact', label: 'compact' },
      { value: 'band', label: 'band' },
    ],
  },
  {
    key: 'promptBand',
    section: 'Messages',
    label: 'Prompt band',
    help: 'Tint the prompt background or accent its text on the transcript surface.',
    options: [
      { value: 'ruled', label: 'short rule' },
      { value: 'stream', label: 'tinted' },
      { value: 'continuous', label: 'padded panel' },
      { value: 'surface', label: 'surface' },
      { value: 'soft', label: 'soft' },
      { value: 'raised', label: 'raised surface' },
      { value: 'contrast', label: 'high contrast' },
      { value: 'faint', label: 'faint' },
      { value: 'plain', label: 'plain' },
    ],
  },
  { key: 'promptRule', section: 'Messages', label: 'Prompt rule', help: 'A heavy rule left of prompts, with replies indented to match.', options: ON_OFF },
  {
    key: 'promptRuleStyle',
    section: 'Messages',
    label: 'Prompt rule style',
    help: 'The bar left of your prompts when the prompt rule is on.',
    options: [
      { value: 'heavy', label: '┃ heavy' },
      { value: 'single', label: '│ single' },
      { value: 'double', label: '║ double' },
    ],
  },
  { key: 'paddedPrompts', section: 'Messages', label: 'Pad prompt bands', help: 'Leave a blank line above and below each prompt.', options: ON_OFF },
  { key: 'userBold', section: 'Messages', label: 'Bold prompts', help: 'Draw your prompts in bold.', options: ON_OFF },
  { key: 'hangIndent', section: 'Messages', label: 'Hanging indent', help: 'Wrapped lines keep the indent of their first line.', options: ON_OFF },
  { key: 'limitBubbles', section: 'Messages', label: 'Limit bubble width', help: 'Cap right-aligned prompts at 75% of the reading area.', options: ON_OFF },
  {
    key: 'attachmentLabels',
    section: 'Messages',
    label: 'Attachment labels',
    help: 'Shorten local image paths in prompts. The original text stays available.',
    options: ON_OFF,
  },

  // Tools
  {
    key: 'showToolCalls',
    section: 'Tools',
    label: 'Tool calls',
    help: 'Pin tool calls shown or hidden (global follows X).',
    options: [INHERIT, { value: true, label: 'shown' }, { value: false, label: 'hidden' }],
  },
  {
    key: 'toolRows',
    section: 'Tools',
    label: 'Tool rows',
    help: 'How a folded tool call reads in a stream view.',
    options: [
      { value: 'default', label: 'default' },
      { value: 'dim', label: 'muted' },
      { value: 'shell-bold', label: 'bold name' },
      { value: 'dollar-shell', label: '$ Shell' },
      { value: 'activity-log', label: 'activity log' },
      { value: 'compact-counts', label: 'compact counts' },
      { value: 'command-previews', label: 'command previews' },
      { value: 'tree-previews', label: 'tree previews' },
    ],
  },
  {
    key: 'toolWidth',
    section: 'Tools',
    label: 'Tool call width',
    help: 'How wide tool calls run: as the view decides, as wide as its prose, the whole pane, or capped at a column count.',
    options: [
      { value: 'auto', label: 'auto' },
      { value: 'prose', label: 'as prose' },
      { value: 'full', label: 'full' },
      { value: '80', label: '80' },
      { value: '100', label: '100' },
      { value: '120', label: '120' },
    ],
  },
  {
    key: 'toolGrouping',
    section: 'Tools',
    label: 'Tool grouping',
    help: 'Merge runs of tool calls into one row.',
    options: [
      { value: 'none', label: 'none' },
      { value: 'stream', label: 'activity' },
      { value: 'agents', label: 'agent groups' },
    ],
  },
  {
    key: 'groupActivity',
    section: 'Tools',
    label: 'Group successful tools',
    help: 'Fold adjacent commands, searches and reads into an expandable summary.',
    options: ON_OFF,
  },
  {
    key: 'groupImportedTools',
    section: 'Tools',
    label: 'Group imported tools',
    help: 'Summarize repeated successful tool notices in transferred history. Failures stay visible.',
    options: ON_OFF,
  },
  {
    key: 'foldSteps',
    section: 'Tools',
    label: 'Fold every step',
    help: 'Count file edits and other finished tools in the one-line summary, not only commands, searches and reads. Sub-agents and questions stay visible.',
    options: ON_OFF,
  },
  {
    key: 'commandDigest',
    section: 'Tools',
    label: 'Last command summary',
    help: 'Fold successful stream activity into one expandable line showing the last command.',
    options: ON_OFF,
  },
  {
    key: 'compactTools',
    section: 'Tools',
    label: 'Compact tool rows',
    webOnly: true,
    help: 'Use single-line disclosures for completed tools and reasoning.',
    options: ON_OFF,
  },
  { key: 'tightTools', section: 'Tools', label: 'Tight tool spacing', help: 'Reduce space between tool rows while keeping message spacing.', options: ON_OFF },
  { key: 'mutedTools', section: 'Tools', label: 'Muted successes', help: 'Use a muted check and summary for completed tools.', options: ON_OFF },
  {
    key: 'toolLabels',
    section: 'Tools',
    label: 'Tool names',
    help: "How a folded tool row spells the tool's name.",
    options: [
      { value: 'default', label: 'as reported' },
      { value: 'title', label: 'Title case' },
      { value: 'upper', label: 'UPPER' },
      { value: 'lower', label: 'lower' },
    ],
  },
  { key: 'toolHints', section: 'Tools', label: 'Tool row hints', help: 'The "e details" and "(click to expand)" hints on folded tool rows.', options: ON_OFF },
  {
    key: 'toolColors',
    section: 'Tools',
    label: 'Tool colours',
    help: 'A colour per tool, one accent for all, or plain text.',
    options: [
      { value: 'themed', label: 'per tool' },
      { value: 'accent', label: 'one accent' },
      { value: 'mono', label: 'plain' },
    ],
  },
  {
    key: 'activityMarker',
    section: 'Tools',
    label: 'Working marker',
    help: 'How the glyph of a running tool call animates in a stream view.',
    options: [
      { value: 'static', label: 'static' },
      { value: 'flash', label: 'flash' },
      { value: 'pulse', label: 'pulse' },
      { value: 'spinner', label: 'spinner' },
      { value: 'fill', label: 'fill' },
      { value: 'dots', label: 'dots' },
    ],
  },
  {
    key: 'treeConnector',
    section: 'Tools',
    label: 'Tree connector',
    help: 'The branch glyphs under grouped tool rows and their output.',
    options: [
      { value: 'box', label: '├ └' },
      { value: 'rounded', label: '├ ╰' },
      { value: 'ascii', label: '| `' },
      { value: 'arrow', label: '↳' },
    ],
  },
  {
    key: 'statusOkMarker',
    section: 'Tools',
    label: 'Success glyph',
    help: 'The glyph of a finished tool row in a stream view.',
    options: [
      { value: '●', label: '●' },
      { value: '✓', label: '✓' },
      { value: '•', label: '•' },
      { value: '+', label: '+' },
    ],
  },
  {
    key: 'statusFailedMarker',
    section: 'Tools',
    label: 'Failure glyph',
    help: 'The glyph of a failed tool row in a stream view.',
    options: [
      { value: '×', label: '×' },
      { value: '✗', label: '✗' },
      { value: '!', label: '!' },
      { value: 'x', label: 'x' },
    ],
  },
  {
    key: 'statusWarnMarker',
    section: 'Tools',
    label: 'Warning glyph',
    help: 'The glyph of a tool row that carries a warning in a stream view.',
    options: [
      { value: '▲', label: '▲' },
      { value: '△', label: '△' },
      { value: '!', label: '!' },
      { value: '~', label: '~' },
    ],
  },

  // Cards
  {
    key: 'cardBorder',
    section: 'Cards',
    label: 'Card border',
    help: 'The border of a card in the card views (the cursor card stays heavy).',
    options: [
      { value: 'single', label: 'single' },
      { value: 'rounded', label: 'rounded' },
      { value: 'double', label: 'double' },
      { value: 'heavy', label: 'heavy' },
    ],
  },
  {
    key: 'cardGap',
    section: 'Cards',
    label: 'Card gap',
    help: 'Blank rows between cards in a stream view.',
    options: [
      { value: 'auto', label: 'by density' },
      { value: 'none', label: 'none' },
      { value: 'tight', label: 'one row' },
      { value: 'loose', label: 'two rows' },
    ],
  },
  {
    key: 'foldDefault',
    section: 'Cards',
    label: 'Folding',
    help: 'Tools and diffs start folded, or every card starts expanded.',
    options: [
      { value: 'default', label: 'tools folded' },
      { value: 'diffs-open', label: 'diffs open' },
      { value: 'tools-open', label: 'tools open' },
      { value: 'expand-all', label: 'expand all' },
    ],
  },
  { key: 'dimAutoFolded', section: 'Cards', label: 'Dim folded tools', help: 'Folded technical cards drawn in the quiet style.', options: ON_OFF },
  {
    key: 'truncationMarker',
    section: 'Cards',
    label: 'Truncation mark',
    help: 'What ends a card title that is cut to fit.',
    options: [
      { value: '…', label: '…' },
      { value: '...', label: '...' },
      { value: '⋯', label: '⋯' },
      { value: '~', label: '~' },
    ],
  },

  // Agents
  {
    key: 'showSubagents',
    section: 'Agents',
    label: 'Subagent messages',
    help: 'Show or hide what spawned subagents said.',
    options: [
      { value: true, label: 'shown' },
      { value: false, label: 'hidden' },
    ],
  },
  {
    key: 'agentCards',
    section: 'Agents',
    label: 'Agent cards',
    help: 'Draw tool activity (or every card) in the agent card language.',
    options: [
      { value: 'none', label: 'none' },
      { value: 'operational', label: 'tools only' },
      { value: 'all', label: 'every card' },
    ],
  },
  {
    key: 'agentList',
    section: 'Agents',
    label: 'Subagents at work',
    help: 'Name them in a row over the transcript, or list each with what it is doing under the composer.',
    options: [
      { value: 'strip', label: 'row over transcript', terminalOnly: true },
      { value: 'list', label: 'list under composer' },
      { value: 'none', label: 'hidden' },
    ],
  },
  {
    key: 'agentWaiting',
    section: 'Agents',
    label: 'Waiting for subagents',
    help: 'After a turn ends, say how many background agents are still working.',
    options: ON_OFF,
  },
  {
    key: 'subagentGlyphs',
    section: 'Agents',
    label: 'Subagent glyphs',
    help: 'The marks beside sub-agents at work, in the row or the list.',
    options: [
      { value: 'default', label: '● ✓ × ·' },
      { value: 'circles', label: '○ ✓ × ·' },
      { value: 'plain', label: '* + x .' },
      { value: 'letters', label: 'R D F ?' },
    ],
  },
  {
    key: 'agentToolMarker',
    section: 'Agents',
    label: 'Agents tool glyph',
    help: 'The title glyph of a finished tool card in the agents view.',
    options: [
      { value: '⚙', label: '⚙' },
      { value: '●', label: '●' },
      { value: '•', label: '•' },
      { value: '▸', label: '▸' },
      { value: '◆', label: '◆' },
    ],
  },
  {
    key: 'agentRunningMarker',
    section: 'Agents',
    label: 'Agents running glyph',
    help: 'The title glyph of a running tool card in the agents view.',
    options: [
      { value: '○', label: '○' },
      { value: '◐', label: '◐' },
      { value: '…', label: '…' },
      { value: '▸', label: '▸' },
    ],
  },
  {
    key: 'agentFailedMarker',
    section: 'Agents',
    label: 'Agents failed glyph',
    help: 'The title glyph of a failed tool card in the agents view.',
    options: [
      { value: '×', label: '×' },
      { value: 'X', label: 'X' },
      { value: '!', label: '!' },
      { value: '▲', label: '▲' },
    ],
  },
  {
    key: 'agentUserMarker',
    section: 'Agents',
    label: 'Agents prompt glyph',
    help: 'The title glyph of your prompts in card views (agents, conversation).',
    options: [
      { value: '▸', label: '▸' },
      { value: '❯', label: '❯' },
      { value: '›', label: '›' },
      { value: '>', label: '>' },
      { value: '$', label: '$' },
    ],
  },
  {
    key: 'agentReplyMarker',
    section: 'Agents',
    label: 'Agents reply glyph',
    help: 'The title glyph of a reply in card views (agents, conversation).',
    options: [
      { value: '●', label: '●' },
      { value: '•', label: '•' },
      { value: '◦', label: '◦' },
      { value: '·', label: '·' },
      { value: '▸', label: '▸' },
    ],
  },

  // Composer
  {
    key: 'composer',
    section: 'Composer',
    label: 'Composer',
    help: 'Docked under the windows, or inline at the end of the transcript.',
    options: [
      { value: 'docked', label: 'docked' },
      { value: 'inline', label: 'inline' },
    ],
  },
  {
    key: 'terminalComposer',
    section: 'Composer',
    label: 'Terminal input',
    help: 'Use a prompt band (choose rules for horizontal borders) and a two-line footer with the working path.',
    options: ON_OFF,
  },
  {
    key: 'compactComposer',
    section: 'Composer',
    label: 'Compact composer',
    help: 'Keep the dock compact and combine model and effort controls on the web.',
    options: ON_OFF,
  },
  {
    key: 'singleRowComposer',
    section: 'Composer',
    label: 'One-row composer',
    webOnly: true,
    help: 'Keep the message and its controls on one row while the draft is short.',
    options: ON_OFF,
  },
  { key: 'composerTitle', section: 'Composer', label: 'Dock title', help: "Who the draft goes to, on the dock's border.", options: ON_OFF },
  {
    key: 'composerSize',
    section: 'Composer',
    label: 'Dock height',
    help: 'Grow with the draft from the smallest dock, or keep a compact or tall floor.',
    options: [
      { value: 'auto', label: 'grow' },
      { value: 'compact', label: 'compact' },
      { value: 'tall', label: 'tall' },
    ],
  },
  {
    key: 'composerWidth',
    section: 'Composer',
    label: 'Dock width',
    help: 'Span the terminal, or only the reader column beside the rail.',
    options: [
      { value: 'full', label: 'full' },
      { value: 'reader', label: 'reader column' },
    ],
  },
  {
    key: 'composerBorder',
    section: 'Composer',
    label: 'Dock border',
    help: "The dock's frame.",
    options: [
      { value: 'rounded', label: 'rounded' },
      { value: 'square', label: 'square' },
      { value: 'heavy', label: 'heavy' },
      { value: 'rules', label: 'top & bottom rules' },
    ],
  },
  {
    key: 'composerRadius',
    section: 'Composer',
    label: 'Composer corners',
    webOnly: true,
    help: 'Override the dock border radius in pixels.',
    options: [
      { value: 'auto', label: 'auto' },
      { value: '0', label: '0' },
      { value: '6', label: '6' },
      { value: '12', label: '12' },
      { value: '16', label: '16' },
      { value: '24', label: '24' },
    ],
  },
  {
    key: 'composerFill',
    section: 'Composer',
    label: 'Dock fill',
    help: "Behind the docked composer: the window's surface, a step down from it, the app background, a step above the window, a wash of the accent, or darker than the background.",
    options: VIEW_SURFACE_FILLS,
  },
  {
    key: 'composerPlaceholder',
    section: 'Composer',
    label: 'Placeholder text',
    help: 'The hint shown in an empty composer.',
    options: [
      { value: 'default', label: 'suggestions' },
      { value: 'minimal', label: 'Message…' },
      { value: 'none', label: 'none' },
    ],
  },
  {
    key: 'composerPrompt',
    section: 'Composer',
    label: 'Prompt glyph',
    help: "The glyph before the composer's text.",
    options: [
      { value: 'auto', label: 'auto ❯ ›' },
      { value: '❯', label: '❯' },
      { value: '>', label: '>' },
      { value: '›', label: '›' },
      { value: '$', label: '$' },
    ],
  },
  {
    key: 'currentTarget',
    section: 'Composer',
    label: 'Current target label',
    help: 'Show the destination even when sending to the selected session.',
    options: ON_OFF,
  },
  {
    key: 'permissionGlyphs',
    section: 'Composer',
    label: 'Permission mark',
    help: "The mark before the permission mode in the composer's border.",
    options: [
      { value: 'default', label: '▶▶' },
      { value: 'arrows', label: '»' },
      { value: 'none', label: 'words only' },
    ],
  },
  {
    key: 'queueMarker',
    section: 'Composer',
    label: 'Queue markers',
    help: 'How the queued-message list numbers its entries.',
    options: [
      { value: 'numbers', label: '1. 2.' },
      { value: 'bullets', label: '• •' },
      { value: 'arrows', label: '› ›' },
    ],
  },
  {
    key: 'usageBanner',
    section: 'Composer',
    label: 'Usage limit banner',
    help: 'Emphasize reset times above the input. The web also offers scheduling and snooze actions.',
    options: ON_OFF,
  },
  {
    key: 'hidePrBanner',
    section: 'Composer',
    label: 'Hide pull request banner',
    webOnly: true,
    help: 'Leave pull request controls in the toolbar.',
    options: ON_OFF,
  },

  // Strip
  {
    key: 'stripLayout',
    section: 'Strip',
    label: 'Strip layout',
    help: 'Put stats on the left and hints on the right, or hints on the left and stats on the right.',
    options: [
      { value: 'stats-left', label: 'stats left · hints right' },
      { value: 'hints-left', label: 'hints left · stats right' },
    ],
  },
  {
    key: 'stripRows',
    section: 'Strip',
    label: 'Strip rows',
    help: 'One row, or a second one for limits, the pull request and session readings.',
    options: [
      { value: 'one', label: 'one' },
      { value: 'two', label: 'two' },
    ],
  },
  {
    key: 'detailedStrip',
    section: 'Strip',
    label: 'Detailed terminal strip',
    help: 'Use the project folder, Git and enabled session statistics in the terminal footer.',
    options: ON_OFF,
  },
  {
    key: 'stripOrder',
    section: 'Strip',
    label: 'Strip order',
    help: 'Lead with the model settings, or with the folder and branch. A permission-mode warning is always first.',
    options: [
      { value: 'settings', label: 'settings first' },
      { value: 'location', label: 'folder first' },
    ],
  },
  {
    key: 'stripBadge',
    section: 'Strip',
    label: 'Strip badge',
    help: 'The provider chip at the start of the bottom strip.',
    options: [
      { value: 'filled', label: 'filled' },
      { value: 'brackets', label: '[brackets]' },
      { value: 'dot', label: '● dot' },
      { value: 'text', label: 'text' },
      { value: 'off', label: 'off' },
    ],
  },
  {
    key: 'stripSeparator',
    section: 'Strip',
    label: 'Strip separator',
    help: "What divides the bottom strip's entries.",
    options: [
      { value: '·', label: '·' },
      { value: '•', label: '•' },
      { value: '│', label: '│' },
      { value: '|', label: '|' },
      { value: '/', label: '/' },
      { value: '›', label: '›' },
      { value: '❯', label: '❯' },
      { value: 'space', label: 'space' },
    ],
  },
  {
    key: 'stripColor',
    section: 'Strip',
    label: 'Strip colour',
    help: "Each entry's own colour, or all muted, in the accent, or bright. Mode warnings and urgent meters keep their colour.",
    options: [
      { value: 'default', label: 'colour' },
      { value: 'muted', label: 'muted' },
      { value: 'accent', label: 'accent' },
      { value: 'bright', label: 'bright' },
    ],
  },
  {
    key: 'stripLabels',
    section: 'Strip',
    label: 'Strip labels',
    help: 'model:opus, m:opus, or the value alone.',
    options: [
      { value: 'full', label: 'full' },
      { value: 'short', label: 'short' },
      { value: 'none', label: 'values only' },
    ],
  },
  {
    key: 'stripHints',
    section: 'Strip',
    label: 'Strip key hints',
    help: "The idle key hints on the right. Hints for a running turn and the reader's status bar stay.",
    options: ON_OFF,
  },
  {
    key: 'briefHints',
    section: 'Strip',
    label: 'Brief reader hints',
    help: 'Shorten idle shortcuts. With hints on the left, the reader shows just the shortcuts key.',
    options: ON_OFF,
  },
  {
    key: 'terminalSessionTitle',
    section: 'Strip',
    label: 'Terminal session name',
    help: 'Include the session name in the terminal input footer.',
    options: ON_OFF,
  },
  {
    key: 'stripHost',
    section: 'Strip',
    label: 'Local user and host',
    help: 'Show the local username and computer name on wide terminal footers in OpenTUI.',
    options: ON_OFF,
  },
  { key: 'stripClock', section: 'Strip', label: 'Terminal clock', help: 'Show local time with seconds on wide terminal input footers.', options: ON_OFF },
  { key: 'stripModel', section: 'Strip', label: 'Strip model', help: 'The model on the bottom strip. ⌥M still opens settings.', options: ON_OFF },
  { key: 'stripEffort', section: 'Strip', label: 'Strip effort', help: 'The reasoning effort on the bottom strip.', options: ON_OFF },
  { key: 'stripFolder', section: 'Strip', label: 'Strip folder', help: 'The project folder.', options: ON_OFF },
  {
    key: 'stripFolderStyle',
    section: 'Strip',
    label: 'Strip folder as',
    help: "The folder's name, or with its parent.",
    options: [
      { value: 'name', label: 'name' },
      { value: 'parent', label: 'parent/name' },
    ],
  },
  {
    key: 'stripGit',
    section: 'Strip',
    label: 'Strip git',
    help: 'The branch with its changed, untracked and stash counts, the branch alone, or neither.',
    options: [
      { value: 'full', label: 'branch + counts' },
      { value: 'branch', label: 'branch' },
      { value: 'off', label: 'off' },
    ],
  },
  { key: 'stripPr', section: 'Strip', label: 'Strip pull request', help: "The linked pull request's number and where it stands.", options: ON_OFF },
  { key: 'stripPlugins', section: 'Strip', label: 'Strip plugin items', help: 'Readings enabled plugins add to the strip.', options: ON_OFF },

  // Tabs
  {
    key: 'tabs',
    section: 'Tabs',
    label: 'Session tabs',
    help: 'Pin the session tab strip on or off.',
    options: [INHERIT, { value: true, label: 'on' }, { value: false, label: 'off' }],
  },
  {
    key: 'tabOrientation',
    section: 'Tabs',
    label: 'Tab layout',
    help: 'Pin tabs along the top or down the side.',
    options: [INHERIT, { value: 'horizontal', label: 'top' }, { value: 'vertical', label: 'side' }],
  },
  {
    key: 'tabStyle',
    section: 'Tabs',
    label: 'Tab style',
    help: 'Powerline joins tabs with angled edges. Bubbles gives every tab rounded ends. Both top-strip styles use Nerd Font Mono.',
    options: [
      { value: 'chrome', label: 'chrome' },
      { value: 'underline', label: 'underline' },
      { value: 'pills', label: 'pills' },
      { value: 'boxed', label: 'boxed' },
      { value: 'minimal', label: 'minimal' },
      { value: 'windows', label: 'windows' },
      ...SEGMENT_TAB_STYLES,
    ],
  },
  {
    key: 'tabWidth',
    section: 'Tabs',
    label: 'Tab width',
    help: 'Share the strip, fit the longest title, keep tabs narrow, or let them run wide.',
    options: [
      { value: 'fill', label: 'fill' },
      { value: 'fit', label: 'fit titles' },
      { value: 'compact', label: 'compact' },
      { value: 'wide', label: 'wide' },
    ],
  },
  {
    key: 'tabClose',
    section: 'Tabs',
    label: 'Close buttons',
    help: 'A × on the active tab, on every tab, or on none (middle-click still closes).',
    options: [
      { value: 'active', label: 'active tab' },
      { value: 'all', label: 'every tab' },
      { value: 'never', label: 'never' },
    ],
  },
  { key: 'tabNumbers', section: 'Tabs', label: 'Numbered tabs', help: 'A position number before each title.', options: ON_OFF },
  {
    key: 'tabIcons',
    section: 'Tabs',
    label: 'Tab icons',
    help: "Status glyphs (waiting, finished, team), the provider's initial with them, or none.",
    options: [
      { value: 'status', label: 'status' },
      { value: 'provider', label: 'provider + status' },
      { value: 'none', label: 'none' },
    ],
  },
  { key: 'tabSeparators', section: 'Tabs', label: 'Separators', help: 'A thin rule between inactive tabs.', options: ON_OFF },
  {
    key: 'tabTitle',
    section: 'Tabs',
    label: 'Tab title',
    help: 'The session title, its folder, or both.',
    options: [
      { value: 'title', label: 'title' },
      { value: 'folder', label: 'folder' },
      { value: 'folder-title', label: 'folder · title' },
    ],
  },
  {
    key: 'tabTruncate',
    section: 'Tabs',
    label: 'Truncate',
    help: 'Cut a long title at its end, or in the middle so its last words stay.',
    options: [
      { value: 'end', label: 'end' },
      { value: 'middle', label: 'middle' },
    ],
  },
  {
    key: 'selectedTab',
    section: 'Tabs',
    label: 'Selected tab',
    help: 'Highlight the current session tab independently of the strip.',
    options: [
      { value: 'auto', label: 'auto' },
      { value: 'filled', label: 'filled' },
      { value: 'accent', label: 'accent' },
      { value: 'text', label: 'text' },
    ],
  },
  {
    key: 'tabStripFill',
    section: 'Tabs',
    label: 'Strip fill',
    help: "Behind inactive tabs: a step down from the window, the window's surface, the app background, a step above the window, a wash of the accent, or darker than the background.",
    options: [
      { value: 'blend', label: 'blend' },
      { value: 'surface', label: 'surface' },
      { value: 'bg', label: 'background' },
      { value: 'raised', label: 'raised' },
      { value: 'tinted', label: 'tinted' },
      { value: 'deep', label: 'deep' },
    ],
  },
  {
    key: 'tabHover',
    section: 'Tabs',
    label: 'Hover',
    help: 'An inactive tab under the pointer: a tint in the tab’s shape, a rounded pill, a muted outline, a rule under it, a bold label, the label in the accent, or nothing.',
    options: [
      { value: 'tint', label: 'tint' },
      { value: 'pill', label: 'pill' },
      { value: 'raise', label: 'raise' },
      { value: 'underline', label: 'underline' },
      { value: 'text', label: 'bold label' },
      { value: 'accent', label: 'accent label' },
      { value: 'none', label: 'none' },
    ],
  },
  {
    key: 'tabAccent',
    section: 'Tabs',
    label: 'Provider colour',
    help: 'The active tab in its provider\'s colour, and with "all tabs" every tab\'s provider initial too.',
    options: [
      { value: 'off', label: 'off' },
      { value: 'active', label: 'active tab' },
      { value: 'all', label: 'all tabs' },
    ],
  },
  {
    key: 'tabActivity',
    section: 'Tabs',
    label: 'Activity',
    help: 'Mark a tab whose turn is running with a spinner, a still dot, or nothing.',
    options: [
      { value: 'spinner', label: 'spinner' },
      { value: 'dot', label: 'dot' },
      { value: 'off', label: 'off' },
    ],
  },
  {
    key: 'tabOverflow',
    section: 'Tabs',
    label: 'Overflow',
    help: 'Tabs that do not fit: scroll with arrows, or a +N button that opens the tab list.',
    options: [
      { value: 'scroll', label: 'scroll' },
      { value: 'more', label: '+N button' },
    ],
  },
  { key: 'appTabs', section: 'Tabs', label: 'App tabs', help: 'A Current / Sessions tab row above the transcript.', options: ON_OFF },
  {
    key: 'workspaceSwitcher',
    section: 'Tabs',
    label: 'Show workspace switcher',
    help: 'Show or hide the standalone workspace tabs for this view. The Spaces manager and Omni Bar option are still available.',
    options: [
      { value: true, label: 'shown' },
      { value: false, label: 'hidden' },
    ],
  },
  {
    key: 'workspaceTabStyle',
    section: 'Tabs',
    label: 'Workspace switcher style',
    help: 'Use brackets, angled joins, rounded tabs, or follow the session strip’s Powerline or Bubbles style.',
    options: [{ value: null, label: 'follow tabs' }, { value: 'standard', label: 'brackets' }, ...SEGMENT_TAB_STYLES],
  },

  // Rail
  {
    key: 'sessionRail',
    section: 'Rail',
    label: 'Session rail',
    help: 'Pin the sessions rail shown or hidden while this view is on.',
    options: [INHERIT, { value: true, label: 'shown' }, { value: false, label: 'hidden' }],
  },
  {
    key: 'sidebarView',
    section: 'Rail',
    label: 'Rail opens on',
    help: 'Switch the rail to Sessions or Coordinator when entering the view.',
    options: [KEEP, { value: 'sessions', label: 'sessions' }, { value: 'coordinator', label: 'coordinator' }],
  },
  {
    key: 'railStyle',
    section: 'Rail',
    label: 'Rail style',
    help: "The sessions list as it is, or as an editor's explorer: Open Sessions on top, projects as folders, sessions as files, one row each, badged by provider when the list mixes them. The explorer is always grouped by project.",
    options: [
      { value: 'standard', label: 'sessions' },
      { value: 'explorer', label: 'explorer' },
    ],
  },
  {
    key: 'railFill',
    section: 'Rail',
    label: 'Rail fill',
    help: "Behind the session rail: the window's surface, a step down from it, the app background, a step above the window, a wash of the accent, or darker than the background.",
    options: VIEW_SURFACE_FILLS,
  },
  {
    key: 'railTitle',
    section: 'Rail',
    label: 'Rail title',
    help: 'The word that heads the session rail.',
    options: [
      { value: 'sessions', label: 'SESSIONS' },
      { value: 'chats', label: 'CHATS' },
      { value: 'threads', label: 'THREADS' },
      { value: 'work', label: 'WORK' },
    ],
  },
  {
    key: 'railSections',
    section: 'Rail',
    label: 'Rail sections',
    help: 'Split the rail into sections picked from an activity bar, as an editor does: Sessions, Search, Open, Needs you and running, Spaces and Coordinator, each with its count.',
    options: [
      { value: 'off', label: 'off' },
      { value: 'bottom', label: 'bar at bottom' },
      { value: 'top', label: 'bar at top' },
    ],
  },
  {
    key: 'sidebarFooter',
    section: 'Rail',
    label: 'Sidebar actions',
    help: 'Show commands at the foot of the activity sidebar.',
    options: [
      { value: 'all', label: 'all' },
      { value: 'essential', label: 'essential' },
      { value: 'hidden', label: 'hidden' },
    ],
  },
  {
    key: 'activitySidebar',
    section: 'Rail',
    label: 'Activity sidebar',
    help: 'Keep active sessions above collapsible Recent and Settled lists.',
    options: ON_OFF,
  },
  { key: 'sessionCards', section: 'Rail', label: 'Session cards', help: 'Show project, provider and activity on selected and live sessions.', options: ON_OFF },
  {
    key: 'cardMetadata',
    section: 'Rail',
    label: 'Card metadata',
    help: 'Show project and activity above the title and machine and provider below.',
    options: [
      { value: 'all', label: 'all' },
      { value: 'project', label: 'project' },
      { value: 'title', label: 'title' },
    ],
  },
  { key: 'providerIcons', section: 'Rail', label: 'Provider icons', help: 'Use a compact provider symbol on session cards.', options: ON_OFF },
  { key: 'neutralSelection', section: 'Rail', label: 'Neutral selection', help: 'Use a neutral background for the selected session.', options: ON_OFF },
  {
    key: 'historyBottom',
    section: 'Rail',
    label: 'History at bottom',
    help: 'Push Recent and Settled to the bottom when the activity list has spare room.',
    options: ON_OFF,
  },
  { key: 'recentExpanded', section: 'Rail', label: 'Expand Recent', help: 'Open Recent by default in the activity sidebar.', options: ON_OFF },
  { key: 'settledExpanded', section: 'Rail', label: 'Expand Settled', help: 'Open Settled by default in the activity sidebar.', options: ON_OFF },
  {
    key: 'railSortLabels',
    section: 'Rail',
    label: 'Rail sort label',
    help: 'How the rail names its sort in the bottom border.',
    options: [
      { value: 'words', label: 'by project / recent' },
      { value: 'short', label: 'proj / time' },
      { value: 'icon', label: 'icon only' },
    ],
  },
  {
    key: 'dateLabels',
    section: 'Rail',
    label: 'Date group names',
    help: 'How the rail names Today, Yesterday and the other date groups.',
    options: [
      { value: 'words', label: 'Today' },
      { value: 'upper', label: 'TODAY' },
      { value: 'short', label: 'Tdy Yda Wk' },
    ],
  },
  {
    key: 'railSelectedMarker',
    section: 'Rail',
    label: 'Rail selection bar',
    help: 'The bar before the selected row in the session rail.',
    options: [
      { value: '▎', label: '▎' },
      { value: '▌', label: '▌' },
      { value: '▶', label: '▶' },
      { value: '│', label: '│' },
    ],
  },
  {
    key: 'railActivityGlyphs',
    section: 'Rail',
    label: 'Rail activity glyphs',
    help: 'Needs-input, running, waiting and recent marks in the session rail.',
    options: [
      { value: 'default', label: '⚠ ● ◌ ·' },
      { value: 'plain', label: '! ● ~ ·' },
      { value: 'bright', label: '▲ ◉ ◐ ·' },
    ],
  },
  {
    key: 'railPinGlyphs',
    section: 'Rail',
    label: 'Rail pin glyphs',
    help: 'Pinned and unpinned marks in the session rail.',
    options: [
      { value: 'stars', label: '★ ☆' },
      { value: 'dots', label: '● ○' },
      { value: 'diamonds', label: '◆ ◇' },
    ],
  },
  {
    key: 'railSnoozeMarker',
    section: 'Rail',
    label: 'Rail snooze mark',
    help: 'The mark on a snoozed session in the rail.',
    options: [
      { value: 'z', label: 'z' },
      { value: '☾', label: '☾' },
      { value: '◷', label: '◷' },
    ],
  },
  {
    key: 'railSettledMarker',
    section: 'Rail',
    label: 'Rail settled mark',
    help: 'The mark on a settled session in the rail.',
    options: [
      { value: '✓', label: '✓' },
      { value: '✔', label: '✔' },
      { value: '●', label: '●' },
      { value: 'x', label: 'x' },
    ],
  },
  {
    key: 'railFoldMarkers',
    section: 'Rail',
    label: 'Rail fold marks',
    help: 'Folded and open marks on rail groups.',
    options: [
      { value: 'triangles', label: '▸ ▾' },
      { value: 'chevrons', label: '› v' },
      { value: 'signs', label: '+ -' },
    ],
  },

  // Panels
  {
    key: 'focusMode',
    section: 'Panels',
    label: 'Focus mode',
    help: 'Pin focus mode: rail and header chrome hidden.',
    options: [INHERIT, { value: true, label: 'on' }, { value: false, label: 'off' }],
  },
  {
    key: 'borders',
    section: 'Panels',
    label: 'Borders',
    help: 'Pin window borders drawn or hidden.',
    options: [INHERIT, { value: true, label: 'drawn' }, { value: false, label: 'hidden' }],
  },
  {
    key: 'borderTheme',
    section: 'Panels',
    label: 'Border theme',
    help: 'The lines window borders are drawn with; none hides them. Focus and emphasis frames keep their heavy or double lines.',
    options: [
      { value: 'none', label: 'none' },
      { value: 'square', label: 'square' },
      { value: 'rounded', label: 'rounded' },
      { value: 'heavy', label: 'heavy' },
      { value: 'double', label: 'double' },
      { value: 'mixed', label: 'double rails' },
      { value: 'dashed', label: 'dashed' },
      { value: 'heavy-dashed', label: 'heavy dashed' },
      { value: 'dotted', label: 'dotted' },
      { value: 'ascii', label: 'ASCII' },
    ],
  },
  {
    key: 'focusStripe',
    section: 'Panels',
    label: 'Borderless focus stripe',
    help: 'Mark the panel receiving keyboard input with an accent stripe when borders are hidden.',
    options: ON_OFF,
  },
  {
    key: 'insetPanels',
    section: 'Panels',
    label: 'Inset borderless panels',
    help: 'With borders hidden, leave a narrow gutter around panels. Turn off for uninterrupted panel backgrounds.',
    options: ON_OFF,
  },
  {
    key: 'transcriptFill',
    section: 'Panels',
    label: 'Transcript fill',
    help: "Behind transcript windows: the window's surface, a step down from it, the app background, a step above the window, a wash of the accent, or darker than the background.",
    options: VIEW_SURFACE_FILLS,
  },
  { key: 'contextSidebar', section: 'Panels', label: 'Context sidebar', help: 'Reserve a column for session context beside a single window.', options: ON_OFF },
  {
    key: 'sidePanel',
    section: 'Panels',
    label: 'Side panel',
    help: 'Open the side panel on a surface (plugins included), or close it, when entering the view.',
    options: [KEEP, { value: 'closed', label: 'closed' }],
  },
  {
    key: 'sidePanelPlacement',
    section: 'Panels',
    label: 'Side panel at',
    help: 'Pin the side panel beside the reader or under it.',
    options: [INHERIT, { value: 'right', label: 'beside' }, { value: 'bottom', label: 'under' }],
  },
  {
    key: 'reviewTabs',
    section: 'Panels',
    label: 'Review tabs',
    webOnly: true,
    help: 'Keep Diff, Files and Pull Request available in the panel strip.',
    options: ON_OFF,
  },
  {
    key: 'fleetStrip',
    section: 'Panels',
    label: 'Fleet strip',
    help: 'Pin the running-sessions strip above the transcript.',
    options: [INHERIT, { value: true, label: 'shown' }, { value: false, label: 'hidden' }],
  },
  {
    key: 'fleetLabel',
    section: 'Panels',
    label: 'Fleet strip label',
    help: "The word that starts the fleet strip. Its status marks follow the rail's activity glyphs.",
    options: [
      { value: 'fleet', label: 'FLEET' },
      { value: 'agents', label: 'AGENTS' },
      { value: 'none', label: 'none' },
    ],
  },
  {
    key: 'taskPanel',
    section: 'Panels',
    label: 'Task panel',
    help: 'Open or close the task panel when entering the view.',
    options: [KEEP, { value: 'open', label: 'open' }, { value: 'closed', label: 'closed' }],
  },
  {
    key: 'taskFold',
    section: 'Panels',
    label: 'Task list fold mark',
    help: 'Folded and open marks on the task list.',
    options: [
      { value: 'triangles', label: '▸ ▾' },
      { value: 'chevrons', label: '› v' },
      { value: 'signs', label: '+ -' },
    ],
  },

  // Scroll
  {
    key: 'cursor',
    section: 'Scroll',
    label: 'Cursor',
    help: 'A card cursor, or none: j/k scroll by line and e expands everything.',
    options: [
      { value: 'card', label: 'card' },
      { value: 'none', label: 'none (scroll)' },
    ],
  },
  {
    key: 'cursorMarker',
    section: 'Scroll',
    label: 'Row cursor glyph',
    help: 'The glyph before the row under the cursor in a stream view.',
    options: [
      { value: '❯', label: '❯' },
      { value: '>', label: '>' },
      { value: '▶', label: '▶' },
      { value: '›', label: '›' },
    ],
  },
  {
    key: 'cardCursorMarker',
    section: 'Scroll',
    label: 'Card cursor glyph',
    help: 'The glyph in the title of the card under the cursor in card views.',
    options: [
      { value: '>', label: '>' },
      { value: '❯', label: '❯' },
      { value: '▶', label: '▶' },
      { value: '›', label: '›' },
    ],
  },
  {
    key: 'cardSelectedMarker',
    section: 'Scroll',
    label: 'Selected card glyph',
    help: 'The glyph in the title of a selected card that has no cursor.',
    options: [
      { value: ':', label: ':' },
      { value: '+', label: '+' },
      { value: '•', label: '•' },
      { value: '*', label: '*' },
    ],
  },
  {
    key: 'scrollbar',
    section: 'Scroll',
    label: 'Scrollbar',
    help: 'The scrollbar with its prompt, result and error markers, a plain scrollbar, or none.',
    options: [
      { value: 'markers', label: 'with markers' },
      { value: 'plain', label: 'plain' },
      { value: 'hidden', label: 'hidden' },
    ],
  },
  {
    key: 'scrollbarStyle',
    section: 'Scroll',
    label: 'Scrollbar style',
    help: 'Shape of the transcript scrollbar thumb, with or without markers.',
    options: [
      { value: 'solid', label: 'Solid' },
      { value: 'thin', label: 'Thin' },
      { value: 'pill', label: 'Pill' },
      { value: 'dotted', label: 'Dotted' },
      { value: 'bar', label: 'Bar ┃', terminalOnly: true },
      { value: 'double', label: 'Double ║', terminalOnly: true },
      { value: 'ascii', label: 'ASCII |', terminalOnly: true },
    ],
  },
  { key: 'scrollMarkerJump', section: 'Scroll', label: 'Clickable markers', help: 'Click a prompt marker on the scrollbar to jump to it.', options: ON_OFF },
  {
    key: 'wheelScroll',
    section: 'Scroll',
    label: 'Wheel scrolling',
    help: 'How far a wheel tick moves a transcript.',
    options: [
      { value: 'accelerated', label: 'accelerated' },
      { value: 'steady', label: 'steady' },
      { value: 'fast', label: 'fast' },
      { value: 'gentle', label: 'gentle' },
    ],
  },
  {
    key: 'followOutput',
    section: 'Scroll',
    label: 'New output',
    help: 'A transcript follows the newest output, or stays where it is until you scroll down.',
    options: [
      { value: 'follow', label: 'follow' },
      { value: 'manual', label: 'stay put' },
    ],
  },
  {
    key: 'promptNavigation',
    section: 'Scroll',
    label: 'Prompt navigation',
    help: 'A bar above the transcript naming the turn on screen, with the prompts before and after it (in place of the sticky prompt).',
    options: ON_OFF,
  },
  {
    key: 'stickyHeaders',
    section: 'Scroll',
    label: 'Sticky prompt',
    help: 'Pin the prompt header that stays under the top edge.',
    options: [INHERIT, { value: true, label: 'on' }, { value: false, label: 'off' }],
  },
  {
    key: 'stickyPromptLabel',
    section: 'Scroll',
    label: 'Sticky prompt label',
    help: 'The label before the pinned prompt at the top of a transcript.',
    options: [
      { value: 'prompt', label: '▌ PROMPT' },
      { value: 'bar', label: '▌' },
      { value: 'none', label: 'none' },
    ],
  },

  // Text
  {
    key: 'systemTypography',
    section: 'Text',
    label: 'System typography',
    webOnly: true,
    help: 'Use system fonts for prose and navigation while preserving code fonts.',
    options: ON_OFF,
  },
  {
    key: 'terminalText',
    section: 'Text',
    label: 'Terminal typography',
    help: 'Use a monospace transcript with highlighted Markdown emphasis and dim markers.',
    options: ON_OFF,
  },
  {
    key: 'proseSize',
    section: 'Text',
    label: 'Prose size',
    webOnly: true,
    help: 'Set transcript text size in pixels. Code keeps its own font.',
    options: [
      { value: 'auto', label: 'auto' },
      { value: '13', label: '13' },
      { value: '14', label: '14' },
      { value: '15', label: '15' },
      { value: '16', label: '16' },
      { value: '18', label: '18' },
    ],
  },
  {
    key: 'proseLeading',
    section: 'Text',
    label: 'Line spacing',
    webOnly: true,
    help: 'Line height for transcript prose.',
    options: [
      { value: 'auto', label: 'auto' },
      { value: '1.35', label: '1.35' },
      { value: '1.5', label: '1.5' },
      { value: '1.65', label: '1.65' },
      { value: '1.8', label: '1.8' },
    ],
  },
  {
    key: 'neutralEmphasis',
    section: 'Text',
    label: 'Neutral emphasis',
    help: 'Keep bold text and bullets bright and use cyan for inline code.',
    options: ON_OFF,
  },
  {
    key: 'codeBlocks',
    section: 'Text',
    label: 'Code blocks',
    help: 'Draw fenced code as before, or on a panel headed by its language. On the web the panel has a copy button.',
    options: [
      { value: 'plain', label: 'plain' },
      { value: 'card', label: 'card' },
    ],
  },
  {
    key: 'tableLayout',
    section: 'Text',
    label: 'Table layout',
    help: 'A grid, a panel of labelled values for each row, or panels only when the columns would be too narrow to read.',
    options: [
      { value: 'grid', label: 'grid' },
      { value: 'records', label: 'records' },
      { value: 'auto', label: 'records when narrow' },
    ],
  },
  {
    key: 'terminalCode',
    section: 'Text',
    label: 'Terminal code blocks',
    help: 'Show unboxed Markdown code without a language bar. Use green keywords and amber strings in the terminal.',
    options: ON_OFF,
  },
  {
    key: 'taskMarkers',
    section: 'Text',
    label: 'Task checkboxes',
    help: 'How a markdown task list draws done and open items.',
    options: [
      { value: 'box', label: '☑ ☐' },
      { value: 'brackets', label: '[x] [ ]' },
      { value: 'circles', label: '● ○' },
    ],
  },
  {
    key: 'tableBorder',
    section: 'Text',
    label: 'Table border',
    help: 'The lines drawn around markdown tables.',
    options: [
      { value: 'single', label: 'single' },
      { value: 'rounded', label: 'rounded' },
      { value: 'double', label: 'double' },
      { value: 'heavy', label: 'heavy' },
    ],
  },
  {
    key: 'innerTables',
    section: 'Text',
    label: 'Internal table rules',
    help: 'Use the available width with column separators and a header rule, leaving the outside open.',
    options: ON_OFF,
  },

  // Diffs
  {
    key: 'diffLayout',
    section: 'Diffs',
    label: 'Diff layout',
    help: 'Pin stacked or side-by-side diffs.',
    options: [INHERIT, { value: 'stack', label: 'stacked' }, { value: 'split', label: 'split' }],
  },
  { key: 'diffPreview', section: 'Diffs', label: 'Diff previews', help: 'A few changed lines under a folded edit, or its heading alone.', options: ON_OFF },
  {
    key: 'detailedEdits',
    section: 'Diffs',
    label: 'Detailed edit previews',
    help: 'Show up to 14 syntax-highlighted lines with available line numbers, three lines of leading context and colored change markers in stream diffs.',
    options: ON_OFF,
  },
  {
    key: 'diffMarkers',
    section: 'Diffs',
    label: 'Diff markers',
    help: 'The added and removed column of a diff drawn in the transcript.',
    options: [
      { value: 'plain', label: '+ -' },
      { value: 'bars', label: '▌' },
      { value: 'arrows', label: '▸ ◂' },
      { value: 'dots', label: '● ○' },
    ],
  },

  // Activity
  {
    key: 'composerStatus',
    section: 'Activity',
    label: 'Turn status',
    help: 'The working row above the composer: a ▌ rail on a raised band, or a ● dot in line with the text.',
    options: [
      { value: 'rail', label: '▌ rail' },
      { value: 'dot', label: '● dot' },
    ],
  },
  {
    key: 'composerStatusMarker',
    section: 'Activity',
    label: 'Status glyph',
    help: "The glyph leading the composer's turn status. Auto follows the status style.",
    options: [
      { value: 'auto', label: 'auto' },
      { value: '▌', label: '▌' },
      { value: '●', label: '●' },
      { value: '◆', label: '◆' },
      { value: '›', label: '›' },
    ],
  },
  {
    key: 'workingAnimation',
    section: 'Activity',
    label: 'Working animation',
    help: 'Choose the movement and appearance of the active turn indicator.',
    options: [
      { value: 'spinner', label: 'spinner' },
      { value: 'pulse', label: 'subtle pulse' },
      { value: 'steady', label: 'steady' },
      { value: 'status-text', label: 'status text' },
      { value: 'flash', label: 'flashing marker' },
    ],
  },
  {
    key: 'spinnerFrames',
    section: 'Activity',
    label: 'Spinner frames',
    help: "The frames of the composer's waiting spinner and the idle ticker.",
    options: [
      { value: 'auto', label: 'per session' },
      { value: 'braille', label: 'braille' },
      { value: 'sweep', label: 'sweep' },
      { value: 'circle', label: 'half circle' },
      { value: 'arc', label: 'arc' },
      { value: 'quadrant', label: 'blocks' },
      { value: 'ascii', label: 'ascii | / - \\' },
      { value: 'dots', label: 'dots' },
    ],
  },
  {
    key: 'workingSpeed',
    section: 'Activity',
    label: 'Working marker speed',
    help: 'How fast an animated working marker beats.',
    options: [
      { value: 'slow', label: 'slow' },
      { value: 'default', label: 'default' },
      { value: 'fast', label: 'fast' },
    ],
  },
  {
    key: 'liveReasoning',
    section: 'Activity',
    label: 'Live reasoning',
    help: "A preview of the model's reasoning above the composer while it thinks.",
    options: ON_OFF,
  },
  {
    key: 'liveText',
    section: 'Activity',
    label: 'Live reply text',
    help: 'The streaming reply above the composer (stream views draw it in the transcript instead).',
    options: ON_OFF,
  },
  {
    key: 'streamReveal',
    section: 'Activity',
    label: 'Reply reveal',
    help: 'How a reply appears while it streams: as it arrives, a whole line at a time, a paragraph at a time, or all at once when the step ends. The finished text is the same.',
    options: [
      { value: 'live', label: 'as it arrives' },
      { value: 'lines', label: 'by line' },
      { value: 'paragraphs', label: 'by paragraph' },
      { value: 'steps', label: 'when done' },
    ],
  },
  {
    key: 'streamRefresh',
    section: 'Activity',
    label: 'Streaming refresh',
    help: 'How often a reply is redrawn as it streams. Slower costs less CPU; the text arrives at the same speed.',
    options: [
      { value: 'auto', label: 'auto' },
      { value: 'fast', label: '16ms' },
      { value: 'smooth', label: '50ms' },
      { value: 'relaxed', label: '120ms' },
      { value: 'slow', label: '300ms' },
    ],
  },
  {
    key: 'toolsRow',
    section: 'Activity',
    label: 'Live tools row',
    help: 'The row over the composer listing the tools a turn is running: every tool, only the running ones, a count, or hidden.',
    options: [
      { value: 'all', label: 'all tools' },
      { value: 'running', label: 'running only' },
      { value: 'count', label: 'count' },
      { value: 'off', label: 'hidden' },
    ],
  },
  {
    key: 'toolsLatest',
    section: 'Activity',
    label: 'Live tools shown',
    help: 'How many of the newest tools the row names.',
    options: [
      { value: 'all', label: 'all' },
      { value: '3', label: 'latest 3' },
      { value: '1', label: 'latest 1' },
    ],
  },
  {
    key: 'toolsLabel',
    section: 'Activity',
    label: 'Live tools label',
    help: 'The word that starts the row.',
    options: [
      { value: 'default', label: 'tools' },
      { value: 'running', label: 'Running' },
      { value: 'none', label: 'none' },
    ],
  },
  {
    key: 'toolsMarks',
    section: 'Activity',
    label: 'Live tools marks',
    help: 'The marks after each tool: running and finished.',
    options: [
      { value: 'default', label: '● ✓' },
      { value: 'ascii', label: '* +' },
      { value: 'none', label: 'none' },
    ],
  },
  {
    key: 'toolsSeparator',
    section: 'Activity',
    label: 'Live tools separator',
    help: 'What sits between the tools.',
    options: [
      { value: 'spaces', label: 'spaces' },
      { value: 'dots', label: ' · ' },
      { value: 'bars', label: ' │ ' },
    ],
  },
  { key: 'idleTicker', section: 'Activity', label: 'Idle ticker', help: 'The "on standby" line under an idle transcript.', options: ON_OFF },
  {
    key: 'idleTickerSpeed',
    section: 'Activity',
    label: 'Standby animation',
    help: "How fast the idle ticker's spinner turns.",
    options: [
      { value: 'slow', label: 'slow' },
      { value: 'default', label: 'default' },
      { value: 'fast', label: 'fast' },
    ],
  },
  {
    key: 'hideIdleStatus',
    section: 'Activity',
    label: 'Hide idle indicator',
    webOnly: true,
    help: 'Hide the waiting indicator while following the transcript.',
    options: ON_OFF,
  },

  // Stats
  {
    key: 'stripContext',
    section: 'Stats',
    label: 'Strip context',
    help: 'Context usage. Off, it and the plan limit still appear once they need attention.',
    options: ON_OFF,
  },
  {
    key: 'stripContextStyle',
    section: 'Stats',
    label: 'Strip context as',
    help: 'The usual reading, a percentage, or a five-step bar.',
    options: [
      { value: 'default', label: 'usual' },
      { value: 'percent', label: 'percentage' },
      { value: 'bar', label: '▰▰▱▱▱ bar' },
    ],
  },
  { key: 'stripCost', section: 'Stats', label: 'Strip cost', help: "The session's estimated cost at list price.", options: ON_OFF },
  {
    key: 'stripLimits',
    section: 'Stats',
    label: 'Strip limits',
    help: 'Claude plan windows: the one closest to full, all of them, or none. One at 75% or more always shows.',
    options: [
      { value: 'tightest', label: 'closest' },
      { value: 'all', label: 'all' },
      { value: 'off', label: 'off' },
    ],
  },
  {
    key: 'stripTokens',
    section: 'Stats',
    label: 'Strip last tokens',
    help: "The newest reply's input and output tokens, where the provider reports them.",
    options: ON_OFF,
  },
  {
    key: 'stripCache',
    section: 'Stats',
    label: 'Strip cache hits',
    help: "How much of the session's input came from the prompt cache, where reported.",
    options: ON_OFF,
  },
  { key: 'stripLines', section: 'Stats', label: 'Strip lines changed', help: 'Lines added and removed, estimated from Edit and Write calls.', options: ON_OFF },
  {
    key: 'stripDuration',
    section: 'Stats',
    label: 'Strip active time',
    help: 'Time spent in turns, not counting the idle time between them.',
    options: ON_OFF,
  },

  // Behaviour
  {
    key: 'lightweight',
    section: 'Behaviour',
    label: 'Lightweight',
    help: 'Pin lightweight windows: folded cards, last page mounted.',
    options: [INHERIT, { value: true, label: 'on' }, { value: false, label: 'off' }],
  },
  {
    key: 'prefetch',
    section: 'Behaviour',
    label: 'Read-ahead',
    help: 'Which neighbouring sessions are made ready so they open at once. The next one is kept on disk; one or two each side are also held in memory.',
    options: [
      { value: 'off', label: 'off' },
      { value: 'next', label: 'the next one' },
      { value: 'near', label: 'one each side' },
      { value: 'default', label: 'two each side' },
    ],
  },
  {
    key: 'openDelay',
    section: 'Behaviour',
    label: 'Open delay',
    help: 'How long a session waits before it loads while you move through the list.',
    options: [
      { value: 'instant', label: 'instant' },
      { value: 'default', label: '70ms' },
      { value: 'patient', label: '200ms' },
    ],
  },
  {
    key: 'livePoll',
    section: 'Behaviour',
    label: 'Live-turn check',
    help: 'How often the app looks for turns running elsewhere. Slower is cheaper.',
    options: [
      { value: 'fast', label: '0.7s' },
      { value: 'default', label: '1.5s' },
      { value: 'slow', label: '3s' },
    ],
  },
  {
    key: 'gitPoll',
    section: 'Behaviour',
    label: 'Git check',
    help: 'How often the composer re-reads the branch and dirty state while it changes.',
    options: [
      { value: 'fast', label: '2.5s' },
      { value: 'default', label: '5s' },
      { value: 'slow', label: '15s' },
    ],
  },
  {
    key: 'doubleClick',
    section: 'Behaviour',
    label: 'Double-click time',
    help: 'How close two clicks must be to count as a double-click.',
    options: [
      { value: 'quick', label: '250ms' },
      { value: 'default', label: '400ms' },
      { value: 'relaxed', label: '600ms' },
    ],
  },
  {
    key: 'notifyAfter',
    section: 'Behaviour',
    label: 'Notify when done after',
    help: 'A finished turn notifies you only if it ran at least this long.',
    options: [
      { value: 'never', label: 'never' },
      { value: '4s', label: '4s' },
      { value: 'default', label: '8s' },
      { value: '30s', label: '30s' },
      { value: '2m', label: '2m' },
    ],
  },

  // Icons
  {
    key: 'iconSet',
    section: 'Icons',
    label: 'Icon set',
    help: 'Default for the whole view. Select a Nerd Font Mono in your terminal for anything but Standard. Powerline, Diamond, Slanted, Pixelated and Flame follow Oh My Posh themes (agnoster, atomic, blue-owl, slimfat, nu4a) and join toolbar segments with their separators.',
    options: [...BASIC_ICONS, ...SEGMENT_ICONS],
  },
  {
    key: 'toolbarIconSet',
    section: 'Icons',
    label: 'Toolbar icons',
    help: 'Choose icons for the Omni Bar. The segmented sets also join its segments.',
    options: [...AREA_ICONS, ...SEGMENT_ICONS],
  },
  { key: 'tabIconSet', section: 'Icons', label: 'Tab icons', help: 'Choose the glyphs used for session-tab status and controls.', options: AREA_ICONS },
  {
    key: 'railIconSet',
    section: 'Icons',
    label: 'Rail icons',
    help: 'Choose icons for the session rail’s search and new-session controls.',
    options: AREA_ICONS,
  },
  { key: 'transcriptIconSet', section: 'Icons', label: 'Transcript icons', help: 'Choose icons for automatic transcript markers.', options: AREA_ICONS },
  {
    key: 'scrollbarIconSet',
    section: 'Icons',
    label: 'Scrollbar icons',
    help: 'Choose icons for prompt, result and error markers when the scrollbar is set to with markers.',
    options: AREA_ICONS,
  },
  { key: 'composerIconSet', section: 'Icons', label: 'Composer icons', help: 'Choose icons for the prompt and composer status labels.', options: AREA_ICONS },
  {
    key: 'windowIconSet',
    section: 'Icons',
    label: 'Window icons',
    help: 'Choose icons for shared window controls such as layout, expand and close.',
    options: AREA_ICONS,
  },
  { key: 'popupIconSet', section: 'Icons', label: 'Popup icons', help: 'Choose icons for popup controls and menu selection.', options: AREA_ICONS },
  { key: 'workspaceIconSet', section: 'Icons', label: 'Workspace icons', help: 'Choose icons for workspace switcher controls.', options: AREA_ICONS },
]

// The side panel's surfaces come from the plugin catalog, which this module
// must not import (lib/tuiState.ts reads it); the host registers them.
export function setViewThemeOptions(ids: readonly string[], label: (id: string) => string) {
  const field = FIELD_BY_KEY.get('viewTheme')!
  field.options = [INHERIT, ...ids.map((value) => ({ value, label: label(value) }))]
}

let sidePanelSurfaces: readonly ViewSpecFieldOption[] = []
/** Called once by the TUI with every side-panel surface it can open (built-ins and plugins). */
export function registerViewSidePanelSurfaces(surfaces: readonly { kind: string; label: string }[]): void {
  sidePanelSurfaces = surfaces.map((surface) => ({ value: surface.kind, label: surface.label.toLowerCase() }))
  const field = VIEW_SPEC_FIELDS.find((candidate) => candidate.key === 'sidePanel')!
  ;(field as { options: readonly ViewSpecFieldOption[] }).options = [KEEP, { value: 'closed', label: 'closed' }, ...sidePanelSurfaces]
}

const FIELD_BY_KEY = new Map(VIEW_SPEC_FIELDS.map((field) => [field.key, field]))
export function viewSpecField(key: ViewSpecKey): ViewSpecField | undefined {
  return FIELD_BY_KEY.get(key)
}

// Evaluate the resolved draft, never the overrides. A temporarily inactive
// preference survives a base change, save, reload and re-enabling its parent.
export function viewSpecDisabledReason(spec: ViewSpec, key: ViewSpecKey): string | null {
  if (spec.sessionRail === false && key !== 'sessionRail' && viewSpecField(key)?.section === 'Rail') {
    return 'Set Session rail to shown.'
  }
  const stream = spec.flow === 'stream'
  const markers = spec.messageLayout !== 'continuous'
  const markerReason = !stream
    ? 'Choose stream in Message flow.'
    : !markers
      ? 'Choose markers in Message layout.'
      : spec.replyMarker !== 'tone'
        ? 'Set Reply marker to by tone.'
        : null
  const activityReason = spec.railStyle === 'explorer' ? 'Set Rail style to sessions.' : spec.railSections !== 'off' ? 'Turn off Rail sections.' : null
  const toolsHidden = spec.cardFilter === 'prompts' || spec.cardFilter === 'prose'
  switch (key) {
    case 'centeredWidth':
      return (spec.transcriptWidth ?? spec.textWidth) === 'full' ? 'Choose centred in Transcript width.' : null
    case 'showThinking':
    case 'showClaudeSummaries':
    case 'replyTimestamps':
      return spec.cardFilter === 'prompts' ? 'Show more than just prompts.' : null
    case 'thinking':
    case 'thinkingFold':
      if (spec.cardFilter === 'prompts') return 'Show more than just prompts.'
      if (!spec.showThinking) return 'Set Thinking to shown.'
      if (key === 'thinkingFold') return markerReason ?? (spec.thinking !== 'compact' ? 'Set Thinking style to one-line preview.' : null)
      return null
    case 'noticeMarkers':
      return !spec.showBackgroundNotifications ? 'Show Background notices.' : null
    case 'promptRuleStyle':
      return !stream ? 'Choose stream in Message flow.' : !spec.promptRule ? 'Turn on Prompt rule.' : null
    case 'promptShape':
    case 'limitBubbles':
      if (spec.messageLayout !== 'bubbles') return 'Choose right-aligned prompts in Message layout.'
      return key === 'limitBubbles' && spec.promptShape === 'band' ? 'Choose bubble or compact in Prompt shape.' : null
    case 'subagentGlyphs':
      return spec.agentList === 'none' ? 'Show Subagents at work.' : null
    case 'agentToolMarker':
    case 'agentRunningMarker':
    case 'agentFailedMarker':
      if (stream) return 'Choose cards in Message flow.'
      if (spec.agentCards === 'none') return 'Turn on Agent cards.'
      return toolsHidden || spec.showToolCalls === false ? 'Show tool calls in the transcript.' : null
    case 'agentUserMarker':
    case 'agentReplyMarker':
      return stream ? 'Choose cards in Message flow.' : null
    case 'cardBorder':
    case 'cardSelectedMarker':
    case 'cardCursorMarker':
      if (stream) return 'Choose cards in Message flow.'
      return key === 'cardCursorMarker' && spec.cursor === 'none' ? 'Set Cursor to card.' : null
    case 'cursorMarker':
      return markerReason ?? (spec.cursor === 'none' ? 'Set Cursor to card.' : null)
    case 'cardGap':
      return !stream ? 'Choose stream in Message flow.' : null
    case 'proseColumns':
      return stream || (spec.composerWidth === 'reader' && spec.transcriptWidth !== 'full') ? null : 'Choose stream or reader-column dock width.'
    case 'showToolCalls':
    case 'toolWidth':
    case 'toolGrouping':
    case 'toolRows':
    case 'toolLabels':
    case 'toolHints':
    case 'toolColors':
    case 'compactTools':
    case 'tightTools':
    case 'mutedTools':
    case 'commandDigest':
    case 'foldSteps':
    case 'groupActivity':
    case 'diffPreview':
    case 'detailedEdits':
    case 'diffMarkers':
    case 'diffLayout':
      if (key === 'toolWidth' && !stream) return 'Choose stream in Message flow.'
      if (toolsHidden) return 'Set Show to everything or no system rows.'
      if (key !== 'showToolCalls' && spec.showToolCalls === false) return 'Show Tool calls.'
      return key === 'foldSteps' && !spec.groupActivity ? 'Turn on Group successful tools.' : null
    case 'singleRowComposer':
      return !spec.compactComposer ? 'Turn on Compact composer.' : null
    case 'composerTitle':
      return spec.compactComposer ? 'Turn off Compact composer.' : null
    case 'terminalSessionTitle':
    case 'stripClock':
    case 'stripHost':
    case 'detailedStrip':
      return !spec.terminalComposer ? 'Turn on Terminal input.' : null
    case 'stripFolderStyle':
      return !spec.stripFolder ? 'Turn on Strip folder.' : null
    case 'tabStyle':
      if (spec.workspaceSwitcher && spec.workspaceTabStyle === null) return null
      return spec.tabs === false ? 'Turn on Session tabs.' : null
    case 'tabOrientation':
    case 'tabWidth':
    case 'tabClose':
    case 'tabNumbers':
    case 'tabIcons':
    case 'tabSeparators':
    case 'tabTitle':
    case 'tabTruncate':
    case 'selectedTab':
    case 'tabStripFill':
    case 'tabHover':
    case 'tabAccent':
    case 'tabActivity':
    case 'tabIconSet':
    case 'tabOverflow':
      if (spec.tabs === false) return 'Turn on Session tabs.'
      return key === 'tabOverflow' && spec.tabOrientation === 'vertical' ? 'Set Tab layout to top.' : null
    case 'workspaceTabStyle':
      return !spec.workspaceSwitcher ? 'Turn on Show workspace switcher.' : null
    case 'activitySidebar':
      return activityReason
    case 'historyBottom':
    case 'sidebarFooter':
    case 'recentExpanded':
    case 'settledExpanded':
      return activityReason ?? (!spec.activitySidebar ? 'Turn on Activity sidebar.' : null)
    case 'sessionCards':
    case 'cardMetadata':
      if (spec.railStyle === 'explorer') return 'Set Rail style to sessions.'
      return key === 'cardMetadata' && !spec.sessionCards ? 'Turn on Session cards.' : null
    case 'fleetLabel':
      return spec.fleetStrip === false ? 'Turn on Fleet strip.' : null
    case 'focusStripe':
    case 'insetPanels':
      return spec.borders === true && spec.borderTheme !== 'none' ? 'Turn off Borders.' : null
    case 'scrollbarStyle':
      return spec.scrollbar === 'hidden' ? 'Choose a visible Scrollbar.' : null
    case 'scrollMarkerJump':
    case 'scrollbarIconSet':
      return spec.scrollbar !== 'markers' ? 'Set Scrollbar to with markers.' : null
    case 'stickyHeaders':
      return spec.promptNavigation ? 'Turn off Prompt navigation. It pins the prompt.' : null
    case 'stickyPromptLabel':
      return spec.promptNavigation ? 'Turn off Prompt navigation.' : spec.stickyHeaders === false ? 'Turn on Sticky prompt.' : null
    case 'toolsLabel':
    case 'toolsLatest':
    case 'toolsSeparator':
    case 'toolsMarks':
      if (spec.toolsRow === 'off') return 'Turn on Live tools row.'
      if (key === 'toolsLabel') return null
      if (spec.toolsRow === 'count') return 'Choose a list in Live tools row.'
      if (key === 'toolsSeparator' && spec.toolsLatest === '1') return 'Show more than one live tool.'
      return null
    case 'idleTickerSpeed':
      return !spec.idleTicker ? 'Turn on Idle ticker.' : null
    default:
      return null
  }
}

/** The next (or previous) value of a field, wrapping. */
export function cycleViewSpecValue(spec: ViewSpec, key: ViewSpecKey, step: 1 | -1 = 1): ViewSpec[ViewSpecKey] {
  const options = FIELD_BY_KEY.get(key)?.options ?? []
  const index = options.findIndex((option) => option.value === spec[key])
  const next = options[(index + step + options.length) % options.length]
  return next ? next.value : spec[key]
}

export function viewSpecValueLabel(spec: ViewSpec, key: ViewSpecKey): string {
  return FIELD_BY_KEY.get(key)?.options.find((option) => option.value === spec[key])?.label ?? String(spec[key])
}

// ── custom views ───────────────────────────────────────────────────────────

export type CustomViewOverrides = Partial<ViewSpec>
export type CustomView = {
  id: string
  name: string
  base: TuiTranscriptView
  overrides: CustomViewOverrides
  /** A studio draft editing the built-in `base` itself rather than a view of its own. */
  builtin?: true
}

/**
 * Edits to the built-in views, by view: the same diff form as a custom view.
 * An empty entry is the built-in as it ships; resetting deletes the entry.
 */
export type BuiltinViewOverrides = Partial<Record<TuiTranscriptView, CustomViewOverrides>>

export function normalizeBuiltinViewOverrides(raw: unknown): BuiltinViewOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const result: BuiltinViewOverrides = {}
  for (const [view, overrides] of Object.entries(raw as Record<string, unknown>)) {
    if (!VIEW_SPEC_BASES.includes(view as TuiTranscriptView)) continue
    const normalized = normalizeViewSpecOverrides(overrides)
    if (Object.keys(normalized).length) result[view as TuiTranscriptView] = normalized
  }
  return result
}

/** The id a studio draft of a built-in carries; never stored as a custom view. */
export function builtinDraftId(view: TuiTranscriptView): string {
  return `builtin-${view}`
}

export const CUSTOM_VIEW_NAME_MAX = 24

const LEGACY_MARKERS: Record<string, Pick<ViewSpec, 'promptMarker' | 'replyMarker'>> = {
  tone: { promptMarker: '❯', replyMarker: 'tone' },
  codex: { promptMarker: '›', replyMarker: '•' },
  claude: { promptMarker: '❯', replyMarker: '•' },
  copilot: { promptMarker: '❯', replyMarker: '●' },
}

/** Keeps only fields and values the registry knows; anything else in tui.json is dropped. */
export function normalizeViewSpecOverrides(raw: unknown): CustomViewOverrides {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const result: Record<string, unknown> = {}
  const legacy = raw as Record<string, unknown>
  if (!('viewTheme' in legacy) && (typeof legacy.slateCanvas === 'boolean' || typeof legacy.blackCanvas === 'boolean')) {
    result.viewTheme = legacy.slateCanvas === true ? 'canvas-slate' : legacy.blackCanvas === true ? 'canvas-black' : null
  }
  for (const [key, value] of Object.entries(legacy)) {
    if (key === 'viewTheme' && typeof value === 'string' && /^[a-z0-9_+-]{1,128}$/.test(value)) {
      result[key] = value
      continue
    }
    // Views saved before markers split into a prompt and a reply glyph.
    if (key === 'markers' && typeof value === 'string' && value in LEGACY_MARKERS) {
      Object.assign(result, LEGACY_MARKERS[value])
      continue
    }
    if (key === 'messageLayout' && value === 'quiet') {
      result[key] = 'bubbles'
      continue
    }
    const field = FIELD_BY_KEY.get(key as ViewSpecKey)
    // A side-panel surface may belong to a plugin not loaded in this process; it is checked when applied.
    if (key === 'sidePanel' && typeof value === 'string' && /^[a-z0-9-]{1,40}$/.test(value)) result[key] = value
    else if (field && field.options.some((option) => option.value === value)) result[key] = value
  }
  return result as CustomViewOverrides
}

export function normalizeCustomViews(raw: unknown): CustomView[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const views: CustomView[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const { id, name, base, overrides } = entry as Record<string, unknown>
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id) || seen.has(id)) continue
    if (!VIEW_SPEC_BASES.includes(base as TuiTranscriptView)) continue
    const label = typeof name === 'string' && name.trim() ? name.trim().slice(0, CUSTOM_VIEW_NAME_MAX) : 'Custom view'
    seen.add(id)
    views.push({ id, name: label, base: base as TuiTranscriptView, overrides: normalizeViewSpecOverrides(overrides) })
  }
  return views
}

/** The fields of `spec` that differ from its base: what a custom view stores. */
export function viewSpecDiff(base: TuiTranscriptView, spec: ViewSpec): CustomViewOverrides {
  const preset = BUILTIN_VIEW_SPECS[base]
  const diff: Record<string, unknown> = {}
  for (const field of VIEW_SPEC_FIELDS) if (spec[field.key] !== preset[field.key]) diff[field.key] = spec[field.key]
  return diff as CustomViewOverrides
}

const customSpecCache = new WeakMap<CustomView, ViewSpec>()
export function customViewSpec(view: CustomView): ViewSpec {
  let spec = customSpecCache.get(view)
  if (!spec) {
    spec = { ...BUILTIN_VIEW_SPECS[view.base], ...view.overrides }
    customSpecCache.set(view, spec)
  }
  return spec
}

const editedBuiltinCache = new WeakMap<CustomViewOverrides, ViewSpec>()
/** A built-in as the user left it: the preset plus their edits. */
export function builtinViewSpec(view: TuiTranscriptView, edits: BuiltinViewOverrides | null | undefined): ViewSpec {
  const overrides = edits?.[view]
  if (!overrides) return BUILTIN_VIEW_SPECS[view]
  let spec = editedBuiltinCache.get(overrides)
  if (!spec) {
    spec = { ...BUILTIN_VIEW_SPECS[view], ...overrides }
    editedBuiltinCache.set(overrides, spec)
  }
  return spec
}

/**
 * The spec on screen. A custom view starts from the built-in as it ships, not
 * as edited, so editing STREAM does not move views built on STREAM.
 */
export function resolveViewSpec(view: TuiTranscriptView, custom: CustomView | null, edits?: BuiltinViewOverrides | null): ViewSpec {
  return custom ? customViewSpec(custom) : builtinViewSpec(view, edits)
}

export function newCustomViewId(existing: readonly CustomView[]): string {
  const taken = new Set(existing.map((view) => view.id))
  for (let n = 1; ; n += 1) if (!taken.has(`view-${n}`)) return `view-${n}`
}

// ── derived ────────────────────────────────────────────────────────────────

const cardStyleCache = new WeakMap<ViewSpec, ViewCardStyle>()
/** The card's slice of a spec, one object per spec so memoized cards keep their props. */
export function viewCardStyle(spec: ViewSpec): ViewCardStyle {
  let style = cardStyleCache.get(spec)
  if (!style) {
    style = {
      foldSteps: spec.foldSteps,
      commandDigest: spec.commandDigest,
      noticeMarkers: spec.noticeMarkers,
      detailedEdits: spec.detailedEdits,
      neutralEmphasis: spec.neutralEmphasis,
      terminalText: spec.terminalText,
      paddedPrompts: spec.paddedPrompts,
      limitBubbles: spec.limitBubbles,
      attachmentLabels: spec.attachmentLabels,
      tightTools: spec.tightTools,
      mutedTools: spec.mutedTools,
      promptShape: spec.promptShape,
      iconSet: spec.transcriptIconSet ?? spec.iconSet,
      messageLayout: spec.messageLayout,
      promptMarker: spec.promptMarker,
      replyMarker: spec.replyMarker,
      markerColor: spec.markerColor,
      promptBand: spec.promptBand,
      promptRule: spec.promptRule,
      userBold: spec.userBold,
      thinking: spec.thinking,
      toolRows: spec.toolRows,
      activityMarker: spec.activityMarker,
      turnRuleGlyph: spec.turnRuleGlyph,
      diffMarkers: spec.diffMarkers,
      toolHints: spec.toolHints,
      timeFormat: spec.timeFormat,
      toolColors: spec.toolColors,
      toolLabels: spec.toolLabels,
      cardBorder: spec.cardBorder,
      promptRuleStyle: spec.promptRuleStyle,
      taskMarkers: spec.taskMarkers,
      tableBorder: spec.tableBorder,
      hangIndent: spec.hangIndent,
      cardGap: spec.cardGap,
      markerAccent: spec.markerAccent,
      proseColumns: spec.proseColumns,
      toolWidth: spec.toolWidth,
      cursorMarker: spec.cursorMarker,
      cardCursorMarker: spec.cardCursorMarker,
      cardSelectedMarker: spec.cardSelectedMarker,
      thinkingFold: spec.thinkingFold,
      truncationMarker: spec.truncationMarker,
      treeConnector: spec.treeConnector,
      statusOkMarker: spec.statusOkMarker,
      statusFailedMarker: spec.statusFailedMarker,
      statusWarnMarker: spec.statusWarnMarker,
      agentToolMarker: spec.agentToolMarker,
      agentRunningMarker: spec.agentRunningMarker,
      agentFailedMarker: spec.agentFailedMarker,
      agentUserMarker: spec.agentUserMarker,
      agentReplyMarker: spec.agentReplyMarker,
      promptTimestamps: spec.promptTimestamps,
      replyTimestamps: spec.replyTimestamps,
      diffPreview: spec.diffPreview,
      textWidth: spec.textWidth,
      turnRules: spec.turnBoundaries === 'rules' || spec.turnBoundaries === 'summary-only',
      plainTurnSummary: viewPlainTurnSummary(spec),
    }
    cardStyleCache.set(spec, style)
  }
  return style
}

// Stable across repaints and identical for both renderers.
const completionVerbs = ['Brewed', 'Churned', 'Crunched', 'Cooked']
export function completionVerb(completedAt: number) {
  return completionVerbs[Math.abs(Math.floor(completedAt / 1000)) % completionVerbs.length]
}

export function viewPlainTurnSummary(spec: ViewSpec): boolean | 'clock' | 'varied' {
  return spec.turnBoundaries === 'varied-line' ? 'varied' : spec.turnBoundaries === 'timed-line' ? 'clock' : spec.turnBoundaries === 'summary-line'
}

/** Turn landmarks: a rule only where it carries a summary, else a blank `break`. */
export function viewQuietTurns(spec: ViewSpec): boolean {
  return spec.turnBoundaries === 'summary-only' || Boolean(viewPlainTurnSummary(spec)) || spec.turnBoundaries === 'gaps'
}

const nestedStyleCache = new WeakMap<ViewCardStyle, ViewCardStyle>()
/**
 * Keep the parent’s display settings inside tool groups. Only the outer
 * row owns the provider summary and turn framing.
 */
export function nestedViewCardStyle(parent: ViewCardStyle): ViewCardStyle {
  let style = nestedStyleCache.get(parent)
  if (!style) {
    const continuous = parent.messageLayout === 'continuous'
    style = {
      ...parent,
      promptBand: continuous ? 'continuous' : 'stream',
      userBold: !continuous,
      turnRules: !continuous,
      toolRows: parent.toolRows === 'activity-log' ? parent.toolRows : 'default',
    }
    nestedStyleCache.set(parent, style)
  }
  return style
}

// ── tabs ───────────────────────────────────────────────────────────────────

export type TabDisplay = Pick<
  ViewSpec,
  | 'selectedTab'
  | 'iconSet'
  | 'tabStyle'
  | 'tabWidth'
  | 'tabClose'
  | 'tabNumbers'
  | 'tabIcons'
  | 'tabSeparators'
  | 'tabTitle'
  | 'tabStripFill'
  | 'tabHover'
  | 'tabAccent'
  | 'tabActivity'
  | 'tabOverflow'
  | 'tabTruncate'
>
const tabDisplayCache = new WeakMap<ViewSpec, TabDisplay>()
/** The strip's slice of a spec, one object per spec so memos keyed on it hold. */
export function viewTabDisplay(spec: ViewSpec): TabDisplay {
  let display = tabDisplayCache.get(spec)
  if (!display) {
    display = {
      selectedTab: spec.selectedTab,
      iconSet: spec.tabIconSet ?? spec.iconSet,
      tabStyle: spec.tabStyle,
      tabWidth: spec.tabWidth,
      tabClose: spec.tabClose,
      tabNumbers: spec.tabNumbers,
      tabIcons: spec.tabIcons,
      tabSeparators: spec.tabSeparators,
      tabTitle: spec.tabTitle,
      tabStripFill: spec.tabStripFill,
      tabHover: spec.tabHover,
      tabAccent: spec.tabAccent,
      tabActivity: spec.tabActivity,
      tabOverflow: spec.tabOverflow,
      tabTruncate: spec.tabTruncate,
    }
    tabDisplayCache.set(spec, display)
  }
  return display
}
export const DEFAULT_TAB_DISPLAY: TabDisplay = viewTabDisplay(BUILTIN_VIEW_SPECS.conversation)

// ── the web renderer ───────────────────────────────────────────────────────
// The web timeline draws from a smaller set of switches than the TUI. A view
// is the same record in both; these are the fields the web honours, and what
// a spec asks of the web's own settings when it is applied there.

export const WEB_VIEW_FIELDS: ReadonlySet<ViewSpecKey> = new Set<ViewSpecKey>([
  'flow',
  'toolGrouping',
  'agentCards',
  'foldDefault',
  'cardFilter',
  'density',
  'transcriptWidth',
  'textWidth',
  'diffLayout',
  'stickyHeaders',
  'promptNavigation',
  'sessionRail',
  'contextSidebar',
  'composerWidth',
  'composer',
  'composerStatus',
  'composerBorder',
  'composerSize',
  'workingAnimation',
  'composerPrompt',
  'composerPlaceholder',
  'stripModel',
  'stripEffort',
  'stripBadge',
  'stripSeparator',
  'stripColor',
  'stripLabels',
  'stripContextStyle',
  'stripOrder',
  'stripFolderStyle',
  'stripLimits',
  'stripPr',
  'stripTokens',
  'stripCache',
  'stripLines',
  'stripDuration',
  'stripPlugins',
  'stripRows',
  'stripContext',
  'stripCost',
  'stripFolder',
  'stripGit',
  'stripHints',
  'stripLayout',
  'showThinking',
  'showClaudeSummaries',
  'showBackgroundNotifications',
  'showSubagents',
  'agentList',
  'agentWaiting',
  'subagentGlyphs',
  'turnBoundaries',
  'thinking',
  'promptMarker',
  'replyMarker',
  'markerColor',
  'promptBand',
  'promptRule',
  'userBold',
  'toolRows',
  'diffPreview',
  'tabs',
  'tabStyle',
  'tabWidth',
  'tabClose',
  'tabNumbers',
  'tabSeparators',
  'tabTitle',
  'tabStripFill',
  'tabHover',
  'tabAccent',
  'tabTruncate',
  'workspaceSwitcher',
  'railStyle',
  'railSections',
  'railFill',
  'transcriptFill',
  'composerFill',
  ...PRESENTATION_KEYS.filter((key) => key !== 'stripHost'),
  'messageLayout',
  'promptTimestamps',
  'replyTimestamps',
  'turnFooter',
  'completedTurnHint',
  'liveReasoning',
  'streamReveal',
  'scrollbar',
  'tabIcons',
  'borders',
  'borderTheme',
  'showToolCalls',
  'sidebarView',
  'sidePanel',
])

export type WebViewModeName = 'conversation' | 'full' | 'continue' | 'stream' | 'agents'
export type WebViewSettings = {
  viewMode: WebViewModeName
  density: TuiDensity | null
  timelineWidth: 'full' | 'centered' | null
  stickyHeaders: boolean | null
  diffStyle: 'stacked' | 'split' | null
  /** Transcript filter chips to show only; null leaves the filters alone, [] clears them. */
  filters: Array<'user'> | null
  sidebarOpen: boolean | null
  rightPanelOpen: boolean | null
}

/** What applying `spec` sets on the web: its message mode, then the settings it pins. */
export function webSettingsFromSpec(spec: ViewSpec, base?: ViewSpec, overrides?: CustomViewOverrides): WebViewSettings {
  const viewMode: WebViewModeName =
    spec.toolGrouping === 'agents' || spec.agentCards === 'all'
      ? 'agents'
      : spec.messageLayout === 'bubbles'
        ? 'conversation'
        : spec.flow === 'stream'
          ? 'stream'
          : spec.cardFilter === 'prose'
            ? 'continue'
            : spec.foldDefault === 'expand-all'
              ? 'full'
              : 'conversation'
  const width = spec.transcriptWidth ?? (spec.textWidth === 'full' ? 'full' : null)
  return {
    viewMode,
    density: spec.density,
    timelineWidth: width === null ? null : width === 'full' ? 'full' : 'centered',
    stickyHeaders: spec.promptNavigation ? true : spec.stickyHeaders,
    diffStyle: spec.diffLayout === null ? null : spec.diffLayout === 'split' ? 'split' : 'stacked',
    filters: spec.cardFilter === 'prompts' ? ['user'] : [],
    sidebarOpen: spec.sessionRail,
    rightPanelOpen: spec.contextSidebar ? true : null,
  }
}

// Views contributed by plugins (a manifest's `transcriptViews`). They are
// read-only custom views kept apart from the user's own, so they are never
// written to tui.json and vanish with their plugin. A plugin view's id is
// `<plugin>.<view>`: a dot never appears in a user view's id, which is what
// keeps the two namespaces from colliding.
const PLUGIN_VIEW_ID = /^[a-z0-9-]+\.[a-z0-9-]+$/
export function isPluginViewId(id: string): boolean {
  return PLUGIN_VIEW_ID.test(id)
}

let pluginViews: readonly CustomView[] = []
const pluginViewListeners = new Set<() => void>()
const pluginViewsByOwner = new Map<string, readonly CustomView[]>()
export function getPluginViews(): readonly CustomView[] {
  return pluginViews
}
export function subscribePluginViews(listener: () => void): () => void {
  pluginViewListeners.add(listener)
  return () => {
    pluginViewListeners.delete(listener)
  }
}

/** The plugin's views, validated like stored ones (unknown fields and values dropped, base must be a built-in). */
export function normalizePluginViews(pluginId: string, raw: unknown): CustomView[] {
  return normalizeCustomViews(raw).map((view) => ({ ...view, id: `${pluginId}.${view.id}` }))
}

/** Replaces everything `pluginId` contributes; an empty list withdraws it. */
export function setPluginViews(pluginId: string, views: readonly CustomView[]): void {
  if (views.length) pluginViewsByOwner.set(pluginId, views)
  else if (!pluginViewsByOwner.delete(pluginId)) return
  pluginViews = [...pluginViewsByOwner.values()].flat()
  for (const listener of pluginViewListeners) listener()
}
