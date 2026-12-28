# Project editor

## Project editor: cost per keystroke and the file boundary

`plugins/editor/tui/EditorPopover.tsx` (the editor plugin; its `editor*.ts` modules sit beside it) is a real editor, so it is held to an editor's
defining property: **a keystroke costs the same in a 20,000-line file as in a
200-line one.** Measure with `npm run tui:editortypingperf`
(`tui/opentui/editorTypingPerf.tsx`), which types into the real popover at
key-repeat speed and reports **`cpu/key`** — process CPU per keystroke across
every thread. A React Profiler cannot see this work: the highlighter runs on
timers and in the tree-sitter worker, so `commits` stays flat while the editor
gets slower. `EDITOR_TYPING_LONG_LINES=1` measures a minified file and
`EDITOR_TYPING_EXT=txt` disables highlighting, which is how the highlighter's
share of a cost is separated from the rest.

**Measure at 6,000 lines, not 20,000.** At 6,000 the harness reproduces to ±2%;
at 20,000 it swings ±25% run to run, which is wider than most changes worth
making — two separate readings of the *same* build came out 30.8ms and 73.2ms.
A/B interleaved (never batched), and treat a single 20,000-line reading as
evidence of nothing. Two changes were nearly accepted and one nearly reverted on
noise before this was pinned down.

**The harness must drive the real key path.** `App.tsx` hands every key to the
popover's `handleKey` first and only lets the textarea see it if that returns
false, so a harness calling `mockInput.typeText` alone measures neither the
auto-pair checks nor anything else `handleKey` does per character. Set
`EDITOR_TYPING_RAW_INPUT=1` to get the textarea-only path for comparison.

- **Syntax highlighting is incremental, and must stay that way.** It used to
  call `highlightOnce(entireBuffer)` on a 90ms debounce after every keystroke
  and apply the result with one `addHighlight` per token per line: in a
  6,000-line file, a 181ms parse and 112,013 highlight calls **per character
  typed**. `tui/opentui/editorSyntaxBuffer.ts` now holds one tree-sitter buffer
  per open file and pushes `Edit` ranges, so the worker answers with **only the
  lines it re-parsed** — one line for a one-character insert, 1.0ms at 6,000
  lines and 2.7ms at 20,000. Measured end to end: `cpu/key` at 6,000 lines went
  77.3ms → 12.1ms, and its growth from 200 lines 5.84x → 1.78x. Do not
  reintroduce a whole-file re-highlight.
- **The initial parse is applied in slices, viewport first.** It answers with
  every line in the file, and applying 20,000 of them in one tick was a 45ms
  frame — the single visible hitch in an otherwise flat profile, landing on
  whichever keystroke happened to coincide with it. What is on screen is painted
  immediately and the rest backfills in `SYNTAX_BACKFILL_CHUNK_LINES` slices,
  abandoned if an edit lands (those lines describe the old content). Key p95 at
  20,000 lines: 60ms → 21ms.
- **A highlight response is only valid against the content that produced it.**
  The handler drops a batch unless `editor.plainText === buffer.content`; a
  pending update answers with fresh lines. Applying a stale batch decorates the
  wrong text, and after a newline insert it decorates the wrong *lines*.
- **Decoration that is not syntax is reapplied together** (`applyEditorOverlays`
  — occurrences, brackets, extra cursors), because re-syntaxing a line clears
  whatever those put on it. Each is bounded by the viewport or by cursor count.
  Occurrence scanning is bounded in **characters** as well as lines
  (`OCCURRENCE_MAX_SCAN_CHARS`): a line margin means nothing in a minified file.
- **A file whose longest line exceeds `MAX_HIGHLIGHTED_LINE_CHARS` is not parsed
  at all**, and the status bar says so. The parser would re-derive thousands of
  ranges for that line on every keystroke and hand them over to be discarded —
  the old code took **over ten minutes** to type 25 characters into a 660KB
  minified file. Same threshold skips decorating a single over-wide line pasted
  into an otherwise normal file.
