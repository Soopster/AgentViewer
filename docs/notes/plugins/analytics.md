# Session archive reports

## Session archive reports (`lib/archive/`, plugins `analytics`, `session-export`)

AgentsView's cross-session reports, built here over providers' SDK reads. `scanner.ts` derives one record per session
(`derive.ts`) and re-reads only sessions whose store moved; the file is per user (`~/.brumby/archive/`,
`BRUMBY_ARCHIVE_DIR`), shared by TUI, daemon and CLI, and written locked. Bump `ARCHIVE_VERSION` when a record changes.

- The reports are sections of the Analytics plugin (`plugins/analytics/sections.ts`): surface `analytics` leads with the
  open session, `analytics-reports` (⌃K u) with the dashboard; `s`/`S` step sections in the TUI.
- `reports/` (one module per report, `index.ts` dispatches) is pure: records in, a document of `ArchiveBlock`s and
  `controls` out. A block naming `controls` draws them in its panel; the rest sit in the toolbar. A report's own choice
  travels in `request.options`. Web
  (`components/shell/ArchiveReportView.tsx`), TUI (`lines.ts`), Markdown (`format.ts`: CLI, agent tools) all draw those
  blocks, so a new panel kind needs all three.
- Impure inputs are read by `service.ts` and passed in: git outcomes (`outcomes.ts`, opt-in, spawns per repository) and
  saved insights (`insights.ts`, a model call made only on request, two presses).
- Per-session facts (tool empty/repeat/recovery rates, error sequences, timing) come from `toolStats.ts` at derive time.
- A session's tool-effectiveness review (`insights.ts`, `reviewRows`) keeps only conclusions that cite a call it was shown.
- **Secrets are never stored** (`secrets.ts`: redacted preview and hash). A rule lists the literals its match must hold (`holds`), so most text
  skips most patterns; a new rule needs a literal that is always there, or none. `/api/archive` is POST only, so write scope.
- The TUI scans in a worker (`scanWorker.ts`, also listed in `scripts/prepareDesktopResources.mjs`).
- `brumby report <usage|dashboard|activity|quality|edits|secrets|session|insight|scan|statusline|export>` needs no daemon.
- Not taken from AgentsView: PG/ClickHouse sync and its transcript-file parsers (providers are read only through SDKs).

`bun run archive:smoke`.

## OpenTUI session charts

`Chart.tsx` draws each plot on one OpenTUI frame buffer. A resize clears the buffer, so the size keys the
renderable and the layout effect paints the replacement. Token columns take the peak within each message
range. Timeline columns instead sum timestamped messages and output tokens in the same time buckets.
The arrow keys and mouse move one cursor shared by both plots. `analyticsChartsSmoke.tsx` checks the
readouts, zero and fractional bars, and navigation in a dock and a popover.
