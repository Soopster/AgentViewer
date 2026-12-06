# Agent Viewer for Herdr

The companion connects live local and named Herdr TUI sessions to Agent Viewer's transcript reader, Git review, and Coordinator. It supports Herdr 0.9.5 or later on macOS and Linux.

1. Put `node`, `herdr`, `bun`, and `agent-viewer` on the PATH used by Herdr.
2. In Agent Viewer, enable **Herdr** in **Plugins**. Enable **Coordination** and **Git** to use their surfaces.
3. From the Agent Viewer checkout or its installed package, run `herdr plugin link /absolute/path/to/plugins/herdr`.
4. In Herdr's action palette, choose **Agent Viewer**, **Inspect conversation in Agent Viewer**, or **Open team in Agent Viewer**. From Agent Viewer, run **Open Herdr agents**.

An explicit Herdr launch uses Agent Viewer's local daemon so a managed team can keep working after the viewer pane closes. Open the daemon's Web app to use the same plugin settings and run history. When using a source checkout, keep the same Agent Viewer executable and data directory for the daemon and interactive app. If `agent-viewer` is a wrapper script, set `AGENT_VIEWER_HERDR_ROOT` to the installation directory in Herdr’s environment.

Use Herdr's Codex, Claude Code, or OpenCode integration to report native session IDs. Agent Viewer must be able to read the same provider instance. Terminal previews, focus, and worktree review are available independently of transcript matching. Use **Focus in Herdr** to visit the pane and acknowledge its attention state.

**Create team** opens Agent Viewer's workflow form for the pane's Git worktree. It creates a separate Agent Viewer lead and links the team to the source conversation. If launch status is uncertain after a disconnect, keep the workflow form open and retry the same request, or reopen the Herdr view to check for the linked team. A pending reservation prevents duplicate launches.

To remove the Herdr actions, run `herdr plugin unlink agent-viewer.herdr`. Disable **Herdr** from the Agent Viewer plugin manager to remove its Agent Viewer entry points.