- **Do not read `editor.plainText` on a hot path.** It is not cached: **1.1ms
  per read at 20,000 lines, 6.3ms immediately after an edit**, every time. The
  highlight passes, the signature-help effect and the key handler each used to
  take their own copy per keystroke — the key handler's on *every printable
  character*, for auto-pair checks that only brackets and quotes reach.
  `lineStartsFor` caches by string identity, `editorDocumentOffset` takes
  optional `content`/`lineStarts`, and `detectEditorIndentUnit` samples a
  bounded prefix rather than splitting the file.
- **`activeTab.content` is the buffer's content, not a copy of it.** Every
  change runs `updateActiveContent`, which writes back exactly the string it
  read, and an edit landing before a debounced effect fires cancels and
  reschedules it — so a debounced pass may use `activeTab.content` instead of
  re-materialising the buffer, and gets `lineStartsFor` cache hits for free.
  This invariant is what the whole file already relies on; breaking
  `updateActiveContent` breaks far more than decoration.
- **The language server is synced incrementally too.** `editorLsp.ts` used to
  send the entire document in every `textDocument/didChange`, having never read
  the server's advertised `textDocumentSync`. It now reads the capability and
  sends the one replaced range that separates the two document states
  (`editorLspSync.ts`): measured through the real client, **572.3KB → 0.3KB per
  keystroke** at 20,000 lines, and constant rather than growing with the file.
  A server that asks for full documents still gets them, and one that says
  nothing is treated as asking for full — the spec's literal default of None
  would mean never telling the server about edits at all.

  **A wrong range here fails silently**, which is the whole reason this is
  tested the way it is: the server's copy of the file diverges from the
  editor's and every completion, diagnostic and rename after that is computed
  against a document nobody is looking at, with plausible wrong answers on
  screen. `editorLspSyncSmoke.ts` replays 1,500 randomised edits through a
  conforming server's reconstruction and asserts it still equals the editor's
  text, then runs the real client against a server that rebuilds the document
  from the ranges it receives and reports what it ended up holding. Three
  mutations were checked to fail it. Range boundaries never split a surrogate
  pair: LSP positions are UTF-16 code units, but half a pair is not a character
  and a server cannot recover from being sent one.

- **Save hygiene is computed on the string that is about to be written**
  (`editorSaveHygiene.ts`), never by applying edits to the live buffer and
  reading the result back — an async state update is how a save writes
  something other than what it formatted. Format-on-save, trim-trailing-
  whitespace and final-newline are all **off by default and toggled from the
  palette**: each rewrites lines the user did not touch, which turns a one-line
  change into a whole-file diff in someone else's repository.
- **A save must not adopt its own output over a newer edit.** Hygiene rewrites
  the text, so the buffer has to take it — but only when the buffer has not
  moved on since the save started. Typing during an in-flight save has to
  survive it: recovery snapshots `content`, so overwriting a newer edit discards
  unsaved work *and* its recovery copy. `editorSaveRecoverySmoke.tsx` caught
  exactly this regression when the commit was written unconditionally.
- **One `applyEditorTextEdits`, and it clamps.** The popover had its own copy
  beside the one used for saving. Its offset helper returned `null` for a column
  past the end of a line, and `slice(0, null)` then truncated the document to
  nothing without a word. The surviving implementation clamps to the line end
  and still throws on overlapping edits, because a server contradicting itself
  has no safe interpretation. LSP edits are applied last-first: in document
  order every later range is shifted by the earlier ones' length change.

- **A symbol carries two ranges and they answer different questions.** `range`
  is the jump target (the name), `enclosingRange` is the whole extent — which is
  what says whether the caret is inside a symbol, and so what drives the status
  bar's breadcrumb. A flat `SymbolInformation` has only one range and it means
  the extent, so the two collapse there. The breadcrumb is derived from the
  outline and the caret line, never asked for, so moving the caret costs
  nothing; the outline itself is re-read `OUTLINE_REFRESH_DELAY_MS` after typing
  stops, and the `@` picker reads that same state rather than fetching its own.

