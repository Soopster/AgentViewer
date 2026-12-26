# Paged transcripts for OpenTUI

**Paging is enabled by default.** Large foreground and live transcripts keep a ready tail and compress eligible older bodies. Settled background splits request only display data, with a smaller range for lightweight windows.

## Why change the boundary

At `59c91c05`, the renderer already virtualizes mounted cards. But `readTuiSessionDetailAsync` still returns raw messages, threaded messages and formatted cards for the whole session. `TranscriptSessionLoader` protects the data for visible readers from eviction. `SplitTranscriptPane` shapes a whole projection before slicing a window. A separate worker copy can now be evicted, but the renderer still has an unavoidable per-session cost.

The key change is to move the **window boundary ahead of worker delivery**. An open pane leases a range. An open tab needs only a bookmark and a subscription to small activity updates. The same document can serve two panes at different scroll positions and densities.

## Current behavior

Run `npm run tui` normally. A visible, settled, unselected and unfocused transcript pane with a known revision uses the display reader. Selection, focus, search, live activity and missing revisions use the source reader, which pages large deliveries. An incompatible source adapter or failed worker read falls back to the full reader. No changes to persisted transcripts are required.

* **Foreground and live panes** store raw and threaded history as separate documents with ready tails. For deliveries of at least 512 rows, the worker separately packs whole raw messages, whole threaded messages and substantial display bodies. It transfers ownership of the compressed buffers to the renderer and leaves 128 recent rows ready per document. A page contains up to 64 entries and 512 KiB of serialized data. Individual oversized entries, small poorly compressible pages and unsupported payloads keep the ordinary representation. Pages of 64 KiB or more can spill even at low compression ratios. The renderer decodes a page on body access and holds decoded source pages weakly. Eligible edit patches and image arrays travel with expanded lines, code blocks and Markdown in the same body page. Layout uses character and line counts. A byte of flags per packed card records patch, image, code and visible text presence so visibility, activity grouping and syntax scans can skip decoding. Deferred tools and TodoWrite cards keep their existing representation. Reading a page-backed card holds its arrays weakly, and assigning a field detaches that card. Search reads a temporary body. Whole-history operations can still allocate temporary data.
* **Foreground storage** shares a 2 MiB compressed payload allowance across renderer workspaces. Additional pages spill to private temporary SQLite storage with a 128 MiB payload limit. The renderer falls back to memory if the store fills or a write fails. Reclamation follows garbage collection of the last referencing row. Releasing the last spilled page closes the database. Cold reads and spill writes are synchronous. Both temporary databases set SQLite’s spill threshold as well as its cache size, since a high spill threshold can keep temporary pages resident.
* **Warm session caches** share a 32 MiB estimated allowance. The renderer publishes remaining capacity in whole MiB to the threading worker. Active leases can exceed that target. Native allocations, temporary database caches, display projections and transient work are tracked separately from this estimate.
* **Attached sessions** use a short-lived Bun process for cold display ranges when running from source. It fetches the snapshot directly from the daemon, builds the projection, and sends compressed pages over private IPC. It exits after 350 ms idle. Cancellation terminates the active build. Failure or a 15-second timeout falls back to the worker. Local providers, full display requests and standalone binaries keep the in-worker path. Set `AGENT_VIEWER_TUI_INGEST=0` to disable the child.
* **Startup and idle work** uses the worker’s tool summaries, task projections and pull request result. Inactive Engineering and task panels receive empty arrays. Composer status receives the external-writer flag. This keeps development React’s prop inspection from expanding the history. Card keys, row metadata and previews still scale with transcript size. Provider reads and worker threading can still require the full source.
* **Scrollback panes** with standard stream grouping receive the last reader window and a navigation index. Up to two panes request 120 grouped rows by default. Larger grids round each tail up to a multiple of 16 groups based on tile height, capped at the reader window size. The index holds keys, prompt previews, height estimates, timestamps, tool and failure counts, file edits, subagent metadata and the latest task strip. It still scales with row count. The worker applies thinking and subagent visibility before merging subagents, dropping empty messages and grouping adjacent tools. The renderer mounts only hydrated rows. A parked reader requests two overlapping windows at half-window intervals. Each request identifies the index the pane has, so a slide sends only the new range unless the worker rebuilt the document. Scroll positions, markers and prompt numbers use the full projected row count. The selected, focused, live or searched pane still promotes to the source reader.
* **Other display panes**, including specialized tool grouping and manually folded turns, receive all display cards for scrolling, markers, tasks and navigation. Raw and threaded history stay in the worker and are released after formatting. When an exact foreground delivery is already available, the pane can reuse those cards without pinning the source. On a cold build, the latest 80 cards remain ready. The worker individually compresses substantial older expansions and code blocks when the serialized body is 1–256 KiB and saves at least 20%. The renderer reads line counts and tool summaries without expanding the body. Opening it decodes one card and releases its compressed bytes. Large or incompressible bodies keep their existing representation. This path still scales with the number of cards.
* **Lightweight panes** following the tail with ordinary stream grouping receive just the source cards for the last 80 grouped display rows. Each row may span multiple source cards. Activity and error fingerprints cover the whole transcript. A parked position, previously extended history or specialized grouping uses the ordinary display reader. To try the smallest working set, choose Conversation in the view menu (`v`) and toggle lightweight windows with Tab.
* **Multiple panes** can share an identical display across workspaces while their leases overlap. Keys include provider instance, revision, generation, density, tool visibility and range. A hidden or unmounted pane releases its lease. The last release drops the shared display and cancels queued work. An SDK call already in progress may finish. A foreground read prevents new panes from reusing a potentially stale display. Each pane owns its scroll, cursor and expansion state.
* **Renderer work** uses shared frame and layout subscriptions. Grids with three or more panes budget two viewport heights plus one slide per tile with a 48-row floor. Smaller layouts keep the six-viewport budget. These limits stay stable when focus moves.
* **Worker memory** uses one cold display build at a time. The worker collects discarded source graphs after large builds. After 750 ms without another large build it also asks Bun to release spare heap memory if the page queue is empty. Scrollback and Lightweight share a temporary SQLite database in the worker. SQLite opens a private delete-on-close file with a 1 MiB page cache target and memory mapping disabled. Compressed pages and the navigation directory are disposable and never reopened across launches. Construction publishes a document only after all writes complete. Missing storage permits direct delivery without caching. The cache holds at most 32 projections under a 32 MiB budget, including estimated per-page overhead. Each cached body page holds at most 64 projected rows and 1 MiB of serialized data before compression. Splits respect complete tool and subagent runs. A single oversized run or over-budget projection bypasses admission. The initial response uses the already-built rows. Subsequent reads binary-search the page directory and decode only overlapping pages. These limits exclude ordinary display cards, transient SDK reads, the full reader’s caches and native allocations.

