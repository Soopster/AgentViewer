# Code map

## Working with the large files

A handful of files dominate the codebase. **Don't `Read` these without `offset`/`limit`** — `Grep` for the symbol first to find a line number, then read a 100–200 line window around it.

| File | Lines | What lives there |
|---|---:|---|
| `tui/opentui/App.tsx` | ~185 | `OpenTuiApp`, `WorkspaceSelection` and `OpenTuiWorkspace`, which only calls its sections in order |
| `tui/opentui/app/workspace/*` | ~11,400 total | The workspace root, 28 sections (`shell`, `selection`, `composer`, `geometry`, `keys`, `layout`, …), each a hook owning one area; `layout.tsx` (~1370) is the JSX |
| `tui/opentui/app/*` | ~26,000 total | What the sections use, ~110 modules: top level (`TranscriptCard.tsx`, `SplitTranscriptPane.tsx`, `TranscriptWindowBody.tsx`, `transcriptRows.ts`, `liveStream.ts`, `inlineText.tsx`, `clipboard.ts`, `themes.ts`, `commands.ts`, `types.ts`, …); `keys/` (the key handler, one module per group of branches, called in order from `useKeyboard`); `overlays/` (overlay and chrome components); `actions/` (`sendComposerMessage`, `commandPalette`, `windows`, `sessionData`, …); `effects/`; `derived/` (memos and render-time values); `state/` and `slices/` (custom hooks holding runs of `useState`/`useRef`/event/memo declarations) |
| `components/MessageView.tsx` | ~2480 | Web timeline root: `MessageViewInner` wires state hooks, the virtual-scroll handlers (`handleTimelineScroll`, row measurement — kept inline, they run per scroll event) and the JSX shell. The rest lives in `components/message-view/` (below) |
| `components/message-view/*` | ~9,000 total | Extracted from MessageView.tsx: `types.ts`, `constants.ts`, `liveStream.ts`, `heightEstimate.ts`, `timelineRows.ts`, row/card components (`TimelineMessageRow`, `VirtualTimelineRow`, `PlanApprovalCard`, `AskUserQuestionPicker`), the big JSX blocks (`ComposerShell`, `TimelineBody`, `MessageViewTopBar`), `actions/` (`sendMessage`, composer, permissions, session actions), `effects/`, and `slices/` (hook groups). Same context-object pattern and pitfalls as `tui/opentui/app/` |
| `components/MessageItem.tsx` | ~6750 | Renderer for every threaded block — all tool cards (bash/edit/read/grep/glob/agent/etc.) live here |
| `tui/App.tsx` | ~2450 | Legacy Ink TUI root |
| `lib/extensions/providers/claude/runtime.ts` | ~2230 | Claude send path (pool turns, actions, fork/rewind); codex/copilot/opencode/pi runtimes sit beside it |
| `components/SessionList.tsx` | ~2330 | Sidebar: project grouping, search, tag filters, collapsible groups |
| `lib/sessionPersistence.ts` | ~1570 | SQLite mirror of sessions+messages; powers `/api/session-index/*` search/rebuild/stats |
| `plugins/git/web/GitPopover.tsx` | ~2370 | Web Git diff/branch view (Git plugin) |
| `plugins/git/tui/GitPopover.tsx` | ~2360 | OpenTUI Git review (Git plugin) |
| `plugins/editor/tui/EditorPopover.tsx` | ~5510 | Project editor: explorer, buffers, LSP, completion, search, highlighting, key handling |
| `plugins/analytics/tui/AnalyticsView.tsx` | ~1200 | OpenTUI analytics overlay (separate impl from the web one) |
| `plugins/analytics/web/AnalyticsView.tsx` | ~1240 | Recharts analytics |
| `components/CommandPalette.tsx` | ~1010 | Web cmd-K palette: provider switch, theme, session actions, navigation — single registry of user-facing commands |
| `app/globals.css` | ~1000 | All ~30 themes' CSS vars + base styles (each `[data-theme="…"]` block is contiguous) |
| `tui/format.ts` | ~2915 | `formatTranscriptCards` / `formatMessageExpanded` (shared by both TUIs) |
| `tui/theme.ts` | ~990 | LIGHT/DARK/CYBER palettes + `getProviderAccent` |

**The workspace root is a list of sections.** `OpenTuiWorkspace` calls one hook per area (`app/workspace/<section>.tsx`), in order; each takes the
section objects it reads (`{ shell, selection, later }`), destructures what it needs at the top, and returns what later ones use. New state, callbacks and
effects go in the section that owns the area, after everything they read; the root itself declares nothing (`pluginBoundarySmoke.ts`, which also
limits a section to 1,400 lines). A callback that needs something declared further down reads it from `later` (`later.ts`), at call time only: during render it is
still undefined, and a typecheck does not catch that. `later` is new each render, so async work keeps the values of the render it began in; do not make it a ref.
A type in `later.ts` that depends on itself is written out by hand.

**How the component was split (and how to keep it split).** Each extracted event, effect, memo, key branch group and overlay takes a context object holding exactly the variables it used from the root; the call site rebuilds that object from the current render's closure, so semantics match the inline code. Three things are not safe to move blindly: (1) a **memo or render-time value** whose callbacks reach a variable declared *later* in the component — building the context object reads it eagerly and throws a TDZ `ReferenceError` on first render (`pluginServices` stayed inline for this reason); (2) a **hook run** with the same problem; (3) **narrowing** — a prop typed from a variable that control flow had narrowed inside the original block must be passed with `!`/`as` at the call site. Typechecks do not catch (1) and (2): run a boot smoke (`composerStatusRowSmoke`) after every move. Cost measured on the full split: JS heap about +13% (more modules and context objects), tab-switch p95 about +1.5ms; composer typing and root render counts are unchanged.

`tui/opentui/app/` modules must never import `App.tsx` (no cycles). Module singletons (`perf.ts` render counter, `transcriptStyle.tsx` turn-summary opener, `diffCache.ts`, `clipboard.ts`) live in exactly one module and are written through functions (`noteRootRender`, `registerTurnSummaryOpener`), because an importer cannot assign to another module's `let`. Smokes still import a few names from `./App`, which re-exports them.

Recommended access patterns:

- Tool card rendering for tool `X` → `Grep "X" components/MessageItem.tsx` then read the matched range.
- Provider X behavior in the backend → `lib/extensions/providers/X/runtime.ts` (send) and `lib/adapters/X.ts` (read).
- A theme variable → `Grep "--<var>" app/globals.css`; each theme block is contiguous.
- OpenTUI key handling, scrollbox, or memos → `Grep` for the keyword in `tui/opentui/app/` (`useKeyboard`, `cardDisplayData`, `scrollbox`, `followTail`, `setSessionDetail`).
- `Explore` agent is worth it for cross-file searches that would otherwise need 3+ Greps; for a single known symbol, just Grep directly.

Also: never `Read` `package-lock.json` (~573 KB), `pnpm-lock.yaml` (~360 KB), or `bun.lock` (~248 KB) directly — `grep` them for the package name instead.