- **Symbol navigation lives in the quick-open picker, not its own overlay.**
  `@` is the outline of the current buffer, `@@` searches the workspace (`^⇧O`
  and `Alt+O` seed them), alongside the existing `>` commands, `#` buffers and
  `:` line. Reusing the picker means one keyboard model and one list widget.
  **`documentSymbol` has two legal response shapes** and the server picks:
  hierarchical `DocumentSymbol[]`, or flat `SymbolInformation[]` whose position
  hides under `location`. A client that reads only one gets an empty outline
  from half the table, and an empty outline is indistinguishable from a file
  with no symbols — so `editorSymbolSmoke.ts` pins both. Symbols use their
  `selectionRange`, so jumping to a class lands on its name rather than the top
  of a body hundreds of lines long, and an outline is fetched once per buffer
  and filtered locally while a workspace query is debounced per keystroke. A
  blank workspace query is never sent: several servers answer it by enumerating
  everything they know.

- **A click on a tab must select it, and only the `×` may close it.** The tab's
  box had no `flexDirection`, so it laid its children out in a *column*: the `×`
  then stretched across the full tab width (cross-axis stretch is the default),
  painted over the label's status glyph, and took every click meant for the tab
  — selecting a buffer closed it instead. Nothing about the rendered row looked
  wrong, which is why `editorTabMouseSmoke.tsx` clicks each column of the label
  and asserts the buffer survives. Any box holding a click target beside other
  content needs an explicit direction.
- **Encoding is the third silent-data-loss boundary**, alongside line endings and
  buffer capacity. `readFile(path, 'utf8')` never reports a bad byte, it
  substitutes U+FFFD — so a Latin-1 file opened looking plausible and the first
  save wrote the replacement character over its own bytes, whole-file and
  silent. `decodeEditorFileText` (`editorLineEndings.ts`) decodes strictly and
  **refuses** a file that is not valid UTF-8 or contains NUL, rather than
  mangling it; `ignoreBOM` keeps a leading U+FEFF so a BOM round-trips.
- **A save must not narrow a file's permissions.** `open(temp, 'wx', mode)` is
  masked by the process umask, so a 0o666 file was rewritten 0o644. The
  temporary file is created 0o600 and `fchmod`'d to the original mode, which is
  not masked.
- **A timestamp only proves a file unchanged once it is old enough to.** ext4
  with 128-byte inodes records whole seconds and FAT two, so an in-place
  same-size write in the same tick as the read leaves `dev:ino:size:mtime:ctime`
  identical — and identical on every later poll. `editorDiskReader.ts` refuses
  to cache against a stamp younger than `COARSE_TIMESTAMP_MS`, the same rule git
  applies to a racily-clean entry. APFS records nanoseconds, so the case is
  reached by injecting a truncating stamp source, not by writing files.
- **The tree-sitter edit and the syntax classifier were linear in file size.**
  Deriving one keystroke's edit did three full `positionAt` scans from offset 0
  (~3.4M code-unit comparisons per character at 20,000 lines), and
  `classifyEditorOffset` allocated three closures and materialized a
  one-character string *per character of the prefix*. The edit path now compares
  in 4,096-char blocks and carries a line-start table across edits; the
  classifier retires impossible characters through a cached delimiter-start
  table. Measured interleaved in-process at 20,000 lines: 5.12ms → 0.14ms per
  edit, 26.8ms → 3.0ms per classify. Neither is O(edit) — both still make one
  O(prefix) pass; the constants fell ~30x and ~9x. `editorSyntaxEditSmoke.ts`
  and `editorSyntaxContextScanSmoke.ts` are differential (609,309 offsets, 3,000
  random edits) because a wrong range fails **silently**: the tree diverges and
  later highlights decorate the wrong text with no error.

