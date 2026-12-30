# Search index

## Persistent search index

`lib/sessionPersistence.ts` mirrors session metadata + messages into a SQLite database at `.brumby-data/session-index/index.sqlite`. The file is large (~1570 lines) and load-bearing — it backs `/api/session-index/{search,rebuild,stats}` and the in-app session search UI. Key entry points: `syncPersistedSessions`, `syncPersistedSessionMessages`, `searchPersistedSessions`, `readPersistedIndexStats`, `removePersistedSession`, `clearPersistedSessionIndex`.

**`node:sqlite` import quirk** (load-bearing — see commit `5099252`): `node:sqlite` cannot be statically imported because Turbopack/Next bundling rewrites it and breaks the runtime. Use the existing `(0, eval)('import("node:sqlite")')` indirection inside `openDatabase()` to bypass the bundler — do not "clean up" this eval.

**A column that references another table needs an index of its own.** Deleting a row looks for what refers to it, and `file_edits.message_key` had none, so
replacing a session's rows read all of `file_edits` once per message: 1,066ms for a session of 4,318, now 15ms. `sessionIndexQueriesSmoke.ts` asks for one on
every such column. A script that reads sessions from this checkout writes to the real index: set `BRUMBY_DISABLE_SESSION_INDEX=1`.
