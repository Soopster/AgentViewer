# OpenTUI rendering and tests

## OpenTUI 0.6: what changed under the smokes

0.6 paints natively and asynchronously, and binds resources to a native Context. Nothing in the
app's behaviour changed, but four things in how it is built and tested did:

- **A `SyntaxStyle` belongs to the scene that draws it.** `SyntaxStyle.fromStyles(styles, owner)`
  takes `renderer.nativeScene`; one built before the renderer exists cannot be attached to it. The
  root builds its styles from `useRenderer().nativeScene`, and smokes use `testRenderWithSyntaxStyle`.
- **Every smoke imports `testRender`/`act` from `tui/opentui/testRender.tsx`, not the library.** A
  commit paints a frame later, so a capture right after `await act(...)` saw the frame before it
  (an editor that had closed still on screen). The wrapped `act` lets the renderer settle after an
  async act, `flush` waits for the output to drain (a capture during an in-flight frame throws
  `OutputBusy`), and a throw exits the process — a 0.6 renderer keeps native handles alive, so a
  failed smoke otherwise sat until its timeout with the reason buried. **Wait without blocking the
  thread**: spinning inside the capture blocks the drain it is waiting for.
- **No JS paint hook.** `root.render` is gone; per-frame sampling listens to the renderer's `frame`
  event (`readerWindowSmoke.tsx`). Layout reads use `getLayout()`, not `getLayoutNode()`.
- **A refresh effect keyed on a callback's identity blanks what it just loaded.** `GitPopover`
  re-ran its load whenever the turn list arrived (the callback is rebuilt), resetting `data` to null
  right after the first load; 0.5's timing hid it. It now keys on `sourceKey`.

- **Since 0.9.19 each key commits before the next is handled**, so a handler sees the render the last key caused. And a smoke that waits
  inside `await act(...)` has its scheduled renders run while it waits (`runScheduled` in `testRender.tsx`), as the app does: React
  holds them until the act ends, and a key pressed then met an app that had not loaded.

On 0.6.6 the whole `tui:smoke:run` chain passes. It ends with `tui:surfaces:smoke`, the TUI smokes that no script ran until
December 2026; **a smoke in no script is not run by anyone**, so wire a new one in. 0.6.6 also changed two things a
component can lean on: removing a style prop now restores its default (0.6.5 and earlier kept the
old value, which is the "reused box keeps the padding" trap below), and `visible={null}` now shows
a node rather than hiding it — hide with `false`. Nothing here sets `visible`.

## Fullscreen rendering: what the renderer already does, and the two escape hatches

Claude Code's "fullscreen" renderer (alternate screen, send only changed cells,
render only what is visible, in-app mouse) is how this TUI has always drawn —
check before re-porting it. `createCliRenderer` in `tui/opentui/main.tsx` runs on
`alternate-screen` with SGR mouse, and OpenTUI's native renderer diffs a double
buffer and wraps every frame in synchronized output (`?2026h`, probed first).
Measured in a PTY over 8 sidebar keystrokes: **45KB diffed against 539KB** with
a forced full repaint. The reader mounts a bounded card window
(`READER_CARD_WINDOW`) with `viewportCulling`, so the render tree does not grow
with the conversation; copy-on-select (OSC 52 / host clipboard), the "+N new
messages" notice and wheel acceleration already exist.

- **`--no-mouse` / `BRUMBY_DISABLE_MOUSE=1`** hands the mouse back to the
  terminal so its native selection works in tmux and over SSH.
- **`--full-repaint` / `BRUMBY_FULL_REPAINT=1`** repaints every cell each
  frame, for ConPTY hosts that leave fragments. OpenTUI (0.5.11 and 0.6 alike) has no public
  switch, so it sets the renderer's own resize/resume repaint flag from a frame
  callback, feature-detected — an upgrade that renames the field warns rather
  than silently doing nothing.
- **`⌃K v` pages the transcript** (`tui/opentui/transcriptPager.ts`): every block
  expanded (`formatTranscriptExpandedText`), written 0600 to a temp dir, opened
  in `$VISUAL`/`$EDITOR`/`less` with the renderer suspended, then removed. This
  is the only way the terminal's own search sees the conversation. The renderer
  is resumed in `finally` — a failed editor must not leave a frozen app —
  and `transcriptPagerSmoke.ts` pins that, the expansion, and the cleanup.

## OpenTUI render slots

`tui/opentui/slots.tsx` is a named-slot registry, taken from OpenCode's TUI plugin API
(`packages/plugin/src/tui.ts`, where every built-in surface — the context panel, changed files, LSP
and MCP status — is a plugin filling `sidebar_content`). The root declares where a surface may
appear (`SlotName` plus the props that arrive there); a surface registers what it draws.

**A slot is a structural seam, and in React it is not a performance fix by itself.** OpenCode's TUI
is `@opentui/solid`, where a slot child is its own reactive scope and isolates by construction. Ours
is `@opentui/react`: moving a surface into a slot changes which file it lives in and nothing about
when it renders. The isolation comes from the *other* half — the surface reading its own state from
a store instead of from the root's `useState`, so `memo` has stable props to compare. Do one without
the other and you have moved lines, not work.

