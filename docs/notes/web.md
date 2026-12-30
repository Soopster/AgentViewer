# Web app

## Web app (Next.js 16, React 19)

Routes live under `app/api/`:

- `provider/route.ts` — GET/POST active provider
- `sessions/route.ts` — list for active provider; `sessions/project/messages/route.ts` for cross-session project feed
- `sessions/[sessionId]/{route,messages,diagnostics,fork,interrupt,models,rewind,actions}/route.ts` — per-session reads + control actions
- `sessions/[sessionId]/subagents/[agentId]/messages/route.ts` — nested transcript for spawned subagents
- `session-index/{search,rebuild,stats}/route.ts` — full-text search over the persistent SQLite index (see Persistent search index below)
- `git/route.ts`

`proxy.ts` (Next 16's middleware replacement, lives at project root) blocks cross-origin mutation requests against `/api/*` to prevent drive-by CSRF — keep it.

**The build is Turbopack, and a dynamic fs path needs `/* turbopackIgnore: true */`** (`join(/* turbopackIgnore: true */ process.cwd(), …)`), or output tracing pulls in the whole repository.

`next.config.ts` marks Claude/Pi SDKs as `serverExternalPackages` because they rely on Node APIs and cannot be bundled. Do not import them from client components.

**A plugin's data is not read in the server process** (`plugin-architecture.md`): its route calls `pluginService('<name>')` from
`lib/plugins/services/web.ts`, which runs it in a forked Node process that ends 15s after the last call. Seventeen routes, same requests: the server
held 232MB and settled at 133, now 82 and 78. It is a process because Node does not give back what a worker thread used.

The page (`app/page.tsx`) drives polling: sessions list every 5s, active-session messages every 2s with an `offset` param for incremental delta.

**`offset` is a positional index, not a stable cursor** (load-bearing). Every window is sliced from
a transcript re-derived from the provider on that read, so a compaction or rollback can leave an
offset pointing at a different message than it did last time. Two guards exist and both matter:
callers pass `expectUuid` (the uuid they believe sits at `offset`) and get a `replace` tail back on
a mismatch instead of a window they would splice into the wrong place; and the SSE pumps stop
walking a cursor forward once it falls more than `MESSAGE_CATCHUP_MAX_MESSAGES` behind, because
each catch-up step re-reads the *whole* transcript and paginating a large gap costs O(gap/limit)
full reads. Both live in `lib/sessionBackend.ts`'s `windowForParams` and the shared
`createWindowPump` in `app/api/sessions/[sessionId]/messages/events/route.ts`.

That route's four provider pumps share `createWindowPump` for the fetch/diff/emit/cursor half and
differ only in which harness they subscribe to. **Each pump must keep subscribing to its harness
before its first `refetch()`** — an event arriving during that first read sets `pending` and is
picked up afterwards, so nothing published during catch-up is lost. It reads like incidental
ordering; it is the thing that closes the reconnect gap. `MessageView.tsx` uses a custom absolute-positioning virtual scroll (`ResizeObserver` per-row + RAF batching), not `react-window`.

**A streaming reply is a row's own content, not `MessageView` state** (`components/message-view/liveContent.ts`). The root
holds the turn's rows, and a copy of the one being written that catches up once a second; that row and sub-agent cards read the
text themselves (`useLiveRow`, `useLiveSubagentText`), at most every 30ms, and Markdown reads only the end of a growing text
(`createMarkdownProjector`). `MessageItem`'s memo compares the message (`threadedMessageEqual`): it once compared the uuid and
block count, so a reply stayed at its first words and a tool card never got its result. A new field on `ThreadedMessage` goes in
that comparison. A view's Reply reveal (`streamReveal`) holds text back in the row, never in the stream (`lib/liveReveal.ts`, shared with the TUI).

**Anyone can follow a running turn as it is written, not only the window that sent it** (`lib/turnRelay.ts`). The web server reads each
turn itself, so a client leaving does not reach the provider, and keeps its frames while it runs (8MB). `GET /api/sessions/[id]/turn` replays
them, then goes on live. A reloaded page, a second window, a phone, and a send stream that broke or went silent all join
through `readTurnFrames` and the sender's own `followTurn`. A joined turn's saved rows are left out of its baseline (`buildJoinedTurnBaseline`), or they
are drawn twice. A prompt the server took is never sent again after a lost connection. Joined streams are let go when the session is left and
limited to one per browser (`lib/web/liveTurnSlot.ts`): two windows have six connections between them. Not joined: turns a terminal
runs in its own process, and an attached TUI, which still polls. `turnRelaySmoke.ts` (in `routes:smoke`), `webLiveTurnsSmoke.mjs`.

**Following the end changes only when the reader moves the view** (`handleTimelineScroll`): up under content that did not shrink
leaves it, down to the end resumes. What listens to the timeline is keyed on its node (`attachTimeline`), which mounts after the
session is known. **A switch is one commit**: selection and transcript change in the same transition, and the transcript
carries its owner. Values given to every plugin view keep their identity (`useSteadyValue`), or each scroll step renders the
open panel. A view transition photographs the whole page, so do not use one for a small element.
`WEB_COMPOSER_ORIGIN=<server> bun run composer:web:smoke`.

**A view that follows the end draws the rows at the end of the current layout, never those at the last committed position** (`TimelineBody`).
A diff settling from 1,813 to 1,684px recalibrated every unmeasured row and moved the page 7,500px, past the overscan: the rows on screen were
dropped, rebuilt at 1,813 and settled again, for as long as the session was open (84,000 elements and 74 diff workers after one click, now 1,600
and none). Diffs share one worker pair that outlives the last diff by 15s (`DiffWorkerPool`); never use the library's
`WorkerPoolContextProvider` beside it. `webSettledTimelineSmoke.mjs`. Measure the browser too: no server number showed this.

**The web wire is slimmer than the transcript, and a revisit is shown from memory.** The messages
routes drop thinking signatures (`lib/web/wireMessages.ts`; nothing in a browser reads them), and the
event stream sends only the changed suffix after verifying its overlap. Keep SSE frames as
plain UTF-8 with `no-transform`. Next can strip `Content-Encoding` while leaving compressed bytes
on the wire, so EventSource connects but never delivers messages. For Codex, writes from other
clients can arrive without notifications. Check the SDK-provided file metadata for changes and
read the transcript through the SDK. With `media=ref` (the browser's reads) an image is sent as a URL,
`messages/[uuid]/image`, keyed on a fingerprint of its bytes; anything that needs the bytes, such as
HTML export, puts them back (`lib/web/inlineImageRefs.ts`). Only png, jpeg, gif and webp are ever
served that way. `useSessionTranscript` keeps the last few transcripts left behind and shows
one at once on return while the stream fetches a fresh tail. A tail only arrives on a new connection,
so showing a kept one bumps `tailRequest`.

**Opening a session reads its transcript only through the event stream**, once. A Claude transcript of 16MB or more is sent without its shell
diffs, which follow on the same stream (`diffsMayFollow`); a caller that does not ask again must not pass it. A transcript that changes above
the reader keeps the row being read in place (`heldTimelineScrollAnchor` and `scrollTopBeforeClamp` in `lib/timelineVirtualizer.ts`).
`diffsFollowSmoke.ts`, `webLateDiffsSmoke.mjs`. Every window on a session polls at the same moments (`sharedPollDelay`), so they share one read.

**A Claude session is read from the folder it is known to be in** (`lib/claudeSessionFolder.ts`). Asked without `dir`, the SDK searches every project
folder: ~2ms of CPU a question with 1,150 of them, several questions per open and per poll. Ask `readClaudeSessionInfo` first and pass
`claudeSessionOptions(sessionId)` to any other SDK read. A folder is used only once the SDK has found the session there. Under 16MB the
messages and the shell diffs come from one pass (`lib/claudeTranscriptPass.ts`). `claudeSessionFolderSmoke.ts`.

**That stream is opened by the press, not by the effect that reads it** (`openMessageStreamEarly` in `messageStream.ts`). An effect runs only after
the page has been drawn for the new selection, which put 21-48ms before the request on every open. The reader takes the connection over
with what it already said; one nobody takes is closed. Click to content on a first visit: 85ms originally, 72 without this, 43 with it.
`webSessionMessageStreamSmoke.ts`. `bun run build` copies `static` and `public` beside the standalone server (`scripts/finishStandaloneBuild.mjs`);
without them `--production` and the daemon serve a page with no scripts.

**Looking at a session must not start a provider CLI.** `readKnownSlashCommands` answers from what is known, and the whole list is read when the
composer is used (`useLiveSlashCommands.ts`).

**Never write a `:has()` rule on `:root`, `html` or `body`**: any element added anywhere then restyles the whole page. Use `<PageMark>` or an
attribute. The composer does not rewrite a draft the DOM already shows, and rows start no transitions while the timeline scrolls
(`data-scrolling`). `webTypingCostSmoke.mjs`. In a browser leak test use Playwright locators: a `waitForSelector` handle keeps a closed panel alive.

**A transcript read indexes at once the first time, then at most every 5s per session**
(`lib/trailingPace.ts` in `lib/sessionReads.ts`): a running turn changes the transcript on every poll.
Removing a session cancels its waiting run, or it would be indexed again after deletion.

**A reader of live events is forgotten however it finishes.** Every harness subscribes through `createHarnessSubscription`
(`lib/harnessSubscription.ts`): a reader that broke out of its loop ended the generator without `close`, and three of the four harnesses
kept it for good, one per Codex turn. A stream that pushes takes `byteBacklog()` and asks `readerStalled` before each frame
(`lib/streamBacklog.ts`), or a sleeping phone has a whole turn queued for it here. `harnessSubscriptionSmoke.ts` (in `routes:smoke`).

**Work over every session is not done in the web server** (`lib/ownProcess.ts`). Opening Analytics (the archive scan) and rebuilding the search index read
every transcript of every provider: ~14s of CPU on the thread that answers every request, up to 1.5GB, and four provider processes left behind.
Both now run as `brumby report scan|index` and end with what they started; sessions open in 120-260ms meanwhile and the server stays at 115-160MB.
Where the process cannot run, the server does the work itself. The server clears the index, never the child: clearing deletes the file, and the
other process would go on writing to the deleted one. `archiveSmoke.ts`.

**The web server runs in Bun (1.5 or later, for `node:sqlite`), like the terminal app.** `bin/brumby.mjs` and `src-tauri/src/lib.rs` start it, in production with
the terminal app's engine settings (`TUI_ENGINE_ENV`), which are tried on that Bun first: it does not start at all with one it does not know. `next dev` gets only the
allocator settings. `lib/web/idleCollect.ts` collects once the server goes quiet. Traps already hit:
- A helper started from the server's own code (`lib/web/processEntry.ts`) must take its file from `process.argv[1]` in the thread. `import.meta.url` is the source file, and
  a part of the source is in the standalone build, so the wrong program started and the read fell back to the server without a word.
- The engine settings made one long transcript read four times as long. The helper that does those gets only the allocator settings.
- Bun runs a linked main file from where the link points, so the desktop app copies `server.js` into its server folder and links the rest.

**A production build also compiles that server ahead of time** (`scripts/buildWebProgram.ts`, run last by `bun run build`; `.next/standalone/brumby-web`, 244MB). Over 24 first
visits: 0.4s of CPU against 0.9, 47MB against 61, ready in 0.1s against 0.5. Next loads its page files by path, which no compiler can follow, so they are all listed in the
entry and five of Next's files are changed to look there first. `BRUMBY_WEB_PROGRAM=0` runs `server.js` instead, and so does everything when there is no program.
- **The build starts the program and keeps it only if it answers rightly**: a page, a local request, a refusal to another site and to a stranger, and an answer from a helper.
  Next goes on *without* `proxy.ts` when it cannot find it, so never drop the refusals. After a Next update, read the build's last line: it says when no program was made.
- Pages and routes each have their own copy of the page loader. With only one changed, every route worked and every page failed.
- **The built server keeps its data in the folder it is started from** (`BRUMBY_LAUNCH_DIR`, set by `bin/brumby.mjs`), as the terminal app does. Next's `server.js` goes to its own folder, so `bun run start` had
  its own spaces in `.next/standalone/.brumby-data` and every build erased them. Brumby's own files are found through `appRoot()` (`lib/appRoot.ts`), never `process.cwd()`. The desktop app sets no launch folder.
- **It keeps no source of its functions** (`functionSource: false`: 245 to 196MB, no change in speed or memory), nor does the desktop app's. `String(fn)` is then `[native code]`, so what a browser page is to run is text: picking an element in the browser preview
  failed in the desktop app for passing Playwright a function. `trim` saves nothing while `allowCodeFromDisk` is on.
- A file a package reads by path is not traced: the browser preview could not open in any build until `browsers.json` was named in `next.config.ts`. `bun run dev` has all of `node_modules`, so try such a feature in a build.
- `--production` runs only a finished build. It used to fall back to `next start`, which during a build failed on whichever file was not written yet (`preview-props.json`).
- Measure it through `bin/brumby.mjs`: started by hand with its engine settings, it takes them for the user's own and passes them to its helpers, and a long transcript took 4.2s instead of 1.
- It is compiled from a copy that is then deleted: Bun does not start a worker from a file on disk that was also compiled in.
- `process.execPath` is set to Bun first thing, or each script the server or an SDK starts would be a second web server.
- **Nothing of the web app needs Node.** Checked by putting a `node` first on PATH that logs who calls it: over every route the only callers were the user's
  own Claude hooks and MCP servers. In development Turbopack starts `node` for PostCSS
  and loaders unless `turbopackPluginRuntimeStrategy` is `workerThreads`, which also saves ~200MB. Not `bun --bun` there: every agent and terminal would get Bun as its `node`. Commands an agent is told to run come from `launcherCommand` (`lib/launcherCommand.ts`), never a written-out `node`.

**A browser on this machine is sent uncompressed responses** (`lib/peerGuard.ts` drops its `Accept-Encoding`): gzip there costs CPU and saves nothing.
Remote and forwarded callers still get it; a plain SSH port forward looks local, so use `ssh -C`.

**The Web's minifier inlines hooks and helpers into the component that calls them, so a closure ladder can exist only in the built app**
(see `tui-memory.md`). The top bar's items held the render that made them, and with it the items before: ~20KB per session passed,
never freed. `BarItemHost` (`lib/plugins/useBarItems.ts`) is a class because a method is not inlined. Look for these with heap snapshots of a
production build after 40 and 180 switches, never in the source or `next dev`.

**The project view reads the newest messages, not every session from its start** (`lib/projectFeed.ts`). It keeps 2,500 messages, 200 per session, so sessions are
read newest first until older ones could add nothing, and a poll reads only sessions that moved or are running. 83 sessions: 45MB → 1.6MB
in the first 20s, server CPU 19 → 4.5s, and an idle poll reads no transcript. `projectFeedSmoke.ts`, `webTranscriptDataBrowserSmoke.mjs` (in `routes:smoke`).

**The dev server's memory is Turbopack's compile graph, not the app** (~2GB against ~180MB of JS heap; `vmmap` files it under
"IOAccelerator"). `next.config.ts` keeps the disk cache on with `turbopackMemoryEviction: 'full'`, since eviction needs that cache:
2.0-2.2GB → 0.8-1.0GB settled, and a restart opens the page in ~3s instead of ~26s. `'auto'` was seen to stay at 1.6GB. Read
it after ~30s of idling; it still peaks near 1.9GB while a page compiles.

**Small reads asked for at the same moment travel as one request** (`lib/web/batch.ts`, `/api/web/batch`). Chrome opens six
connections to a host and two are event streams, so opening a session's ~11 reads queued behind each other. Read with
`fetchJson`, `readJson` or `sharedJson`, never a bare `fetch`, and a GET listed in `lib/web/batchRoutes.ts` joins in; answers stream back
one by one, and whatever a batch leaves out is asked for alone. List only small JSON GETs declared `read` in `routeScopes.ts`, never a
transcript. `webReaderBootstrapSmoke.ts` (in `routes:smoke`).

**A live re-read waits in proportion to what the last one cost** (`lib/web/refetchDelay.ts`, applied
in the events route's window pump). A busy turn finishes several messages a second, and on a long
session each re-read is about 100ms of parsing, so back-to-back reads held half a core.

**Claude's transcript starts at the newest compaction** (`getSessionMessages` follows parent links, and a
compact boundary has none). "Load earlier history" on the web reads the rest through `lib/claudeEarlierHistory.ts`:
the same entries, handed back to the SDK through a session store with each boundary joined to its
`logicalParentUuid` and renamed (the SDK cuts on the subtype). It is kept apart from the live window, whose
offsets count from the compaction. A resync replaces the web's transcript with a whole tail, never one page.
The TUI has the same through a strip above a compacted transcript ("↑ Load earlier messages", `EarlierHistoryStrip.tsx`) and the palette
("Load earlier history"), both running `app/actions/earlierHistory.ts` (`tui/opentui/earlierHistorySmoke.tsx`). It is opt-in on purpose.
An unfocused window reads pages rather than the transcript, so `PageRange.earlierHidden` tells it to draw the strip.
It is a **sliding view** (`HistoryView` in `lib/earlierHistory.ts`, shared by both apps): each step reads one stretch between two compactions, named by the summary that
follows it (`before`), and only `STRETCHES_SHOWN` are held. The parts nearest the end are put away, a `history_gap` row stands for them, and "Load later" brings them back.
Reading everything from there to now took the web's responses from 0.9 to 4.6MB and the tab from 250 to 490MB in eight steps. Three things to keep:
- **Pictures are kept for their route** (`lib/web/transcriptImages.ts`, 24MB, a minute), the newest part's too. Each is asked for by address as its row shows, and finding one again is a pass over the whole file: 69 passes in one walk.
- **A card asks for its picture at the size it shows** (`&size=shown`, `lib/web/shownImages.ts`), and a click opens the original. Only one with far more pixels than the card is made smaller: a 4K screenshot is 6.6MB in the tab
  instead of 33 and shows as soon, but 24 ordinary ones took 589ms instead of 152. JPEG is made in a third of the time of WebP, which is for what is see-through.
- **The reader's place**: `heldTimelineScrollAnchor` (web) and `readerCardsMoved` (terminal, whose mounted window is held by position) keep the row at the top edge. When that row is the gap, what took its place goes there.
- Do not measure a tab through Playwright: its recording of responses stays in the tab's memory and reads as a leak (565MB against 210). Drive it over plain CDP without `Network.enable`.
The command must
`loader.invalidate` before it refreshes, or the cached detail is shown again and nothing changes.

**A diff's cache key comes from its patch** (`lib/patchFiles.ts`). Constant prefixes (`web-diff`) let one edit's card be drawn with another's highlighted lines (`markRow: an empty row has no text to mark`). `scripts/patchFilesSmoke.ts`.

**A page asked for in the server's first moments is sent round again.** Next opens its port before `instrumentation.ts` has installed the peer guard, so the first
request carries no mark and was refused with 403 (5 of 8 starts, asking at once as the desktop app does). `proxy.ts` answers an unmarked page GET with a redirect to itself; an unmarked API call is still refused.

**No ahead-of-time compile.** Node has none. Its compile cache (`NODE_COMPILE_CACHE`) opens the first page in 350ms instead of 425 and holds 6-7MB more, so it is off;
the built server under Bun was slower and larger (445ms, 135MB against 98).

**What is added above the reader is accounted for once**, by the anchor in `MessageView.tsx` (`shownTranscriptRef`). `TimelineBody` also moved the scroll itself after "Load earlier history",
so it went twice as far and ended at the newest message. In a browser test scroll with real wheel events: the view follows the newest message until the reader scrolls, and a scroll from a script does not count.

## Streaming markdown renders a block at a time

`lib/markdownStream.ts` splits a document into top-level blocks so a streaming
answer re-renders only its tail: `MarkdownBlockView` in `components/MessageItem.tsx`
is memoized per block, and react-markdown re-parses whatever it is handed, so
handing it the whole document per delta makes the cost of one token grow with
everything already written. Measured over 120 deltas: **191ms → 36ms at 1.5KB,
374ms → 54ms at 4.7KB, 837ms → 104ms at 11.9KB** (5.3x / 6.9x / 8.0x). The
saving growing with the document is the point.

- **Splitting is only safe where a block means the same thing alone as it does
  in the document**, and two constructs are document-scoped: a link reference
  definition (`[1]: https://…`) and a GFM footnote definition both resolve
  references anywhere in the document. Split apart, the paragraph loses its
  definition and renders literal bracket text — a silent downgrade from a link,
  with no error and a result that still looks like markdown. Both bail out to
  whole-document rendering. Merely *mentioning* `[^` in prose (a regex, say)
  must not: that would disable the optimization for the whole answer.
- **The blocks must reassemble into exactly the input.** A `space` token is
  attached to the preceding block rather than dropped, and the projection
  verifies the total length before splitting — a lexer that rewrote a `raw`
  would lose content from the middle of an answer and nothing else would notice.
- **A finished block's `raw` must be byte-identical across deltas** or nothing
  memoizes, and keys are positional for the same reason: keying by content would
  remount the tail on every delta, which is the work this exists to avoid.
- **The tail block is never marked complete**, even when it currently parses as
  a finished construct — the next delta may extend it.
- `scripts/markdownStreamSmoke.ts` compares per-block rendering against
  whole-document rendering across a corpus, because both outputs look like
  plausible markdown and only a differential test can tell them apart. Dropping
  the reference-definition bail-out and dropping the `space` tokens were both
  verified to fail it.

## Stack notes

- Tailwind v4 + shadcn UI (`components/ui/`); `components.json` is the registry config — use `bunx shadcn add <component>` rather than hand-writing.
- React 19 with View Transitions (stable `ViewTransition` from `'react'`, used directly in `components/RouteTransition.tsx`/`TabBar.tsx`/`app/page.tsx` — no `next.config.ts` flag needed as of Next 16.3, which dropped `experimental.viewTransition`).
- Fonts: Oxanium (display), IBM Plex Sans (body), IBM Plex Mono (code), self-hosted from `app/fonts/`
  under their own family names (`@font-face` at the top of `globals.css`, Google's subsets and
  unicode ranges). They were a render-blocking `@import` from fonts.googleapis.com, which held the
  app's scripts and first API calls behind a third-party stylesheet (~0.5s here; a timeout with no
  network). The optional render fonts are `next/font` with `preload: false`, since they apply only
  once picked. `lib/export.ts` keeps the remote import on purpose: an exported HTML file has no
  `app/fonts` to point at.
- TypeScript path alias: `@/*` → repo root.

## Browser preview (`lib/browser/preview.ts`, `plugins/browser`)

A shared preview's agent endpoint also offers `tools` and `call`: the tools the page registers through WebMCP (`page.webmcp`,
Playwright 1.64+, `--enable-features=WebMCP`). Answers are cut at 16,000 characters and say so. `bun run browser:smoke`.

## Startup size budget

`bun run startup:budget` (after `bun run build`; CI job `startup-size`) fails when a page's startup JavaScript, script count or CSS passes its budget in `scripts/startupBudget.mjs`. It reads each page's client reference manifest, so it counts what the HTML names and not what a `dynamic()` import fetches later. The home page was 630 KB gzipped in 26 files on 2026-12-28. When it fails, look for a static import that only one view needs before raising the number.

## Colours in the web editor

`plugins/editor/web/liveHighlight.ts` keeps one `LiveTokenizer` for each open buffer and gives it the edit between the text it holds and the text being drawn (`editorTextEdit.ts`, shared with the terminal's editor). The visible lines are coloured in the same render as the keystroke; the rest follow in the background. Before, the whole file was coloured 120 ms after the last key and the text was plain until then: 0 of 44 typed frames had colour, now all have, at 17 ms of main thread a key instead of 19. `read` works from its own text, so a render React throws away does no harm. `scripts/webEditorHighlightSmoke.mjs` compares 200 random edits with colouring the whole text, and `EDITOR_MODULE=<path>` measures another copy of the editor.
