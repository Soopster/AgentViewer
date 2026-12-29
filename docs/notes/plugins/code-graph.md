# Code Graph

## Code Graph (`lib/codeGraph/`, `plugins/code-graph`)

A native, local graph of a checkout's symbols and who calls whom (tree-sitter into SQLite, FTS5 with a LIKE fallback), modelled on
colbymchenry/codegraph, so an agent answers structural questions in one call instead of grepping and reading. TypeScript/TSX/JavaScript,
C#, Python, Go and Rust; grammar wasm is the vendored `tui/tree-sitter-assets/`. One database per checkout under
`.brumby-data/code-graph/<sha256(root)>.sqlite` (`BRUMBY_CODE_GRAPH_DIR` overrides); a schema-version mismatch drops the cache.

- **Unknown is not clean.** A file that failed to parse, hit syntax errors or was over `MAX_FILE_BYTES` is listed by status, and every
  caller/impact result says callers inside such files are unknown, not absent.
- **Scope first, name last.** `resolve.ts` resolves a reference through its own container, inherited bases, `Type.x`, imports and (C#)
  namespaces/`using`; only then by name. A name-only edge is `heuristic`, shown `~`, and `impact` reports how many hops were heuristic.
  **Name matches never cross a language family** (`familyOf`): a Rust `elsewhere()` is not a TypeScript one.
  Python, Go and Rust have no import graph yet, so they lean on receiver/container resolution and show more `~` links. A receiver
  (`self`, a Go receiver variable) is emitted as an empty qualifier so it means "my own members".
- **C# is resolved by namespace, not path.** A partial type is one qualified name across files and a reference to it is one edge; overloads
  are narrowed by arity; a base that resolves to an interface becomes `implements`.
- **Sync is incremental and resumable.** `git ls-files`, size+mtime then sha1, parse+store in batches of 40 (memory), re-resolution of refs in
  changed files, refs naming changed symbols (including import aliases) and files whose imports moved. A `resolved` meta marker lets a sync that
  died between storing and resolving recover. Prepared statements are cached (`stmt()`): uncached, a cold index of this repo peaked ~1.4GB, now ~650MB.
  `Object.hasOwn` guards import-name lookups: a call named `constructor` must not find `Object.prototype`.
- **Reading and parsing are not the app's** (`plugin-architecture.md`). Views read through `pluginService('codeGraph')`; the TUI's syncs run in
  `lib/codeGraph/indexWorker.ts` (`tui/opentui/shell/codeGraphWorkerClient.ts`), terminated after each sync so the parse memory returns. Agent tool calls still sync on the calling thread when the index is older than
  `SYNC_STALE_MS`; a cold first index there is not off-thread.
- **Tool results are size-bounded** (`TOOL_RESULT_MAX_CHARS`, the `explore` budget) and say what they omitted. Same-named symbols in different files
  are returned as a question, never resolved by picking one (`src/a.ts#name` selects).
- **Agents reach it three ways**: plugin MCP tools (`code_graph_*`, `inAppTools` for in-app Claude), a once-per-session `<brumby_code_graph>`
  note from `beforeTurn` (only in an indexed repo, only for a structural-looking message, never for slash commands), and `brumby graph`.
- **Hot spots join provenance** (`provenanceJoin.ts`): the share of a symbol's lines an agent wrote, from `blameFileProvenance`; `null` renders `?`, never 0%.
  Provenance reads the working tree, so a symbol edited since its sync is attributed by its old range.
- `web-tree-sitter` is a direct dependency and a `serverExternalPackages` entry (it loads wasm by path).

- **Views lead with what to trust and where to look** (`Overview`, `Hot spots`, `Search`). Hot spots **leave test code out by default** (`isTestPath`,
  both as the symbol and as its callers; `t` / a checkbox includes it) — a helper every smoke calls (`testRender`, 222 users) is not the product's hot
  spot — and say how many *files* use a symbol, which separates a shared utility from one used heavily in a single file. Search lists product code
  before tests. Reports are structured text both UIs colour: a symbol opens as name, location, usage line, source; impact is grouped by file with tests
  summarised, not 200 flat rows.
- **Graphify-inspired, local and model-free** (`lib/codeGraph/subsystems.ts`): `code_graph_subsystems` (label-propagation communities over
  scope-resolved file links, fixed order so the same index gives the same answer; fragments under 3 files fold into their strongest neighbour; core
  symbols from hot spots), `code_graph_path` (shortest chain between two symbols, scope-resolved links tried first, weakest link reported) and
  `code_graph_changes` (the current `git diff`'s innermost touched symbols, what they reach at 2 hops by scope-resolved links only, and which test files
  reach them; the ref is validated, never a flag). Not taken from Graphify: LLM labels, document/PDF/audio nodes, hooks that deny Read/Grep.

`npm run codegraph:smoke` (a real git repo in six languages and a real SQLite index; three mutations verified: alias re-resolution, the explore budget,
overload arity, plus the language-family filter), `scripts/codeGraphToolsSmoke.ts` and `tui/opentui/codeGraphViewSmoke.tsx`. Checked live on this repo
(3.8k files, 18s cold, ~150ms idle). Not verified: a real Claude/Codex turn using the tools, C# on a large real project, the Web view in a browser, and
the provenance join against a populated index.