- **The line-number gutter must be given a windowed `getLineSources`**
  (`installWindowedLineSources`). A textarea exposes only `lineInfo` — every line decoded from native
  memory — so OpenTUI's gutter fallback read the whole file on every paint, 14% of all samples while
  typing at 6,000 lines. Without wrapping a gutter row is its logical line; word wrap still takes the
  full read. cpu/key at 6,000 lines 20.3-21.3 → 17.8-19.5ms (interleaved). `editorGutterSmoke.tsx`
  checks every visible number against its row, scrolled deep and wrapped (off-by-one verified to fail).
  Note cpu/key there is ~18-19ms on OpenTUI 0.6.6 against the 12.1ms recorded below on 0.5, and
  ~14ms of it does not depend on the file at all (200 lines measures ~14ms): React's development
  build under `act`, the 0.6 test renderer's frame and flush. What grows with size is the native edit
  buffer and paint. Three per-keystroke reads were removed after that (the gutter's line count from
  the buffer instead of a content scan, signature help reading `activeTab.content` instead of
  `plainText`, the indent label from the saved content); each was real work, but together they are
  inside this harness's ±1ms, so no number is claimed for them.
- **One language server per workspace and command, not per buffer.** The server
  process lives in `editorLspSession.ts` and is shared by every buffer that can
  use it; `EditorLspClient` is now just one document's handle on it. It used to
  be the other way round, and switching tabs killed the process and spawned a
  new one — for gopls or rust-analyzer that is the whole workspace re-indexed
  before the first completion, per Tab. A session is reaped only after
  `AGENT_VIEWER_LSP_IDLE_MS` (3 min) with nothing holding it, and both the
  session and each open document are refcounted, so the same file open in two
  panes cannot have one pane's close send a `didClose` out from under the other.
  Pooled children are killed on process exit, or they would outlive the TUI and
  keep indexing a workspace nobody has open.
- **A server that dies comes back on its own**, up to `AGENT_VIEWER_LSP_MAX_RESTARTS`
  (3) with exponential backoff, reopening the buffer **as it is now** rather than
  as it was when the server died — `liveText` is kept while nothing is running
  for exactly that. Without the cap, a server that crashes during startup
  respawns forever; `editorLspRestartSmoke.ts` pins both halves.
- **A command is resolved before it is spawned** (`editorLspCommand.ts`). On
  Windows most of these servers are `.cmd` shims that `spawn` cannot execute at
  all, so the whole table was unreachable there — a shim is run through
  `cmd.exe` with its own quoting, since the usual install path contains a space.
  Path arithmetic uses the *target* platform's API, which is what lets
  `editorLspServersSmoke.ts` drive win32 resolution from macOS; a `join` that
  used the running platform would build `C:\tools\bin/gopls` and find nothing.
  Resolution also means a missing server costs a `stat` rather than a failed
  spawn, so a fallback chain (`basedpyright` → `pyright` → `ruff` → `pylsp`)
  moves on immediately.
- **The server table lives in `editorLspServers.ts` and a project can override
  it** via `.agent-viewer/lsp.json` — `servers` (replacing the built-ins, or
  prepending when an entry sets `extend`), `disabled`, and `rootMarkers`. The
  file is parsed leniently (comments, trailing commas) because that is what
  people write in an editor config. **Bare `tsc` is not a fallback for
  TypeScript**: TypeScript 5's compiler has no `--lsp`, so it would spawn,
  reject the flags and die; the second choice is `typescript-language-server`.
- **C# needs a project opened before it is a language at all.** Roslyn will not
  compile anything until it is told which solution or project a file belongs to,
  through `solution/open` / `project/open` — Microsoft extensions, not standard
  LSP. Without them it treats C# as a loose "miscellaneous file" and *looks*
  like it is working: hover, definition and the outline all answer. But there
  are **no compiler errors**, completion omits inherited members, and
  `workspace/symbol` is empty. Measured on a real project: 1 style hint and 2
  completions before, 5 diagnostics including two genuine CS0029 errors and 6
  completions after. `editorLspStartupNotifications` sends them once per
  session, and only to Roslyn.
