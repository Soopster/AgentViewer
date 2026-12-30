# Testing

A test here is a **smoke**: a program that throws, or ends with another code than 0, when something is wrong. There is no framework. The runner (`scripts/smokes.ts`) finds
every `*Smoke.ts`, `.tsx` and `.mjs` in `scripts`, `tui`, `lib` and `plugins` by its name.

| Command | Runs | When |
|---|---|---|
| `bun run verify` | types (web and terminal), lint, unused code and format at once, then `smokes:changed` | after every change |
| `bun run smokes:changed` | the 40 nearest quick smokes that import a file you changed, however far down | the same, without the checks |
| `bun run smokes <text>` | those with that in their path | while working on one area |
| `bun run smokes` | every quick one, ~2 minutes | a change that touches everything; otherwise CI does it |
| `bun run smokes:slow` | those over ten seconds | the same |

Options: `--since main` (a whole branch), `--nearest 100`, `--jobs 4`, `--shard 2/3`, `--list`.

- **How a change finds its smokes** (`scripts/smokeImports.ts`): it reads the paths written in every source file, so a worker started by path counts as well as an import. It takes ~0.13s. A smoke that builds the path out of pieces is not found. `lib/types.ts` reaches 700 of 827, which is why only the nearest run.
- **`scripts/smokes.json` holds only exceptions**: `slow`, `alone` (disturbed by others beside it) and `elsewhere`, by reason. Leaving a smoke out of all three is right for most.
- **What a smoke may rely on**: the repository and Bun. Give it a temporary folder and its own `HOME` where it reads one; use `process.execPath`, never `node` or a CLI from your `PATH`; let it end by itself. It runs beside others, so take port 0 and no fixed file name.
- **Never pin a hash of a whole output.** Four did, to prove a refactor had changed nothing. They failed at the next intended change and could not say what differed. Assert what a reader must find.
- **CI** (`.github/workflows/smokes.yml`) runs both bundles on every push, in parts. Those in `elsewhere` run only by hand, apart from the browser ones in `regression`. Before the runner, CI ran 39 of 827 files, and 86 were in no script at all: five of those had been failing unseen.
- To see what CI sees, run it with an empty `HOME`: `HOME=$(mktemp -d) bun run smokes`.
