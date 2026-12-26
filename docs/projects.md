# Projects

A project is one ongoing conversation with a coordinator that hands work to **threads**. Each thread is a full session with its own worktree and branch, on any provider, and reports back when its turn ends. The idea comes from [Claude Projects](https://code.claude.com/docs/en/claude-projects). This version runs on your machine and does not sync with claude.ai.

Open it with **Projects** in the command palette (Web and TUI), or type `/project <message>` in any chat.

## The panel

The conversation with the coordinator is always in view. Beside it are the threads, and the project's context, schedules, usage and settings. Opening a thread shows its conversation in that side, with its own reply box; its session opens in the normal transcript too. When the panel is narrow, the two take turns.

A new project offers four ways to begin: pick up a recent session, add a repository, make a plan, or schedule something. When the coordinator starts or messages a thread, or updates the project's memory, the conversation shows it as a line you can open. Approvals and questions are answered in the panel, in the terminal, on the Web, or with `agent-viewer project answer`.

On a wide screen the side can be put away (`z` in the terminal, the button beside Close on the Web, which shows a dot while a thread waits on you). A paused or archived project shows a Resume button where its message box was.

In the terminal, `n` starts a project: name it, then set its goal, files, repositories or coordinator from the menu, or create it straight away. `m` writes, `tab` moves between the two sides, `1`-`5` pick a tab, `p` picks a project and `?` lists every key.

Threads are grouped by what they need:

| Group | A thread is here when |
|---|---|
| Waiting on you | it needs an approval or answer, its last turn failed or was interrupted, or its reply ended with a question |
| Ready for review | its pull request is open |
| Working | its turn is running or about to start, or it left a command running in the background |
| Landing | its pull request is queued to merge, or approved with auto-merge on |
| Idle | none of the others |
| Resolved | you resolved it, its pull request merged, or nothing happened for 7 days |

Reports wake the coordinator when it is free. When a turn ends with a background command or subagent still running, its report waits for the result, for up to 5 minutes (Claude and Copilot, which say so). After 20 turns without a message from you it stops waking itself and tells you.

## What runs, and where

Agent Viewer must be running (TUI, `agent-viewer web`, or the daemon). If the process running a thread exits, the thread shows as interrupted; send it a message to go on. A thread whose conversation no longer fits its model goes on by itself, once, in a new session in the same folder, told how the last one ended. You can do the same to one that is stuck (`R` twice, or its menu). The coordinator can be restarted the same way. Pausing stops running turns and turns off the project's schedules. Resuming restores the ones it turned off.

The coordinator does not edit files. That is enforced when its provider asks permission; a mode that never asks is held only by its instructions. New Claude threads use Auto permissions: a classifier approves, and asks you when it is unsure. Change it in Settings, or for one thread.

## Repositories and setup

A thread starts in its own worktree of one of the project's repositories. A worktree holds only what is committed, so `node_modules`, `.env` and the like are missing. **Settings → Setup command** runs in each new worktree before its thread starts:

```bash
npm ci && cp "$AGENT_VIEWER_REPOSITORY/.env" .
```

`$AGENT_VIEWER_REPOSITORY` is your own checkout. If the command fails or takes over 15 minutes, the thread does not start and shows what the command printed; message the thread to try again. Stopping the thread stops the command. Only you can set it: the agents have no tool for it. A change reaches new threads.

A thread whose task turns out to need another repository can add it, for itself only, with its own worktree and branch. One of the project's repositories needs no approval; any other asks you. The setup command does not run there. A folder that is not a git repository, or has no commit yet, is worked in directly, so threads there share it.

## Context

Instructions, a goal, repositories, attached files and shared memory go to every session at its first turn, and again when they change or the conversation is compacted. Files are copied into the project; folders are read in place. Everything lives in `~/.agent-viewer/projects/<id>/` (`AGENT_VIEWER_PROJECTS_DIR` moves it).

## Pull requests, schedules, limits, usage

- A pull request a thread opens is linked and watched: failing checks and reviews wake that thread. Threads open one only when you ask, unless Settings says they may do it by themselves when a change is ready. They are told never to merge.
- Notices inside the app skip the sessions of the project you have open; desktop notifications still arrive while the app is in the background.
- Schedules send a message to the coordinator. Ones it proposes stay off until you turn them on.
- A Claude thread stopped by a usage limit continues when the limit resets, if Claude reports when. You can turn this off.
- Usage comes from Analytics. A session it has not read, or a model with no listed price, shows as unknown.

## From a shell

```bash
agent-viewer project list
agent-viewer project create "Checkout redesign" --repository ~/work/shop
agent-viewer project message --project "Checkout redesign" --text "Start with the API"
```

`agent-viewer project help` lists the rest. Agents without the in-app tools use the same command.

Deleting a project removes its record, memory, files and schedules. It keeps sessions, pull requests and any worktree with work in it, and lists what it kept.