- **`initialize` returning is not readiness, and saying it is looks like a bug.**
  Roslyn answers `initialize` in under a second and then spends minutes loading
  a large solution — 131 seconds on dotnet/aspire — during which every
  completion and hover comes back empty. Reporting "ready" there is
  indistinguishable from a broken editor: the user types `.`, nothing appears,
  and nothing explains why. A session handed a workspace to load stays in a
  `loading` status until `workspace/projectInitializationComplete`, and the
  status bar says so.
- **Open the file's own project as well as the solution.** The one project the
  user is looking at loads in a fraction of the time the whole solution does,
  and it is enough to answer for the open buffer while the rest catches up.
  Same file on dotnet/aspire: **131s to the first completion with the solution
  alone, 32s with both.** A file with no project of its own opens only the
  solution rather than dragging in an unrelated one.

- **A server that says its answers changed must be listened to.** Loading a
  project takes seconds, so whatever was pulled at startup is stale. Roslyn
  announces readiness with `workspace/projectInitializationComplete`; the
  standard spelling is `workspace/diagnostic/refresh`. The session used to
  answer any unrecognised server request with "unsupported method", so the
  buffer kept showing the pre-load answer forever. Both now re-pull.
  `editorLspProjectSmoke.ts` pins this with a server whose state flips only when
  it sends the notification — flipping it synchronously made ignoring the
  notification accidentally harmless, and the mutation passed.

- **A server is rooted at its own project, not at the editor's cwd**
  (`resolveLspWorkspaceRoot`): gopls wants the `go.mod` module, rust-analyzer
  the Cargo workspace. The search never escapes the root the editor was opened
  at, and falls back to it, so a stray file still gets a server.