### Long histories

OpenTUI indexes the complete history supplied by the provider. Previously the shared TUI source reader requested only the newest 2,000 messages before the worker saw them. The legacy Ink reader still explicitly requests that tail. History hidden by provider compaction remains a separate earlier-history request where the provider supports it.

The local adapter already reads the full snapshot. Attached workers and the disposable compiler request up to 8,192 messages per response and follow the server's actual offsets. Each continuation checks the preceding UUID. A stale cursor restarts the read once. A second mismatch or a stalled page fails the read instead of publishing a truncated transcript. Appends beyond the initial total appear on the next refresh. This is positional pagination, not a transaction across requests. A rewrite that preserves the boundary UUID can require another refresh.

The worker still needs a full source snapshot for pairing and formatting. Very large histories can therefore cost more peak memory and attached traffic than the old truncated read. Workspace cache eviction may require rebuilding the projection. It never deletes provider messages.

Scrollback stores counts and one-based lookup positions at the narrowest safe integer width. Millisecond timestamps use offsets when the span fits, with a separate missing value and full precision fallback. On the realistic 60,000-message fixture (30,000 grouped rows), the directory's numeric arrays and position slots used 551,072 bytes versus 1,252,144 before. This excludes strings, maps, message bodies and renderer objects. It measures buffer capacity, not process RSS.

Run `TUI_HISTORY_MESSAGES=70003 bun tui/opentui/transcriptHistorySmoke.ts` for ordered page recovery, stale cursors, cache clearing and append. Run `TUI_MEMORY_MESSAGES=10003 bun tui/opentui/transcriptCompilerSmoke.ts` for the real worker and detached compiler against a loopback server enforcing a 2,000-message response cap.

### Streaming and idle readers

Attached foreground polls use the daemon's `history=1` response. Its ETag covers the ordered wire messages and external writer flag. The daemon checks immutable message identities in 64-row blocks and recomputes changed blocks from content. It holds no extra strong message references. A matching snapshot returns 304 while session metadata still refreshes. Only a worker with the matching raw baseline requests a suffix. It receives the previous open block and subsequent messages when the preceding blocks still match. A rewrite before that boundary or a rewind requests full history. Older daemons continue to serve ordinary pages. A version change between pages prevents that mixed read from seeding a validator.

The daemon still asks the provider for a snapshot and checks row identities. Providers that recreate every message pay the content hashing cost each time. Local cold comparisons check the newest 256 messages first and stop on a mismatch. An unchanged local snapshot still requires a complete check.

In a synthetic loopback comparison against `cd90a09b` on macOS arm64 with Bun 1.4.2, ten idle polls of 6,000 messages used 10 message requests and zero message body bytes, down from 40 requests and 41,100,840 bytes. A one-row append used 33,628 bytes versus 4,110,213. The fixture caps each response at 2,000 messages. These counts exclude headers and the separate session-info requests. Across three fresh runs median process RSS after polling fell from 233.4 to 191.7 MiB. That process includes the fixture server and worker. Run `bun tui/opentui/transcriptRevalidationSmoke.ts` for the transport and rewrite checks.

Live overlays identify the earliest persisted card that they replace. The projection reuses rows up to the last visible top-level prompt before that point and regroups the open turn. A changed view, prefix or source invalidates reuse. Short histories and histories without a safe prompt use full projection. Prompt offsets, marker candidates, latest tasks, key lookups and expansion state can reuse that prefix. Row heights stay local to the pane. The renderer still copies array references and height trees on updates.

Small appends send only the changed suffix. Every 384 newly settled rows the worker widens the affected suffix once to pack that batch. Raw, threaded and card offsets advance independently. The worker’s verified append prefix also lets the renderer continue raw and durable fingerprints from scalar state. Edits and truncations recompute the sequence. The root and split windows can share an echo index while live messages exist. Sticky headers and Scrollback use shared frame callbacks. Hidden readers release their displayed arrays and pinned-tool detail, preserving navigation and folding state separately.

