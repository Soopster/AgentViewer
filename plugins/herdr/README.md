# Brumby for Herdr

The companion connects live local and named Herdr TUI sessions to Brumby's transcript reader, Git review, and Coordinator. It supports Herdr 0.9.5 or later on macOS and Linux.

1. Put `node`, `herdr`, `bun`, and `brumby` on the PATH used by Herdr.
2. In Brumby, enable **Herdr** in **Plugins**. Enable **Coordination** and **Git** to use their surfaces.
3. From the Brumby checkout or its installed package, run `herdr plugin link /absolute/path/to/plugins/herdr`.
4. In Herdr's action palette, choose **Brumby**, **Inspect conversation in Brumby**, or **Open team in Brumby**. From Brumby, run **Open Herdr agents**.

An explicit Herdr launch uses Brumby's local daemon so a managed team can keep working after the Brumby pane closes. Open the daemon's Web app to use the same plugin settings and run history. When using a source checkout, keep the same Brumby executable and data directory for the daemon and interactive app. If `brumby` is a wrapper script, set `BRUMBY_HERDR_ROOT` to the installation directory in Herdr’s environment.

Use Herdr's Codex, Claude Code, or OpenCode integration to report native session IDs. Brumby must be able to read the same provider instance. Terminal previews, focus, and worktree review are available independently of transcript matching. Use **Focus in Herdr** to visit the pane and acknowledge its attention state.

**Create team** opens Brumby's workflow form for the pane's Git worktree. It creates a separate Brumby lead and links the team to the source conversation. If launch status is uncertain after a disconnect, keep the workflow form open and retry the same request, or reopen the Herdr view to check for the linked team. A pending reservation prevents duplicate launches.

To remove the Herdr actions, run `herdr plugin unlink brumby.herdr`. Disable **Herdr** from the Brumby plugin manager to remove its Brumby entry points.
