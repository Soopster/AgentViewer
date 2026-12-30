# Spec Kit

## Spec Kit (`lib/specKit/`, `plugins/spec-kit`)

GitHub's spec-kit (MIT) run natively. Its 9 commands and 5 templates are vendored under `plugins/spec-kit/vendor` by
`scripts/vendorSpecKit.mjs <clone>` and **never edited**; harness differences live in `adapter.md`. No `specify` CLI, Python or shell
scripts: `lib/specKit/project.ts` does what the scripts did, on the same `.specify/` and `specs/NNN-name/` layout. Not applied: presets,
extension templates, workflow YAML.

- **`/speckit` is a prompt command.** `beforeTurn` does the stage's file work, blocks on an unmet prerequisite, and patches in the
  context block **and `cwd`**: a plugin follow-up carries no directory.
- **The pipeline is judged from files on disk, never the reply** (`pipeline.ts`). It is found by the id inside the context block, recorded
  before the follow-up is sent, and an implement turn that ticks no task pauses it.
- **Writes are sha-guarded and realpath-confined** (`edit.ts`) to `specs/`, `.specify/memory` and `.specify/templates`; a conflict keeps the draft.
- **A team run has one writer of `tasks.md`**: the final lead task (`team.ts`).
- The transcript card (`lib/specKit/block.ts`) is declared by the manifest and also registered in `threadingWorker.ts`, which holds no catalog.

`bun run spec-kit:smoke`. Not verified live: a real provider following `/speckit`, and a launched team.
