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
| `bun run break <file>` | would a test notice a mistake here? Makes small ones in copies of the repository, runs the 6 nearest quick smokes on each and lists those nothing noticed; ~20s for 24 | after writing tests for something that must not break |
| `bun run smokes:browser` | the web app in Chrome, on a server it starts with an empty home; needs `bun run build` first | a change to the page, a route or the build |

Options: `--since main` (a whole branch), `--nearest 100`, `--jobs 4`, `--shard 2/3`, `--list`.

- **How a change finds its smokes** (`scripts/smokeImports.ts`): it reads the paths written in every source file, so a worker started by path counts as well as an import. It takes ~0.13s. A smoke that builds the path out of pieces is not found. `lib/types.ts` reaches 700 of 827, which is why only the nearest run.
- **`scripts/smokes.json` holds only exceptions**: `slow`, `alone` (disturbed by others beside it), `browser` and `elsewhere`, by reason. Leaving a smoke out of all three is right for most.
- **What a smoke may rely on**: the repository and Bun. Give it a temporary folder and its own `HOME` where it reads one; use `process.execPath`, never `node` or a CLI from your `PATH`; let it end by itself. It runs beside others, so take port 0 and no fixed file name.
- **Never pin a hash of a whole output.** Four did, to prove a refactor had changed nothing. They failed at the next intended change and could not say what differed. Assert what a reader must find.
- **CI** (`.github/workflows/smokes.yml`) runs both bundles on every push, in parts. Those in `elsewhere` run only by hand. Before the runner, CI ran 39 of 827 files, and 86 were in no script at all: five of those had been failing unseen.
- To see what CI sees, run it with an empty `HOME`: `HOME=$(mktemp -d) bun run smokes`.

## Which kind of test

- **An ordinary smoke** for one behaviour, and with every fix.
- **A property** (`*PropertiesSmoke.ts`, `rule()` in `scripts/properties.ts`, fast-check) for a function whose rule can be said for any input: "a row is exactly as wide as asked", "nothing added is lost in a merge". A failure prints the smallest input it could find; keep that one as an ordinary case too when it says something. The inputs are the same at every run; `PROPERTY_SEED=2 PROPERTY_RUNS=5000 bun <file>` tries others. Build inputs the app can reach: two of the first failures were states it never makes.
- **A model** where a sequence matters (`scripts/coordRulesPropertiesSmoke.ts`): a few lines that say what the Coordinator's board should do, driven beside the real one with random steps. Every step must be taken or refused by both.
- **Every order** where processes race (`scripts/fileLockModelSmoke.ts`): it walks all situations that the steps of the lock can reach, so it is a proof within the limits written at its top, not a sample. To be checked this way the code hands out its steps one at a time (a generator), and the app runs the same steps.
- **A browser smoke** for what only a page shows. Answer the routes you do not care about with 404, not `{}`: the app keeps its defaults without an answer, and a wrong one emptied the sidebar.

Found by the first of these, December 2026: two agents could lock the same file (`src/foo*` and `src/foobar.ts`, `src/` and `src/a.ts`); a file lock was taken from a living holder after three seconds, and two processes could both clear a dead one; an accent written after its letter, as in macOS file names, made a row one column short.

`bun run break` lists some mistakes that change nothing a reader could see (`<` for `<=` where both give the same answer). Read each; do not chase all of them.