- **The registry is deliberately not a React context.** A context provider puts every registration on
  the root's render path, which is the coupling this exists to remove. `<Slot>` subscribes with
  `useSyncExternalStore`, so registering re-renders that slot alone. `slotContributionIds` is the
  test seam.
- **`tui/opentui/coordinatorStore.ts` is the reference shape.** The coordinator rail was three
  `useState`s and a polling effect in the root, so every reconcile tick and every pushed run change
  re-rendered the whole app — mounted transcript included — to repaint a list in the left rail. The
  store owns the state and the feed; `CoordinatorSidebar` subscribes and is `memo`'d; the root's key
  handlers read `getCoordinatorState()` imperatively and so do not subscribe at all. The root keeps
  one subscription, to the header counts alone, because the rail's box title is a string prop.
- **The feed is refcounted, not per-mount.** Two subscribers must not each open their own poll and
  SSE subscription. Mounting the rail acquires it and unmounting releases it, which reproduces the
  old `sidebarView !== 'coordinator'` guard exactly.
- **`readRootRenderCount()` is the only way to assert any of this.** The frame is identical whether
  the root re-rendered or the rail did, and a `Profiler` wrapping the root cannot tell them apart
  either — a commit caused by the memoized child still fires it. `coordinatorSlotSmoke.tsx` asserts
  the count does not move on a coordinator store update; making the root's selector include
  `selectedKey` was verified to fail it.

- **Not every surface can take this treatment, and the test is whether its state is self-contained.**
  The coordinator rail qualified: its own feed, its own selection, consumed nowhere else. The fleet
  strip and the attention inbox do not. They share `waitingSessions` / `brumbyAttentionNotes` /
  `attentionDone` with `sidebarSessionActivity`, which is a dep of `buildSidebarRow` — so the same
  derived state paints every sidebar session row inside the root's render — and `attentionItems` is
  derived from four other pieces of root state (`pendingPermissions`, `backgroundPrompts`,
  `sessions`, `composerTargetSession`). Moving those two behind slots would relocate JSX and isolate
  nothing, because the root would still hold and re-render the state. Separating them means
  splitting the activity registry from the reattach machinery first; that is the prerequisite, not
  an optional extra.

## Syntax colours

Two colourers share the work. `@pierre/highlights` (`lib/codeHighlight.ts`) is a fast tokenizer that both the web and the terminal try first. Tree-sitter, in OpenTUI's worker, is the terminal's fallback for a language or a spelling of one that the tokenizer lacks, and it reads Markdown: a WebAssembly grammar and a query for each language in `tui/tree-sitter-assets`. The web falls back to Prism.

- **One table, `lib/codeLanguages.ts`, names every language** with its extensions and other names, for the terminal, the web and the phone. `treeSitterParsers.ts` registers a parser for each line of it. A grammar is read when its language is first shown. `codeLanguageFromPath` names a file; `highlightsLexer` turns any spelling into the tokenizer's own name, or null when it has none. Never keep a second map of extensions: forty spellings (`pyi`, `rake`, `csproj`…) used to miss the tokenizer, and the first `pyi` cost 36 ms and 40 MB of tree-sitter.
- **Code in a card is parsed once per card** (`app/codeSyntax.ts`), in one trip to the display worker: a file as one document, each search hit alone, each side of each hunk alone, so an open string or comment does not reach what it does not touch. Rows ask for their line by number; `app/codeHighlight.ts` prepares the lines once, in a WeakMap by card. Going through the card's text for each row took 163 ms for a file of 1,500 lines. A card is told only of its own parse (`codeSyntaxVersion`).
- The regex tokenizer in `app/codeHighlight.ts` only draws a row until the parse lands, for the few languages it knows.
- **A grammar and its query must come from the same place.** A query that names a node the grammar lacks turns the whole language off without an error; Kotlin, Lua, Vue, YAML, Elm, PowerShell, QL and Solidity shipped that way. `npm run grammars:update` takes both from nvim-treesitter, compiles the grammar and records the revision in `sources.json`. It needs tree-sitter's tool (`TREE_SITTER=<path>`). Never copy in one without the other.
- **OpenTUI ignores conditions it does not know**, so a pattern meant for a few names would colour every one. The script turns Lua patterns into regular expressions and drops patterns with a condition that has no equivalent.
- **Code inside code is found by node type** (`EMBEDDED` in `treeSitterParsers.ts` and the folder's hand-written `injections.scm`), as OpenTUI does not read the language a query sets. A `<style>` beside a `<script>` therefore stays plain.
- The Markdown queries and Emacs Lisp are kept by hand. Neovim's Markdown query hides the address of every link.
- **Left out for size or build time**: SystemVerilog, Razor, HLSL, Fortran, Nim, CUDA, Hack, Idris, Lean, LLVM, zsh (coloured as bash), Git commit messages.
- **Measured on 2,000 lines of TSX in Bun**: tree-sitter parses in 6 ms and colours in 12 ms, after 58 ms once to compile the query; the tokenizer takes 0.8 ms in all. So prefer the tokenizer wherever it has the language.
- `npm run grammars:smoke` colours a sample of every language through the real worker.
