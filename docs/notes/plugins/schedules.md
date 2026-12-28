# Schedules

## Schedules (`lib/schedules/`, `plugins/schedules`)

Recurring prompts: a trigger (own 5-field cron with time zone, or `every <n><m|h|d>`) and an action
(prompt a session, start a new one, start a playbook run). `agent-viewer schedule list|add|rm|run|pause|resume`,
`/schedule every 1h <prompt>` or `/schedule "0 9 * * 1-5" <prompt>` (targets the typing session), and a list view in both UIs.

- **One process fires, chosen by a lease file** (`schedules.lease.json`, pid + heartbeat, stale after 45s). A
  daemon plus a TUI would otherwise double-fire. An attached TUI never boots the engine; `agent-viewer web` starts it
  from `instrumentation.ts` and the AHP sidecar is spawned with `AGENT_VIEWER_SCHEDULES=0`. `AGENT_VIEWER_SCHEDULES=0`
  turns it off anywhere. `lib/schedules/boot.ts` defers startup so it is never on a boot path.
- **`nextRunAt` advances before the turn starts**, so a crash mid-turn cannot replay it. A run missed by more than two
  ticks follows `catchUp` (`once` fires once, `skip` records a skip); `overlap: skip` records a skipped run when the target
  session has a live turn (`queue` retries each tick). Resuming a paused schedule plans from now, never a catch-up burst.
- **The store is not debounced or cached** (`store.ts`): three processes read and write it, so each operation is a
  read-modify-write on disk, temp-and-rename, 0600. It is *not* `createJsonListStore`, whose debounce and cache would
  make processes disagree.
- **Cron is evaluated on the wall clock in the zone**: a DST gap skips the nonexistent local time and a fall-back
  repeat fires once, at its first occurrence (`scheduleCronSmoke.ts` pins both, plus Sydney).
- **The send path loads only when something fires** (`engine.ts` imports it lazily); browsing never loads it.
- **A plugin may declare `schedules[]`**, which `syncDeclaredSchedules` registers *disabled* and never rewrites once the
  user has touched them; one the plugin stops declaring is removed. A plugin must not start recurring spend by itself.
- Failed runs raise a viewer-attention note on the target session. A `plugin-command` action runs unattended only if it
  is listed in `lib/schedules/pluginCommands.ts` (server work, loaded when it fires); any other records a failed run
  saying so. A corner widget (`plugins/schedules/{tui,web}/widget.tsx`) shows the next enabled run.

`npm run schedules:smoke` (cron, engine incl. a real second process contending for the lease, declared, slash, CLI) and
`tui/opentui/schedulesViewSmoke.tsx`. Not verified live: a real turn fired by the daemon, and mutation checks on the new smokes.