Before a local cold display build reads a different session, the worker lets a completed, single-read foreground snapshot compete for the shared cache budget. This avoids holding two large source graphs during grid startup. The renderer still owns its cards. Small snapshots can stay cached, and an evicted snapshot can validate an unchanged poll by fingerprint. A changed source after eviction needs a rebuild. In-flight and recurring reads keep their protection. Cached page hits and builds in the disposable compiler leave worker leases alone.

After 15 seconds without a changed delivery, the latest worker snapshot competes for the ordinary cache budget even when unchanged polls continue. In-flight reads stay protected. Cold validation uses the serialized content of every 256-row chunk, with the structural fingerprint as a fallback. A matching cold fingerprint lets the client keep its existing cards when refreshing an evicted snapshot. Cold validation can take longer than a warm poll.

To compare with full delivery in PowerShell, restart with the override below. Remove the variable and restart to restore the default. The override changes delivery only, leaving renderer improvements enabled.

```powershell
$env:AGENT_VIEWER_TUI_PAGED_TRANSCRIPTS = "0"
npm run tui
```

### Foreground reconciliation and Scrollback navigation

Paged source deliveries carry the durable count, sequence fingerprint state and last durable user and assistant positions. The renderer can check settlement and user echoes without opening compressed messages. Appends continue the saved state over the suffix. An in-place final assistant replacement counts as a reply, while a user echo needs a new durable user message. Checkpoint lookup checks UUIDs before opening a prompt body.

The renderer retains `RawDocument` pieces for the cold pages, any unsupported rows and the hot tail. A suffix delivery reuses the previous page references up to the verified prefix, even when a change splits a page. The document can answer pricing, ownership, recent user ID and count requests directly. A caller requesting `detail.rawMessages` receives a weakly cached array with lazy getters for cold rows. Treat these rows as immutable. A scan such as export can still decode every page. Whole-history operations and plugins that hold the array can raise memory use. Closed plugin overlays are unmounted, and surfaces resolve the selected detail through a function to avoid React traversing the full source during unrelated prop changes.

Refresh compares raw documents by identity, length, last message and full sequence. A worker checkpoint covers the full sequence when there are no ephemeral rows. Otherwise the first full comparison reads the surviving slices of the pieces in order and caches only the resulting scalar state. It can decode cold pages. `rawTranscriptSmoke.ts` checks ephemeral edits, partial pages and the number of compatibility views created by comparison.

`ThreadDocument` shares the same prefix and suffix rules. Deferred tool cards point to a single page. The worker supplies task-related rows, a pull request summary and a 32-bit hash per message ID and Codex prompt alias. Live reconciliation skips pages without a matching hash and checks the original ID and session owner on every candidate. Each active lookup retains at most 32 answers, plus recent prompts for echo detection. Task monitoring uses the projected rows. Opening a tool, requesting export or explicitly reading a plugin transcript can still open source pages. The compatibility array resolves individual rows on access.

Indexed Scrollback uses a byte per role and category pair and typed arrays for timestamps, heights, Markdown lengths, tool counts and failure counts. Offscreen adapters share these columns, with prompts, edits and subagents stored separately. The directory, task and ID indexes and foreground display cards still scale with history length. Hydrated cards still use the ordinary renderer.

Short synthetic measurements on Bun 1.4.2 macOS arm64, ten sessions of 6,014 messages, medians across three fresh runs per version. The intermediate version added reconciliation checkpoints and navigation adapters. The raw document version added whole-message paging and typed Scrollback columns. The last column adds threaded paging, live lookups, packed row kinds and transfer of compressed buffers.

| Measurement | `9ecad499` | Intermediate | Raw document | Thread documents |
| --- | ---: | ---: | ---: | ---: |
| Ten rendered panes, RSS | 597.3 MiB | 587.8 MiB | 565.1 MiB | 588.7 MiB |
| Ten rendered panes, renderer heap | 68.9 MiB | 64.0 MiB | 62.0 MiB | 60.5 MiB |
| Ten pinned readers, RSS | 469.9 MiB | 469.4 MiB | 441.9 MiB | 428.7 MiB |
| Ten pinned readers, renderer heap | 90.7 MiB | 91.9 MiB | 80.8 MiB | 60.6 MiB |
| Pinned open, 30 opens | 145 ms | 153.5 ms | 152 ms | 154 ms |
| Pinned refresh, 15 refreshes | 20 ms | 21 ms | 20 ms | 22 ms |

Compared with raw paging alone, pinned heap fell by 20.2 MiB and pinned RSS fell by 13.2 MiB. Rendered RSS rose by 23.6 MiB despite a smaller renderer heap. These short runs do not establish an overnight reduction or isolate native allocations.

`pinnedTranscriptPerf.ts` reads the count from the document. The rendered fixture checks that startup and idle create no raw or threaded compatibility views and decode no foreground source pages. These are independent fixtures and the savings cannot be added. Run `bun tui/opentui/threadDocumentSmoke.ts` for live identity collisions, aliases, task order and suffix edits. Run `bun tui/opentui/rawTranscriptSmoke.ts` for pricing, ownership, duplicate usage IDs, append and partial-page edit checks.

### Paged attachments and worker cache pressure

