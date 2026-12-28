# Projects

## Projects (`lib/projects/`, `plugins/projects`)

A local, five-provider version of Claude Projects: one coordinator conversation hands work to threads, each a full session
in its own worktree. See `docs/projects.md`. It does not sync with claude.ai.

- **The project record is the work queue.** Every surface (views, `agent-viewer project`, agent tools) only edits
  `~/.agent-viewer/projects/<id>/project.json` through `applyProject`. `runProjectsTick` (`host.ts`) claims work under the
  file lock. The process that ran a session last keeps it (`turn.hostPid`), because the running registry is process-local.
  A dead host's turn reads as interrupted and is never replayed. `agent-viewer projects` is the older project map, not this.
- **Turns must send `manualPermissions`** (Claude, Copilot). Without it every tool call is allowed unasked and no plugin
  `permission` hook runs, so nothing reached "Waiting on you" and the coordinator's edit denial was dead. The fake runner
  cannot see that; the smoke pins the flag. Only the project's own tools, and a shell command that is exactly one call for
  the caller's own session (`isProjectCommand`), are allowed without asking.
- **Other plugins patch the message first.** Match our tag with its trailing space (`agent_viewer_project_memory` shares the
  prefix) and the reports wake with `startsWith`; both failed silently.
- **The end of a turn is recorded once, for that turn**: the runner's fallback checks `turn.at`, or it ends the next turn.
- Reports settle 2.5s, wake the coordinator once, and stop after 20 wakes without a person.
- **A turn can end with work still running** (a Claude background command). The CLI then starts another turn that no
  registry entry shows, so `followBackground` reads the provider's Stop observation: the thread stays Working, its report
  has `holdUntil` (5 min), and the later reply replaces it. Before this, the coordinator was woken by "I'll report when it finishes".
- **A plugin added while a dev server runs needs a new behavior host.** The host lives on `globalThis` through reloads; it is
  rebuilt when the bundled manifests differ. A stale one gave a coordinator no briefing, no reports and "no tool projects_…".
- **The setup command is a person's to set** (`setupCommand`; `update_project` ignores it). It runs in the new worktree before
  a session exists, so stopping it goes through `setups` in `host.ts`. A failed one keeps the worktree (`unprepared`) for the next try.
- **`add_repository` is approved unasked only for the project's own repositories** (`plugins/projects/server.ts` reads the tool's
  input or the command's words). Such worktrees are in `thread.added`, are cleaned up with the thread, and reach Claude as `additionalDirectories`.
- A failure that means a full conversation restarts the thread once (`renewed`, cleared by a turn that ends well).
- Restarting a thread keeps its worktree, `previous` (read once as a handover) and `replaced` (still counted in Usage).
- Schedules are held by id, with no `source`: `syncDeclaredSchedules` deletes sources no manifest declares.

`npm run projects:smoke` (real repository, a fake runner, three competing processes; its guards were checked by mutation) and
`npm run projects:live [claude|codex]` (real agents). Not verified: landing a real pull request, a real usage-limit reset.