- **Root markers are tiered, and the bigger unit of work wins.** Each tier is
  searched up the whole ancestor chain before the next is tried, so `*.sln`
  outranks a `*.csproj` sitting closer to the file (likewise `go.work` over
  `go.mod`, a Gradle `settings.gradle` over a module's `build.gradle`). C# is
  why: in the standard .NET layout — solution at the top, projects under `src/`
  — the nearest marker is the project, so Roslyn was told about that project
  alone and knew nothing about the others in the solution or the references
  between them. Completion on a type from a referenced project returned
  **nothing at all**, with no error to explain it. Measured on a real
  two-project solution: 0 members before, 6 after, and four phantom
  "type not found" diagnostics collapsed to one.

- **The buffer counts display cells; the editor counts string indices.** The
  cursor column, `cursorOffset`, selections, `setCursor` and `addHighlight` are
  all in cells, so a tab (two cells), a CJK character or emoji (two) or a
  control character (version-dependent: zero cells on 0.5, `^L` from 0.6.1)
  before the cursor put every unconverted crossing a cell off — Ctrl+D after a
  tab selected `"\tfo"`. `tui/opentui/editorCells.ts` converts, with widths
  measured from OpenTUI itself (`measureEditText`, or a scratch buffer on
  builds without it) rather than a table that would drift. **Go through the
  helpers in `EditorPopover.tsx`** (`editorDocumentOffset`,
  `setEditorCursorPosition`, `editorSelectionOffsets`,
  `setEditorSelectionOffsets`, `addEditorHighlight`); a raw `getSelection()`
  or `setCursor(line, character)` reintroduces the bug only on lines that are
  not plain ASCII, which no ASCII fixture will show. Remembered tab cursors
  stay in cells, because they are recorded on every move. The status bar's `Col`
  is a character column, like the selection count beside it. A plain-ASCII line
  costs a regex test and nothing else; typing cost at 6,000 lines is
  unchanged. `editorCellsSmoke.ts` is differential against a real buffer;
  `editorWideTextSmoke.tsx` drives the popover (it fails on the old code with
  exactly the selection above).
- **Tab is overloaded, and its claimants are ordered.** In one key handler, in
  order: a snippet placeholder, an open completion list, a standing ghost, a
  selection or Shift (indent/outdent lines), and finally plain Tab, which
  advances to the next tab stop. That last branch had no one behind it — the
  textarea has **no Tab action at all** (`TextareaAction` has no tab or indent
  member), so the editor declining Tab left it doing *nothing*, silently, in the
  one place a Tab key is expected to work. `editorPopoverSmoke.tsx` had asserted
  the old contract, which was asserting the bug. `editorTabSmoke.tsx` now pins
  every state Tab can be pressed in, including that a claimant added too early
  swallows indenting — verified by moving the indent branch ahead of the
  suggestion branches and watching it fail.
- **Ghost text is an overlay, never buffer content.** The dim remainder of the
  selected suggestion at the caret (`editorGhostSuffix` + an absolutely
  positioned `<text>`) is painted over the terminal. OpenTUI's `ExtmarksController`
  *would* give real virtual text, but it works by putting the text in the edit
  buffer and marking the range virtual — which would put it into `plainText`,
  and from there into the tab content, the dirty flag, the language server, the
  tree-sitter buffer, and the file the moment anyone pressed save. Not worth it;
  it is also documented upstream as a simulation pending a native implementation.
  Because an overlay cannot push real text aside the way virtual text does, a
  ghost is drawn **only where the rest of the line is blank**, only when the
  suggestion is a case-exact continuation of the typed prefix, and never for a
  snippet (whose body is `${1:name}` placeholder syntax, not text).
- **The ghost outlives the completion list, on purpose.** The list is cleared on
  every keystroke and a new one costs a 160ms debounce plus a round trip, so a
  hint derived from the list blinks out for ~120ms per character — at typing
  speed it is only ever visible to someone who has stopped. A standing
  `ghostCandidate` is re-checked against the live buffer instead, so it shrinks
  as the word is typed and drops the moment the word stops matching. Because it
  outlives the list it must be retired explicitly: `closeCompletions` (Escape),
  acceptance, and a tab switch all clear it, or the hint describes a suggestion
  the user already refused. And because it is visible while no list is open,
  **Tab accepts a standing ghost** — a hint you can see but cannot act on is
  worse than no hint.
- **A ghost must describe what acceptance actually does**, so
  `editorGhostCandidate` mirrors `applyCompletion` rather than approximating it:
  a server-supplied `textEdit` decides its own replaced range, which is often
  not the word under the caret, and an edit that does not end at the caret is
  not something a ghost can describe at all.
- **The overlay's origin is one row and one column inside the caret's cell.**
  Absolute coordinates are relative to the popover frame, which the completion
  popup absorbs into its own rough placement but the ghost cannot — it has to
  land on the caret exactly. `editorGhostTextSmoke.tsx` asserts the rendered
  column against the typed text's, and a one-column shift was verified to fail
  it; the constants were calibrated from the rendered frame, not derived.

The file boundary is the other half, and both halves lose data silently when
wrong — a smoke is the only thing that catches either, because a truncated
buffer and a converted line ending both *render perfectly*:

- **Line endings are normalized on read and restored on write**
  (`tui/opentui/editorLineEndings.ts`). The edit buffer strips carriage returns,
  so a CRLF file came back as LF and was saved that way: opening a
  Windows-authored file, typing one character and saving rewrote **every line**.
  The buffer holds only LF — which every offset, line table and tree-sitter edit
  already assumes — and `BufferTab.lineEnding` carries the file's own. Every
  disk read normalizes before comparing, including the 1.5s watcher's, or a CRLF
  file reads as externally changed against its own copy forever. Guarded by
  `editorLineEndingSmoke.tsx`.
- **`setText` discards the undo history; `replaceText` keeps it.** Measured
  directly on the renderable: undo after a `setText` does nothing at all, while
  undo after a `replaceText` restores exactly the prior state. Any path that
  rewrites the buffer behind the user — save hygiene, formatting, a workspace
  edit — must use `replaceText`, or the rewrite is both unundoable itself and
  takes every earlier step with it. The rest of the file already used
  `replaceText` throughout; the save-hygiene rewrite was the one exception, and
  `editorSaveOnDiskSmoke` now presses Ctrl+Z after a hygienic save to keep it
  that way.
- **A typed run undoes in one press** (`editorUndoRuns.ts`). The buffer records
  one step per character, so taking back a line cost as many presses as it had
  letters. A run is detected from its effect rather than from history metadata
  the buffer does not expose: each step removes one character from the same
  line, moving the caret back exactly one column. That test reads only
  `logicalCursor`, which is O(1) — diffing `plainText` per step would cost about
  a millisecond each on a large file, on a key that has to feel instant. "One
  column" is the width of the character before the caret (read with a
  two-cell `getTextRangeByCoords`), because the caret counts cells: a run of
  CJK text moved it two per step and came off one character per press. A
  newline, a paste, a multi-cursor edit or a formatting rewrite all move the
  caret differently, so each stays its own step; the danger of coalescing is
  undoing more than was typed, and every boundary is pinned.