The synthetic benchmark below used Bun 1.4.2 on macOS arm64. Each cell is the median idle measurement in MiB from three fresh processes (seven for the edit-heavy split view) with ten sessions of 6,014 messages each. The baseline was `36c72404` with the same fixture parameter added. The mixed fixture replaces 14 lines per edit. The edit-heavy variant replaces 256. Pinned readers retain all ten details, while the split renderer mounts one foreground pane and nine background panes.

| Workload | Baseline RSS | Updated RSS | Baseline renderer heap | Updated renderer heap |
| --- | ---: | ---: | ---: | ---: |
| Mixed, pinned | 424.6 | 424.0 | 65.6 | 61.5 |
| Mixed, rendered | 558.4 | 510.8 | 55.4 | 55.1 |
| Edit-heavy, pinned | 511.3 | 468.0 | 106.8 | 56.3 |
| Edit-heavy, rendered | 575.8 | 508.9 | 64.6 | 58.3 |

For pinned edit-heavy sessions, median open time across 30 opens went from 348 to 349 ms and unchanged refreshes stayed at 37 ms across 15 polls. The mixed pinned RSS difference is within run-to-run variation. Only the foreground pane receives the full source in the split test.

Paging patches and images alone raised median edit-heavy split RSS to 588.6 MiB. Letting one-shot foreground snapshots compete for cache space before building a different pane brought it to 508.9 MiB (505.8–559.3 MiB across seven runs). All seven runs kept foreground source pages closed through initial layout and idle. The split measurement samples three seconds after rendering, before the previous 15-second lease would normally expire. RSS includes worker memory and allocator retention. These short measurements cannot establish overnight growth on Windows.

One additional edit-heavy split run per build with `TUI_MEMORY_SOAK_MS=30000 TUI_MEMORY_SAMPLE_MS=2000` ended at 592.5 MiB baseline and 512.8 MiB updated. Both made one full read and nine range reads. This measures a quiet grid after lease expiry with no provider updates.

Run each command again without `TUI_MEMORY_EDIT_LINES` for the mixed fixture.

```sh
TUI_MEMORY_EDIT_LINES=256 TUI_MEMORY_SESSIONS=10 bun tui/opentui/pinnedTranscriptPerf.ts
TUI_MEMORY_EDIT_LINES=256 TUI_PARITY_WORKER=1 TUI_MEMORY_SESSIONS=10 bun tui/opentui/transcriptWindowParitySmoke.tsx
```

### Streaming a cold Scrollback build

The worker and disposable compiler share one page writer. The provider and threading stages still need complete input for tool pairing, tasks and durations. Once the thread is available, standard Scrollback formats rows on demand. It filters and merges subagents before grouping tools, writes batches of 64 groups, and publishes the directory after the last batch. The worker keeps a circular window of the requested groups for immediate delivery, including when storage fails. A single tool or subagent run can exceed a batch in size. Navigation metadata still grows with history length. Lightweight and complete display requests still format full arrays.

Run `bun tui/opentui/transcriptPageBuildPerf.ts` in a fresh process. To compare with an older checkout, copy the same probe into its `tui/opentui` directory. The fixture builds 24,000 synthetic messages, indexes 12,000 groups and delivers 66 source cards for the last 48 groups. It includes input generation and excludes terminal rendering. Three runs per version on macOS arm64 with Bun 1.4.2 gave the following medians.

| Cold build | Before (`fce1e0e0`) | Streaming |
| --- | ---: | ---: |
| Peak RSS | 326.8 MiB | 240.5 MiB |
| Time | 554 ms | 556 ms |

`transcriptPagesSmoke.ts` checks that the first write occurs after 64 of 155 rows, forces a second-write failure and verifies partial cleanup, direct delivery, retry and reuse across the page boundary.

### Keeping page changes local

One immutable Scrollback directory owns the row keys. The renderer shares a typed table of offsets across hydrated ranges. Lookups always compare the original key. After 16 probes a collision goes to an overflow map. Duplicate keys retain first-match cursor behavior, last-match anchors and the original expansion union. If a mounted group has a different key from the directory, that projection falls back to ordinary indexing.

Panes own their measurements. A single Fenwick tree stores row sums and recovers individual heights by subtracting preceding subtrees. Its 4 KiB pages use copy-on-write so the current and next render can receive independent measurements. A page turn copies the page references and revisits the union of the previous and next hydrated ranges. Live appends extend only the end of the tree. Neither operation chains snapshots. A new directory, width or fold policy invalidates reuse. Duplicate keys also force a fresh layout because changing one occurrence can affect another outside the hydrated range.

These boundaries matter when adding a reader feature. Keep navigation metadata in the directory, retain bodies only for the requested range, and keep measurements scoped to the pane. Test history access across an actual page boundary, including promotion to a foreground reader. Ownership of an old range should end when the reader releases it.

| Ten rendered panes, three-run median | Thread documents | Adaptive tiles and shared indexes |
| --- | ---: | ---: |
| RSS including worker | 588.7 MiB | 554.1 MiB |
| Renderer heap | 60.5 MiB | 53.8 MiB |
| Groups delivered per background pane | 120 | 48 |
| Source cards per background pane | 168 | 66 |

The same 480 × 96 synthetic renderer and Bun version were used for both runs. The final RSS range was 537.5–561.9 MiB. Most of the measured difference appeared when the grid tail changed. Smaller differences between individual optimizations varied across runs.

