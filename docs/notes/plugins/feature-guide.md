# What's new

## What's new in Agent Viewer (`lib/featureGuide.ts`, `plugins/feature-guide`)

A hand-written guide to the app's recent features and how to use each one, in the terminal and on the Web
(palette → "What's new in Agent Viewer"). It is product copy, not history: the `whats-new` plugin reads the
current repository's git log, this one describes Agent Viewer itself. **When a feature ships, add an entry at the
top of `FEATURE_GUIDE`** with the date, its TUI and Web steps, and the palette `command` that opens it (`o` in the
TUI runs it). Features in the week ending at the newest entry are marked new. `featureGuideSmoke.tsx` fails when an
entry names a plugin or TUI palette command that does not exist, so a renamed command cannot leave a dead "try it".
