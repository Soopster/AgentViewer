# OpenTUI performance pass, 13 December 2026

The Sessions rail uses the variable-height virtual list above 160 entries.
The full entry order still drives navigation. A reveal by index can reach
unmounted rows. Smaller lists retain the existing element cache.

The shared formatter copies only paths to embedded image data, reuses parsed
timestamps and avoids extra line arrays for ordinary blocks. The reader builds
its height index without two intermediate arrays. Live task overlays reuse
the filtered history while the live IDs stay the same. Application activity
updates reuse session descriptions when only focus or selection changes.

## Measurements

Bun 1.4.2, shipped React configuration, 140 × 44 test renderer, 2,000 sessions,
10,000 messages per prepared transcript. The benchmark mounts the actual app
with synthetic sessions and events. It excludes provider latency and physical
terminal I/O. CPU is process user plus system time during the interaction.
Heap is JavaScript heap after forced GC. RSS includes native and allocator memory.

| Workflow | Steps | CPU ms before → after | Frame p95 ms before → after | Heap MB before → after | RSS MB before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sidebar | 24 | 699 → 624 | 3.88 → 2.20 | 148 → 101 | 699 → 552 |
| Cached tabs | 24 | 1630 → 1482 | 40.79 → 31.27 | 159 → 105 | 648 → 542 |
| Composer | 24 | 181 → 86 | 3.91 → 1.45 | 144 → 95 | 509 → 371 |
| Split reader | 48 | 274 → 215 | 3.10 → 1.81 | 156 → 104 | 580 → 434 |
| Live | 48 | 1727 → 1673 | 2.23 → 4.46 | 164 → 113 | 790 → 581 |
| Paused live | 48 | 1694 → 1685 | 10.61 → 10.78 | 164 → 112 | 762 → 589 |
| Idle | 2.2 s plus settle | 37 → 23 | No frames | 141 → 94 | 523 → 375 |

These are individual paired runs against 20b43de2. The rail mounted 62–63
rows instead of 2,001–2,002. Memory reductions were consistent. Timing varied,
especially during streaming. In shorter 24-step runs, split CPU rose from
138 to 209 ms and live CPU from 910 to 919 ms. Live frame p95 fell from
12.21 to 1.52 ms in that shorter run. Streaming and split CPU gains remain
uncertain. Cached tab switches still occasionally exceeded a 16.7 ms frame.

The separate 24-run transcript benchmark (10,000 messages and one extra pane)
measured median formatting at 44.53 → 38.44 ms and median peak heap-used
delta at 15.94 → 13.88 MB. Full cards matched the original formatter for
realistic and trivial 10,000-message inputs in all three densities.

## Reproduction

Run each scenario in a fresh process. Omit the preload for React development
profiling. Production React omits Profiler callbacks, so its render and commit
summaries are null. Use the same benchmark script for both revisions.

```sh
for scenario in sidebar tabs composer split live paused-live idle; do
  case "$scenario" in
    split|live|paused-live) steps=48 ;;
    *) steps=24 ;;
  esac
  WORKFLOW_STEPS=$steps WORKFLOW_SCENARIO=$scenario WORKFLOW_SESSIONS=2000 \
    bun --preload ./tui/opentui/reactProduction.ts tui/opentui/sessionWorkflowPerf.tsx
done
TUI_PERF_RUNS=24 bun --expose-gc tui/opentui/transcriptPerf.tsx --scenario=10000,1
bun tui/opentui/virtualSidebarSmoke.tsx
bun tui/opentui/readerWorkloadPerf.ts
bun tui/opentui/formatCompactionSmoke.ts
```
