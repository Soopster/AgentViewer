# Agent blame for VS Code, Cursor and Windsurf

Hover a line to see which agent session wrote it, the prompt behind it and what
the file cost; a code lens sits above each run of agent-written lines. The
answers come from a running Agent Viewer (`agent-viewer --daemon`), through
`agent-viewer lsp`.

Install from an Agent Viewer checkout or package:

    agent-viewer lsp install code      # or cursor, windsurf

then reload the editor window. Blame is read from disk, so lines shift until
the file is saved.