Run `bun tui/opentui/rowHeightIndexPerf.ts` to isolate numeric layout work. For 60,000 rows and 240-row windows moving by 60, the median of three process medians was 241 µs to rebuild, 8 µs to change pages, and 1 µs to append eight rows to a measured prefix. These timings include snapshot isolation and exclude React, worker transport, body formatting and native painting. This fixture compares checksums for the rebuild and page paths. Run `rowHeightIndexSmoke.ts` for exact offset and mutation isolation checks and `scrollbackPositionsSmoke.ts` for directory reuse. Set `TUI_PARITY_GRID=1` when running `transcriptWindowParitySmoke.tsx` to exercise four tiles, including scrolling an unfocused pane from the newest row to the oldest without fetching full source.

`transcriptLayout.ts` owns height estimates, page reuse, the resident window and slide direction. React publishes a page after commit. Native layout supplies measured heights, including an explicit zero margin on the last mounted row. Both slide thresholds are capped at one third of the scrollable distance. Without that cap, an idle tile with four scrollable rows crossed the eight-row top threshold at the bottom and requested 240 cards instead of 48. Run `transcriptLayoutSmoke.ts`, `readerRowMeasurementSmoke.ts` and `readerWindowSmoke.tsx` when changing these rules.

### Rendering a mounted range

The rendering unit is a selectable target. A command and its bounded output preview share one OpenTUI text buffer and keep their tool ID for hit testing. Diffs keep their own preview. The activity log and command and tree previews use the same buffer builder. The buffer and React spans share clipping, padding and style rules in `app/inlineText.tsx`. A plain paragraph goes directly to the text buffer, with the existing token parser for bold and inline code. The Markdown gate still sends links, tables, lists, headings and fences through the rich renderer.

`app/TranscriptTools.tsx` subscribes only the animated row to the spinner clock. The pane paints the active hover target directly and restores its prior background on exit. Run `AV_DIFF_HOVER_SCROLLBACK=1 bun tui/opentui/transcriptWindowDiffSmoke.tsx` for command and diff hover, pointer exit, opening from a preview and folding from the header.

For changes to this boundary, compare the same scene before and after with `viewSpecParitySmoke.tsx`. Check selection and hit testing separately. `toolRowSmoke.tsx` drags across commands in both directions and opens and closes a command in place. `plainMarkdownSmoke.tsx` compares cells against native Markdown.

One synthetic group of 500 shell commands in a 100 × 30 test renderer, medians of three fresh Bun 1.4.2 processes on macOS arm64. Run `TUI_TOOL_ROW_PERF=500 bun tui/opentui/toolRowSmoke.tsx` on each build. The fixture times setup through the first flush, counts renderables and waits 500 ms before sampling memory.

| Measurement | Before buffers (`fce1e0e0`) | Native text buffers |
| --- | ---: | ---: |
| Mounted nodes | 1,506 | 506 |
| First flush | 72 ms | 40 ms |
| Process RSS | 162.5 MiB | 113.9 MiB |
| Heap used | 32.7 MiB | 11.2 MiB |

The separate ten-pane workload measured 554.1 → 545.5 MiB RSS and 53.8 → 55.6 MiB renderer heap after the renderer and streaming changes. This shows no clear process memory improvement in the mixed workload. The three final runs ranged from 532.5 to 561.3 MiB RSS, with no compatibility views created or cold source pages decoded at idle. The stress fixture still mounts one target per command, so a single very large group grows with its tool count. A future change that virtualizes within a group must preserve individual hit targets, cross-row copy and scroll anchoring.

### Storage and attached ingestion measurements

macOS arm64, Bun 1.4.2. Medians of three fresh runs per configuration. These tests isolate different costs and the savings cannot be added together.

| Synthetic workload | Worker or memory only | Default |
| --- | ---: | ---: |
| 60 MiB of page buffers across ten readers, RSS | 78 MiB | 26 MiB |
| Ten attached cold range requests, idle RSS | 498 MiB | 211 MiB |
| Attached test, sampled combined peak RSS | 498 MiB | 477 MiB |
| Attached test, elapsed including two seconds idle | 3.10 s | 3.38 s |

Run `bun tui/opentui/transcriptSourceStoreSmoke.ts` with and without `TUI_SOURCE_STORE_MEMORY_ONLY=1`. It uses 960 distinct 64 KiB buffers and forced collections, verifies page contents and checks that accounting returns to zero after releasing readers. The default kept 2 MiB of compressed payload in memory and spilled 58 MiB.

Run `bun tui/opentui/transcriptCompilerSmoke.ts` with `TUI_MEMORY_MESSAGES=6000`, `TUI_MEMORY_SESSIONS=10` and `AGENT_VIEWER_TUI_INGEST=0` or `1`. A loopback HTTP server in the harness supplies the synthetic responses. The real threading worker holds ten range results. Sample the process and descendants together with `ps` every 75 ms. Peak sampling can miss short spikes. An earlier run before adjusting SQLite spill thresholds measured 476 vs 485 MiB peak, so peak reduction is uncertain. Run without the fixture variables to check cancellation, range equivalence, temporary storage failure and cache hits after compiler exit.

Neither test includes a live provider, terminal rendering or overnight Windows usage.

### Indexed Scrollback measurements

Ten simultaneous Scrollback panes in the 480 × 96 OpenTUI test renderer, 6,014 synthetic messages per session. Each configuration ran in three fresh processes on macOS arm64, Bun 1.4.2. The control uses the previous complete display delivery for the nine background panes. Both configurations keep foreground paging enabled. The table reports medians three seconds after rendering.

