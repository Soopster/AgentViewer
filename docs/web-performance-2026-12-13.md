# Web performance pass, 13 December 2026

## Browser results

Headless Chromium, localhost production Next.js, 1440 × 1000, synthetic APIs,
2,000 Codex sessions and 2,000 messages. Each view received 24 wheel inputs.
The table reports the mean of two fresh browser runs per build for text,
and one additional run per build for mixed text, Markdown and tool output.
The baseline used the web sources at 20b43de2. Both builds used the updated
benchmark instrumentation.

| View | Text task ms before → after | Mixed task ms before → after |
| --- | ---: | ---: |
| Stream | 575 → 253 | 447 → 353 |
| Agents | 260 → 187 | 372 → 335 |
| Conversation | 291 → 240 | 328 → 308 |
| Full | 287 → 240 | 340 → 311 |

Task time is the Chrome DevTools Protocol TaskDuration delta for the page's
main thread over the wheel sequence. It includes scripting, layout and paint.
It excludes backend CPU and does not directly measure input latency. Frame
interval p95 stayed around 17 ms. No sampled moving frames were empty.

In the text fixture, switching into Stream averaged 357 → 218 ms including
menu interaction and two animation frames. The history rail mounted 1,060 →
119 buttons. Forced-GC snapshots after scrolling Stream showed 4,467 → 2,585
DOM nodes and 23.59 → 20.93 MB JS heap. Across 12 alternating session switches
in Full, the mean of each run's median retained heap was 24.62 → 23.92 MB.

The sample is small. Initial transcript open varied from 166–236 ms before
to 191 ms after in the text runs. Mixed open took 176 → 226 ms in one pair.
These measurements do not establish a startup improvement or predict provider
latency. The browser fixtures use synthetic API responses.

## Implementation and checks

- The Stream rail samples across history, preferring user prompts in each
  interval. The first and last rows, current reading position and keyboard
  focus stay available within 120 buttons. Arrow keys step through individual
  messages, Home and End reach the edges, and Enter jumps. Only mounted ticks
  need previews. The reading position still uses the full layout.
- Reuse raw height estimates per immutable row, density and view. Reapply
  calibration for each layout. Resize passes reuse the key index. A filtered,
  grouped or replaced timeline builds only its own layout.
- Index persisted rows lazily when reasoning or Codex tools can replace them.
  The 10,000-row warmed replacement helper measured 0.595 → 0.005 ms median
  over 40 updates. This excludes rendering and the initial index construction.
- Session batches reuse geometry across selection changes and slice only
  mounted batches. Project grouping skips the parent lookup for lists without
  children. The 5,000-session sidebar browser check covered project and time
  jumps, selection, search and command palette navigation.

## Reproduce

Use a local production server on port 3107. Set PLAYWRIGHT_CHROMIUM_EXECUTABLE
if the installed Chromium is outside Playwright's default location.

```sh
NODE_OPTIONS=--max-old-space-size=6144 npm run build
node_modules/.bin/next start -H 127.0.0.1 -p 3107
```

In a second terminal run the following commands. Run the first command twice
per revision for the text comparison. The keyboard check requires the new rail.

```sh
WEB_PERF_ROWS=2000 WEB_PERF_MESSAGES=2000 WEB_PERF_MEMORY=1 node scripts/webBrowserPerf.mjs
WEB_PERF_ROWS=2000 WEB_PERF_MESSAGES=2000 WEB_PERF_CONTENT=mixed node scripts/webBrowserPerf.mjs
WEB_PERF_ROWS=2000 WEB_PERF_MESSAGES=2000 WEB_PERF_HISTORY=1 node scripts/webBrowserPerf.mjs
WEB_PERF_ROWS=5000 WEB_PERF_MESSAGES=2000 WEB_PERF_SIDEBAR=1 node scripts/webBrowserPerf.mjs
node scripts/webTranscriptDataBrowserSmoke.mjs
node scripts/checkTimelineVirtualizer.mjs
bun scripts/webLiveTimelinePerf.ts
bun scripts/webSessionListPerf.ts
bun scripts/webStreamHistoryPerf.ts
bun scripts/webTranscriptDeltaPerf.ts
```