- **Quick open ranks by recency once matches tie.** An empty query scores every
  file 0, so Ctrl+P listed whatever the file walk produced first — in a
  repository of any size, files you have never opened. Recency orders the list
  when nothing is typed and breaks ties when something is, but never outranks a
  match: a typed query still finds a file you have never touched.

- **A UTF-8 BOM is a file property, not buffer content — and this was the
  Windows bug.** The terminal edit buffer silently drops a leading U+FEFF (13
  characters handed in, 12 held), and the integrity check reads any such
  shortfall as the buffer having refused the file, so it closed the tab and
  reported that the file **"did not fit the editor buffer"**. Visual Studio
  writes a BOM into most files it creates, so on Windows that was not an edge
  case: it was most files, at any size, reported as a capacity problem. The mark
  is now stripped for the buffer and restored on write, exactly like a CRLF
  ending — dropping it instead would rewrite the first bytes of every
  Windows-authored file on its first save. `editorTextFromDisk` /
  `editorTextToDisk` are the one pair every read and write goes through; the
  disk reader strips it too, or a BOM'd file reads as externally changed against
  the editor's own copy forever.
- **A file bigger than the buffer opens read-only rather than not at all.**
  Refusing it meant the one thing still worth doing — reading it — was impossible
  too. The buffer holds a prefix, the tab says which part it is showing, and
  edits and saves are both refused: saving would replace the file with whatever
  fitted. The refusal has two independent layers, because the key handler's
  depends on the host routing keys through it — `updateActiveContent` puts the
  buffer back whatever changed it.
- **The size limit is counted in characters, the unit the buffer uses.**
  Measuring bytes refused files that would have fit: UTF-8 accented or CJK text
  runs to two or three bytes per character, so a 1.4 MB file of 700,000
  characters was rejected for exceeding a limit it was nowhere near.
- **Cut a truncated buffer on a line boundary only when there is one near the
  limit.** A minified file is one enormous line after a short banner comment,
  and honouring that boundary showed **212 bytes of a real 1 MB file** — the
  only newline was at the top. Below `MIN_TRUNCATED_BUFFER_CHARS`, a hard cut
  mid-line is far better than showing almost nothing.
- **`MAX_FILE_BYTES` is the edit buffer's capacity, not a policy.** The buffer
  holds 1,048,576 characters and discards the rest without a word, while the
  editor advertised 2 MB: a 1.5 MB file opened as "Opened main.ts" missing two
  thirds of itself, and every offset computed from it was wrong. The limit now
  matches, and `verifiedBuffersRef` checks the claim after each mount — a buffer
  that took less than it was handed closes its tab rather than presenting a
  truncation as the file. Guarded by `editorLargeFileSmoke.tsx`; both layers are
  verified to fail independently.
- **`editorSyntaxHighlightSmoke.tsx` is the only test that can see highlighting
  at all** — the editor renders identically whether every token was painted or
  none was. It asserts colours on open, colours travelling with text when a line
  is inserted above them, and a keyword typed mid-file picking up its own colour.
