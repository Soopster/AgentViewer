# Paged transcripts for OpenTUI

**First implementation, opt-in** — Make a transcript a shared, revisioned document. Each pane holds a cursor, a small navigation index and the pages it can draw. Opening a workspace must never require keeping its entire history decoded.

## Why change the boundary

At `59c91c05`, the renderer already virtualizes mounted cards. But `readTuiSessionDetailAsync` still returns raw messages, threaded messages and formatted cards for the whole session. `TranscriptSessionLoader` protects the data for visible readers from eviction. `SplitTranscriptPane` shapes a whole projection before slicing a window. A separate worker copy can now be evicted, but the renderer still has an unavoidable per-session cost.

The key change is to move the **window boundary ahead of worker delivery**. An open pane leases a range. An open tab needs only a bookmark and a subscription to small activity updates. The same document can serve two panes at different scroll positions and densities.

## Try the split reader

In PowerShell, start the TUI from the checkout.

```powershell
$env:AGENT_VIEWER_TUI_PAGED_TRANSCRIPTS = "1"
npm run tui
```

Choose Conversation in the view menu (`v`) and enable lightweight windows with Tab if needed. Open several tiled sessions and leave them following the tail. Unset the variable and restart to disable paging. No changes to the persisted transcript format are required.

The first implementation serves settled, unfocused, unselected lightweight splits with a known revision and the ordinary stream grouping rules. The worker builds a directory of grouped rows and sends the source cards for the last 80 display rows. A group can include many cards. Activity and error fingerprints cover the whole document. The renderer keeps the old range during promotion. Selection, focus, live activity, scrolling into history, search, previously expanded history windows and specialized tool previews use the existing full reader. Codec and worker errors also fall back to that reader.

`transcriptPages.ts` holds disposable display projections in the existing threading worker. Each page contains up to 64 projected rows with deferred tool inputs where needed. The cache allows 32 projections and 32 MiB of compressed pages plus estimated per-page overhead across workspaces. Oversized projections bypass admission. This limit excludes transient SDK reads, formatter allocations, unusually large groups, the full reader's caches and native allocations. Source data is read through the provider facade and released after the build. Pages stay in memory only. Concurrent equal range requests share a flight. Closing the final reader cancels queued work and stops encoding at a yield point. A provider call already in progress may finish.

### Integrated transport measurements

Three paired fresh-process runs on macOS arm64 with Bun 1.4.2, 6,014 synthetic messages per session. RSS includes the worker. The full side uses the pinned loader benchmark. The range side uses the production worker and client directly and holds one lightweight tail per session. These isolate the transport cost. An actual workspace still has at least one full foreground session.

| Median RSS | Full | Range |
| --- | ---: | ---: |
| First open | 219.9 MiB | 154.4 MiB |
| Fifth open | 411.6 MiB | 263.9 MiB |
| Tenth open | 554.4 MiB | 324.5 MiB |
| After 1.5 s idle | 554.4 MiB | 324.5 MiB |

Idle RSS fell by 229.9 MiB (41%). The ten ranges held 1,100 source cards for 800 display rows. This fixture has repetitive output. These numbers exclude the native renderer, live providers and overnight Windows behavior.

```sh
TUI_MEMORY_SESSIONS=10 bun tui/opentui/pinnedTranscriptPerf.ts
PAGE_MODE=production TUI_MEMORY_SESSIONS=10 bun tui/opentui/transcriptPagesSmoke.ts
TUI_MEMORY_MESSAGES=750 bun tui/opentui/transcriptPagesSmoke.ts
AGENT_VIEWER_TUI_PAGED_TRANSCRIPTS=1 bun tui/opentui/transcriptWindowParitySmoke.tsx
```

The third command compares projected ranges with full deliveries in each density and tool visibility mode. The fourth runs a rendered two-pane fixture with instrumented reads. It checks that the background pane requests only a range, then promotes it and searches across all 160 rows.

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

1. Add the range contract beside `TranscriptSessionLoader`. Shadow-check one read-only split pane against the full reader in tests. In the measured path, ensure the root and loader do not fetch a hidden full copy for that pane. First ship behind an opt-in switch.
2. Move grouping, prompt navigation, search, markers and task summaries to worker queries. Prove equivalence across page boundaries, full output expansion, all densities and tool visibility settings. Test independent positions in two panes sharing one document.
3. Replace raw-array consumers in `app/effects/liveTranscript.ts` and `app/actions/sessionData.ts` with durable-count, settlement and echo-reconciliation queries. Migrate rewind, export and plugin reads before removing full delivery. Preserve identical prompts, mid-history edits, truncation, parser reloads, stale responses and provider-instance isolation.
4. Gate rollout on paired real-root measurements at 1, 5 and 10 open sessions, repeated switches, active streams, cold jumps and an overnight Windows run. Record RSS, both heaps, pinned and evictable bytes, structured-clone bytes, page misses, input delay, time to first readable row and scroll-anchor drift. Include long unique output, images and a single enormous tool result. Regressions in correctness, responsiveness or idle growth block default enablement.

**Ongoing performance rule** — Every feature declares the smallest data it needs, who owns those bytes, how they are shared and when they are released. A per-token or per-frame operation must scale with the changed rows or visible range. Whole-history work belongs in an explicit, cancellable worker operation.
