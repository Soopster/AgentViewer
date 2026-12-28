# Correction Memory

## Correction Memory (`lib/corrections/`, `plugins/corrections`)

Rules learned from the times a person pushed back on an agent, on any provider, shown to later turns, and measured.

- **Detection is lexical and free** (`detect.ts`): every typed prompt is scored against the reply it answered, by
  the index scan (`readPromptExchanges`) and live by `afterTurn` and `beforeSteer`. It is tuned for recall, because
  pushback here is usually implicit ("Windows doesn't look good"). A model decides which candidates are real
  corrections, and only when someone asks ("learn", two presses) or the declared schedule (`corrections:mine`, off)
  runs. A batch carries only the flagged prompts and the end of each prior reply.
- **The scan cursor is the index rowid, never a timestamp.** A session indexed late carries old timestamps, and a
  time watermark skipped it for good. The smoke indexes a row late to pin this.
- **A learned rule activates only once two different sessions say it** (`evidenceSessions`). Two corrections from
  one session stay proposed until a person accepts the rule, because a false rule shown on every turn costs more
  than a missed one.
- **Recurrence is the measurement.** A correction that matches a rule after it became active counts as `injected`
  if that session had been shown the rule (`state.injected`, written to disk because another process mines), and
  `notInjected` otherwise. Two injected recurrences make the rule "not working", and Promote writes it into
  CLAUDE.md/AGENTS.md through the Instructions Manager.
- **The store is one personal file** (`~/.agent-viewer/corrections/store.json`, `AGENT_VIEWER_CORRECTIONS_DIR`),
  read-modify-written under `withFileLock` by the TUI, daemon and schedules. A store that does not parse is refused,
  never overwritten.
- **The panel pins its selection to the rule acted on**: the list re-sorts by health, and an implicit first-row
  selection made the next key act on a different rule (`correctionsViewSmoke`).

`npm run corrections:smoke`. Four mutations verified (two-session activation, per-session dedupe, recurrence
attribution, index cursor). Not verified live: a real learning run's precision on a large corpus, and the web panel
in a browser.
