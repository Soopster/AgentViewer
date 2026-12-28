# Agent blame for VS Code, Cursor and Windsurf

Hover a line to see which agent session wrote it, the prompt behind it and what
the file cost; a code lens sits above each run of agent-written lines. The
answers come from a running Brumby (`brumby --daemon`), through
`brumby lsp`.

Install from a Brumby checkout or package:

    brumby lsp install code      # or cursor, windsurf

then reload the editor window. Blame is read from disk, so lines shift until
the file is saved.