| Measurement | Complete display | Indexed ranges | Reduction |
| --- | ---: | ---: | ---: |
| Process RSS, including worker | 733.3 MiB | 582.2 MiB | 20.6% |
| Renderer heap used | 135.4 MiB | 71.6 MiB | 47.1% |

RSS ranged from 725.9 to 744.2 MiB for complete displays and 574.1 to 603.2 MiB for indexed ranges. Each background pane received 168 source cards for 120 of 3,006 grouped rows. Neither configuration decoded any cold foreground pages during layout or idle. These samples measure short idle residency. They do not measure peak ingestion, live providers or overnight Windows memory growth.

Run the comparison from the repository in PowerShell. The control flag is confined to the synthetic fixture.

```powershell
$env:TUI_PARITY_WORKER = "1"
$env:TUI_MEMORY_SESSIONS = "10"
foreach ($control in 1,0,0,1,1,0) {
  $env:TUI_PARITY_FULL_DISPLAY = "$control"
  bun tui/opentui/transcriptWindowParitySmoke.tsx
}
Remove-Item Env:TUI_PARITY_FULL_DISPLAY
```

Run `bun tui/opentui/transcriptPagesSmoke.ts` for page boundaries and metadata parity. With fixture flags unset, `bun tui/opentui/transcriptWindowParitySmoke.tsx` scrolls an unfocused pane to its oldest message, then checks selection, search, focus, floating and full-screen behavior.

### Earlier foreground paging measurements

One fresh process per configuration on macOS arm64 with Bun 1.4.2. Ten visible panes shared one 480 × 96 test renderer. Each session had 6,014 synthetic messages. The control disabled paging in the same build. RSS includes the worker. Heap is the renderer’s reported heap usage.

| View | Paging off RSS | Default RSS | RSS reduction | Renderer heap |
| --- | ---: | ---: | ---: | ---: |
| Scrollback | 867.5 MiB | 737.7 MiB | 15.0% | 281.3 → 134.8 MiB |
| Lightweight Conversation | 783.5 MiB | 508.5 MiB | 35.1% | 276.3 → 53.8 MiB |

Both default runs installed 92 raw, 63 threaded and 63 card pages in the foreground and opened none during initial layout and idle. A separate 24-second Scrollback check recorded one source read and nine display reads. These are short synthetic runs. Neither live providers nor overnight Windows behavior were measured.

In separate two-reader probes with 12,000 messages per reader, the first refresh after 17.5 seconds idle went from 83 to 65 ms. The median of eight alternating unchanged refreshes went from 48 to 35 ms. Each retained its displayed cards. Cold validation still reads the source and can cost more than a warm comparison.

For an eight-hour Windows test, run the following in a fresh PowerShell session from the repository. The fixture logs process RSS, renderer heap, estimated renderer cache size, source page bytes and read counts every minute. It checks pane visibility, listener counts and background reads. It uses the real renderer and worker with synthetic data.

```powershell
$env:TUI_PARITY_WORKER = "1"
$env:TUI_MEMORY_SESSIONS = "10"
$env:TUI_MEMORY_SOAK_MS = "28800000"
$env:TUI_MEMORY_MAX_GROWTH_MIB = "64"
bun tui/opentui/transcriptWindowParitySmoke.tsx | Tee-Object -FilePath "$env:TEMP\agent-viewer-overnight.log"
```

The final `soak-result` compares median RSS across the first five and last five idle samples. Growth above the configured allowance fails the process. The default 64 MiB is a regression threshold for this synthetic fixture, not a runtime limit. Peak RSS is reported separately. Short runs with fewer than ten samples report `insufficient`. A run scheduled for at least ten samples also fails if it cannot collect enough. For a quick harness check set `TUI_MEMORY_SAMPLE_MS=1000` and `TUI_MEMORY_SOAK_MS=20000`. This exercises the check without establishing overnight stability. Run `bun tui/opentui/transcriptSoakSmoke.ts` to exercise transient spikes and sustained growth deterministically.

### Earlier background-only measurements

Medians of three fresh processes per configuration, with ten visible panes in one 480 × 96 terminal and the same view on both sides. The new path uses one full foreground and nine background displays. Samples follow 4.5 seconds of settling after the panes load. RSS includes the worker. The heap column uses the renderer’s `process.memoryUsage().heapUsed` and should not be added to RSS.

| View | Full delivery RSS | Default RSS | Reduction | Renderer heap |
| --- | ---: | ---: | ---: | ---: |
| Scrollback | 935.8 MiB | 843.2 MiB | 9.9% | 278.0 → 159.4 MiB |
| Lightweight Conversation | 911.7 MiB | 637.4 MiB | 30.1% | 274.4 → 77.7 MiB |

The nine Scrollback panes kept all 14,922 packed bodies closed through layout. Collecting the worker’s temporary graphs between large cold builds mattered. Before that change, the same display-only delivery reduced heap use but median process RSS was still 930.9 MiB. The worker now performs a synchronous collection after replying to a rebuilt projection with at least 1,024 source cards. This may delay the next queued read. The renderer does no synchronous collection on this path.

