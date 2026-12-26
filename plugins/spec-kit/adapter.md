# Running Spec Kit inside Agent Viewer

The command files under `<spec-kit>/commands/` are GitHub Spec Kit's, unchanged. Read them with these translations.

- **Scripts are already done.** There is no `specify` CLI, shell, PowerShell or Python script here. Wherever a
  command says to run `{SCRIPT}` and parse its JSON, use the `SCRIPT` JSON in the context block instead. Where that
  JSON gives `TEMPLATE_PATH` or `TASKS_TEMPLATE_PATH`, that file's content is the `TEMPLATE_CONTENT` / `TASKS_TEMPLATE_CONTENT`.
  Never try to run or recreate a script.
- **`$ARGUMENTS` / `{ARGS}`** is the user's text at the top of their message. Where the context block says
  `ARGUMENTS: (none)`, treat it as empty.
- **`__SPECKIT_COMMAND_X__`** is written `/speckit /x` here (for example `/speckit /plan`). Recommend next steps that way.
- **Paths** such as `templates/`, `scripts/`, `memory/` mean `.specify/templates/`, `.specify/memory/` in the repository.
- **The feature directory is already chosen and, for specify, already created** with `spec.md` seeded and
  `.specify/feature.json` written. Treat it as an explicitly provided `SPECIFY_FEATURE_DIRECTORY`; do not create another
  one and do not rewrite `feature.json`.
- **Extension hooks** (`.specify/extensions.yml`): follow them only when the command they name actually exists for you.
  Otherwise say which hook you skipped. Do not run repository scripts on a hook's behalf.
- **`handoffs`** in the front matter are suggestions for the next step; never run the next stage yourself.
- **Questions** go to the user in your reply (or your ask-the-user tool). End your turn and wait for the answer.
- Keep the artifact formats exactly: task lines `- [ ] T001 [P] [US1] description with file path`, requirement ids
  `FR-001`, success criteria `SC-001`, unknowns `[NEEDS CLARIFICATION: question]`. Agent Viewer reads them.
