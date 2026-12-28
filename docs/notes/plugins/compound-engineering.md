# Compound Engineering

## Compound Engineering (`lib/compound/`, `plugins/compound-engineering`)

EveryInc/compound-engineering-plugin (MIT) run natively. 21 skills are vendored under
`plugins/compound-engineering/vendor` by `scripts/vendorCompoundEngineering.mjs <clone>`, **without their `scripts/`
directories**, and never edited; harness differences live in `adapter.md`. No Python, shell or bun CLI from upstream.

- **Four helpers are ported** (`docClaims.ts`, `reviewScope.ts`, `findings.ts`, `frontmatterIssues`), run as
  `agent-viewer ce <verb>` with upstream's arguments, output and exit codes (82/82 identical to the Python at vendoring;
  re-compare after a re-vendor). Everything else script-bound is stated unavailable in the adapter.
- **`/ce` is a prompt command.** `beforeTurn` patches in the context block and `cwd`, or blocks.
- **The pipeline (brainstorm → plan → work → review → compound) is judged from disk, never the reply**
  (`pipeline.ts`): a new unified plan, a plan with `U` units, a changed worktree tree, the review's JSON written to a
  host-named file (one fix round, then a gate). Gates follow brainstorm and plan. `ce-work` commits locally; no stage
  pushes or opens a PR.
- **`docs_root` is validated and never silently replaced.** Reads and sha-guarded writes are realpath-confined to it and
  STRATEGY.md, CONCEPTS.md, CODING_STANDARDS.md (`lib/skillPacks/artifacts.ts`, shared with Spec Kit).
- The transcript card (`lib/compound/block.ts`) is declared by the manifest and registered in `threadingWorker.ts`.

`npm run compound:smoke`.