The rendered fixture loads the real app root, the real worker and a synthetic provider. It checks that only the foreground pane requests full history, that indexed Scrollback deliveries cover only the requested tail and that renderer listener counts remain bounded. It uses repetitive messages with 6,014 source messages per session. Results on macOS arm64 with Bun 1.4.2 do not establish overnight behavior on Windows or with live providers.

### Earlier follow-up checks

A single fresh-process pair per view after the live projection and page changes measured 972.0 → 864.5 MiB for Scrollback and 894.4 → 670.9 MiB for lightweight Conversation with ten panes. These pairs compare full delivery against the default delivery in the same build. They do not isolate the effect of live updates.

In a separate synthetic Stream microbenchmark, projecting 80 revisions of a 6,000-message history and querying keys, prompts and tasks took 37 ms for full rebuilds and 4 ms with prefix reuse. This excludes painting, worker reads and provider latency. The correctness check compares built-in views and lightweight grouping against full projection, including duplicate keys, late changes, markers and task state.

A two-reader, 12,000-message-per-reader probe at 17.5 seconds idle showed little RSS change from expiring worker protection. The first refresh of the latest reader took 83 ms versus 31 ms with the previous lease policy. All five unchanged refreshes kept the original cards. Cache eviction makes space reusable inside Bun and does not guarantee a drop in OS-reported RSS.

Run each comparison in a fresh process. The first four commands exercise the native test renderer. The next three isolate transport and omit the app root. The remaining commands check content parity and promotion to foreground search.

```sh
TUI_PARITY_WORKER=1 TUI_MEMORY_SESSIONS=10 AGENT_VIEWER_TUI_PAGED_TRANSCRIPTS=0 bun tui/opentui/transcriptWindowParitySmoke.tsx
TUI_PARITY_WORKER=1 TUI_MEMORY_SESSIONS=10 bun tui/opentui/transcriptWindowParitySmoke.tsx
TUI_PARITY_WORKER=1 TUI_MEMORY_SESSIONS=10 TUI_PARITY_LIGHTWEIGHT=1 AGENT_VIEWER_TUI_PAGED_TRANSCRIPTS=0 bun tui/opentui/transcriptWindowParitySmoke.tsx
TUI_PARITY_WORKER=1 TUI_MEMORY_SESSIONS=10 TUI_PARITY_LIGHTWEIGHT=1 bun tui/opentui/transcriptWindowParitySmoke.tsx
TUI_MEMORY_SESSIONS=10 bun tui/opentui/pinnedTranscriptPerf.ts
PAGE_MODE=display TUI_MEMORY_SESSIONS=10 bun tui/opentui/transcriptPagesSmoke.ts
PAGE_MODE=production TUI_MEMORY_SESSIONS=10 bun tui/opentui/transcriptPagesSmoke.ts
TUI_MEMORY_MESSAGES=750 bun tui/opentui/transcriptPagesSmoke.ts
bun tui/opentui/transcriptWindowParitySmoke.tsx
TUI_PARITY_LIGHTWEIGHT=1 bun tui/opentui/transcriptWindowParitySmoke.tsx
bun tui/opentui/transcriptSourcePagesSmoke.ts
bun tui/opentui/liveProjectionSmoke.ts
bun tui/opentui/rowHeightIndexSmoke.ts
bun tui/opentui/transcriptWorkerLeasesSmoke.ts
TUI_MEMORY_SESSIONS=2 TUI_MEMORY_MESSAGES=12000 TUI_MEMORY_IDLE_MS=17500 bun tui/opentui/pinnedTranscriptPerf.ts
```

## Measurements before integration

The two standalone scripts in `tui/opentui/pagedTranscript{Perf,Probe}.ts` compare two delivery strategies in fresh Bun 1.4.2 processes on macOS arm64. Both run the real threading worker with the same synthetic provider, visibility leases and formatter. Full delivery retains all three arrays. Paged delivery intercepts the same response before cloning, independently serializes raw and display pages in memory with Bun JSC and Zstandard level 1, and delivers the final page and a prompt index. There is no disk copy. The worker still initially builds the complete graph in both cases.

Three runs per mode. Each session has 6,014 messages and 4,134 cards. RSS includes the worker. The first two checkpoints are during sequential opening. The last is 1.5 seconds after opening the tenth session. No benchmark-forced collection.

| Median RSS | Full delivery | Paged delivery |
| --- | ---: | ---: |
| 1 session | 206 MiB | 170 MiB |
| 5 sessions | 421 MiB | 297 MiB |
| 10 sessions | 570 MiB | 332 MiB |

At ten sessions, 238 MiB less RSS (42%). The renderer held 380 cards instead of 41,340 because each final 64-card page contained 38 cards. All compressed pages together used about 20 MiB. Median per-run open medians rose from 117.5 to 127.4 ms. Across 100 deterministic page jumps per run, the median of the three p95 delivery times was 1.88 ms. Median RSS after those jumps was 350 MiB. These are worker round trips, not frame timings.

The fixture contains repeated code and compresses well. This measures a snapshot transport, not the complete application, continuous writes, live providers or overnight Windows usage. It excludes React, native layout, foreground interaction and production prefetch. The prototype keeps all compressed pages for the lifetime of the benchmark and does not implement invalidation. Its numeric IDs are local to a single test run. The JSC codec is strictly process-local.

Run each mode in a fresh process from the repository root.

