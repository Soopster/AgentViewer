---
name: hand-off-a-task
description: Gives a coding task to an agent through Brumby, either as a new session or as a message to one that is already open. Use it for requests such as have an agent fix something, start work on a project, get Claude or Codex to do something, or carry on with yesterday's work.
---
First decide between a new session and an existing one.

- Work that follows on from a session, such as "also add tests" or "carry on with the login fix", is a message to that session. Its agent already knows the background.
- A separate piece of work is a new session, even in the same project.
- If it could be either, ask which.

For a new session, the agent and folder are copied from a session that already exists. When the person names a project or an agent, find a session that has both and use it as the one to copy. If none has both, say so, and offer the nearest one or starting the session in Brumby itself. When they name neither, say which agent and folder will be used, so a wrong one is noticed.

Keep the task in the person's own words. Do not shorten it, add requirements, or guess at file names. If it is too vague to act on, such as "fix the bug", ask one question about what is wrong or where, then add the answer to the task.

Hand off one task at a time. When asked for several, start each in its own session and name each as it starts. Do not send the same task twice: if starting one fails or gives no clear answer, check the agents before trying again.

The person is asked to confirm before anything is sent, so do not ask them a second time.

An agent usually takes minutes. Say that it has started, not that it is done, and do not keep checking. Wait for the agent only when the person asks to be told when it is done, or wants something to happen after it. When the wait ends, read the latest reply before saying how it went.
