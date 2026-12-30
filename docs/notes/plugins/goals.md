# Session goals

A goal turns one prompt into a finish line: after every settled turn an
independent, tool-less auditor decides continue / complete / blocked, and a
`continue` decision starts the next turn through the ordinary send path. One
goal per provider + instance + session, stored locally.

- `lib/sessionGoals.ts` — shared shape, key scheme (`[provider, instance, sessionId]`), token counting, continuation prompt, audit schema and parser.
- `lib/sessionGoalStore.ts` — `.brumby-data/session-goals.json`.
- `lib/sessionGoalEngine.ts` — the observer. `ensureSessionGoalEngine()` is armed by the goal route and by the TUI service; on a settle it waits 2s (transcript writes trail the running-entry clear), audits, then sends one continuation and drains the stream so the provider generator runs. Stops on budget, continuation cap, or a non-`continue` decision.
- `app/api/sessions/[sessionId]/goal/route.ts` — GET/POST/PATCH/DELETE.
- Web and OpenTUI: `plugins/goals/{web,tui}/` composer accessories, reached with the `goal` palette command, state owned by the plugin.

The only trigger is `onTurnSettled` in `lib/sessionRuntime.ts`, fired by
`clearRunningSession` after an entry is actually deleted. Keep it that way:
any other hook races a live turn. A user interrupt pauses a live goal in
`interruptViewSession` (covers web and terminal).

Verification: `bun run goals:smoke` (the route) and `tui/opentui/sessionGoalSmoke.tsx`
(pure rules, store round trip, strip and dialog rendering).