```sh
PAGE_MODE=full TUI_MEMORY_SESSIONS=10 bun tui/opentui/pagedTranscriptPerf.ts
PAGE_MODE=paged TUI_MEMORY_SESSIONS=10 bun tui/opentui/pagedTranscriptPerf.ts
PAGE_MODE=verify TUI_MEMORY_SESSIONS=1 bun tui/opentui/pagedTranscriptPerf.ts
```

Verification decodes every raw and display page and compares the result to the original worker values before transport. Run it separately from the RSS comparison. The fixture supports balanced density with tools visible, where threaded rows and cards align.

## Production contract

Use one document service in the existing transcript worker across all workspaces. No additional provider process. Scope documents by `sessionIdentityKey`, including provider instance. Include history scope and parser generation. Keep density, tool visibility, grouping and formatter version on derived projections. Width, fold overrides, selection, cursor, follow mode and scroll offset belong to the pane.

| Consumer | Reads | Lifetime |
| --- | --- | --- |
| Sidebar, tabs, badges | Title, activity revision, unread/error state, counts | No body lease |
| Visible reader | Snapshot ID, projection ID, page directory, visible row range | Viewport plus bounded directional overscan |
| Streaming turn | Ordered deltas, stable row IDs, pending tool map | Until persisted acknowledgement or cancellation |
| Search and navigation | Hit IDs, snippets, prompt positions, range summaries | Cancellable query with bounded results |
| Rewind, copy, export, plugins | Explicit source ranges or a streaming iterator | One operation, released on completion |

The smallest useful API is `open(target, view, anchor)`, `readRange(handle, revision, start, end, signal)`, `subscribe(handle, revision)`, `find(handle, query, signal)` and `release(handle)`. Return an initial visible range with the open reply. A change carries its base and next revision, changed row spans, summary changes and any visible replacement rows. Deduplicate concurrent requests by document, projection, revision and page. Cancel a shared job only when its last consumer leaves. Reject late replies after close, reuse or revision changes. A gap requests the current directory and visible range again.

### Separate settled history from live edits

1. On initial load, use the provider SDK. Thread in the worker with full context. Publish the tail or saved anchor first. Encode older pages in yielding batches, allowing visible reads to interrupt. Keep only one large cold build in flight initially. Measure peak RSS during construction as well as after it.
2. Use independently decodable pages, starting with 64 cards and a byte limit. Count large text, images and tool bodies separately. Fetch an oversized body by range or on explicit expansion. Never silently truncate it. Keep the canonical source once. Derived cards and search indexes must be disposable.
3. Append deltas to a small mutable tail. Index tool and task dependencies by stable IDs. A late result can change a much earlier row. Invalidate all affected pages and adjacent group boundaries, including turn durations, task lists and subagent summaries. If dependencies cannot be proven, rebuild the projection before publishing the revision. Do not thread arbitrary pages in isolation.
4. Publish snapshot changes atomically. Anchor scrolling by stable card key and offset. If a row was deleted, choose the nearest surviving neighbor. Only follow the tail when the pane was already following. Keep the old viewport until the replacement arrives.
5. Gated or unchanged polls publish metadata only. Share one provider read across workspaces and view variants. Providers without ranges may still require full transient SDK reads. Keep those temporary graphs out of React.

### Bound memory across the process

Give decoded pages and compressed history separate global byte budgets. Charge shared pages once. Pin only visible ranges and unsettled data. Under pressure, cancel speculative prefetch, evict unleased decoded pages, then discard regenerable derived data and cold compressed pages. If a source cannot be reconstructed exactly, protect it until settled or make the resource limit explicit. Never discard an unsent message or rely on a provider resume for a passive read. Start in memory only. A future disk tier needs an explicit privacy, cleanup and crash-recovery design. The existing search mirror is not a lossless snapshot store.

Maintain page-level row counts, estimated heights, prompt offsets and error markers. Use `RowHeightIndex` over page heights and a local index inside loaded pages. Let `readerWindowStore` drive requested ranges. Correct estimates around the anchor when native measurements arrive. Search settled pages in the worker, stream hits, and merge live matches. Do not expose a synchronous proxy array that can accidentally page in every row through a map or spread.

### Adoption order and gates

1. Keep the display and range reads beside `TranscriptSessionLoader`. Continue checking that the root and loader do not fetch a hidden full copy for a background pane.
2. Move grouping, prompt navigation, search, markers and task summaries to worker queries. Prove equivalence across page boundaries, full output expansion, all densities and tool visibility settings. Test independent positions in two panes sharing one document.
3. Replace raw-array consumers in `app/effects/liveTranscript.ts` and `app/actions/sessionData.ts` with durable-count, settlement and echo-reconciliation queries. Migrate rewind, export and plugin reads before removing full delivery. Preserve identical prompts, mid-history edits, truncation, parser reloads, stale responses and provider-instance isolation.
4. Gate removal of the remaining foreground row arrays on paired real-root measurements at 1, 5 and 10 open sessions, repeated switches, active streams, cold jumps and an overnight Windows run. Record RSS, both heaps, pinned and evictable bytes, structured-clone bytes, page misses, input delay, time to first readable row and scroll-anchor drift. Include long unique output, images and a single enormous tool result. Regressions in correctness, responsiveness or idle growth block foreground migration.

**Ongoing performance rule** — Every feature declares the smallest data it needs, who owns those bytes, how they are shared and when they are released. A per-token or per-frame operation must scale with the changed rows or visible range. Whole-history work belongs in an explicit, cancellable worker operation.
