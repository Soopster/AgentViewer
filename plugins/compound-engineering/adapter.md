# Running Compound Engineering inside Agent Viewer

The skills under `<compound-skills>/` are EveryInc's Compound Engineering plugin, unchanged except that their
`scripts/` directories are not shipped. Read them with these translations.

- **Skills.** "Invoke `ce-x`", "load the `ce-x` skill" or `/ce-x` means: read `<compound-skills>/ce-x/SKILL.md` and
  follow it. `<SKILL_DIR>` / `$SKILL_DIR` is that skill's directory; read its `references/` from there. Tell the user a
  next step as `/ce /x` (for example `/ce /plan`). A skill named here that has no directory there is not shipped
  (`lfg`: use `/ce /run`; `babysit-pr`: use the pull request watch; `setup`: the Compound Engineering panel).
- **Ported helpers.** Run these instead of the Python scripts, with the same arguments, output and exit codes:
  - `"$AGENT_VIEWER_BIN" ce validate-frontmatter <doc>` (for `scripts/validate-frontmatter.py`)
  - `"$AGENT_VIEWER_BIN" ce validate-doc-claims <doc>` (for `scripts/validate-doc-claims.py`)
  - `"$AGENT_VIEWER_BIN" ce review-scope --base <ref> [--head <ref>] [--docs-root <dir>]` (for `scripts/review-scope.py`)
  - `"$AGENT_VIEWER_BIN" ce findings-mechanics < returns.json` (for `scripts/findings-mechanics.py`)

  If `AGENT_VIEWER_BIN` is unset or the command fails to start, use the skill's own fallback for a failed script.
- **Every other script is unavailable.** Never write or recreate one. Use the skill's fallback:
  - No peer or cross-model jobs (`peer-job-runner`, `cross-model-*`, `elevation-dispatch`): treat the peer route as
    unavailable. Run the adversarial lens as a local subagent or inline, and never claim an independent model saw it.
    Suggest Agent Viewer's Second Opinion for a real one. `ce-work` uses native execution only.
  - No session-history mining (`session-history/*`): skip it and say so.
  - No Compound Packs (`packs-resolve`): no packs are declared or resolved.
  - No run log (`run-log`) and no structure evidence (`structure-evidence`): skip them.
  - No local preview server (`light-webserver`): show prototypes and probes as files and describe how to open them.
  - No `pending-feedback`: handle pull request feedback in this turn; do not claim a saved handoff.
  - `ce config refresh` and similar config scripts: leave `.compound-engineering/` as it is.
- **Subagents and parallel work.** Use your subagent tool if you have one; otherwise do each pass yourself, one after
  another, and say that it was not independent.
- **Questions.** Use your blocking question tool if you have one; otherwise ask in your reply, end the turn and wait.
- **Artifact root** is the `ARTIFACT ROOT` in the context block (`<root>` in the skills).
- **`$ARGUMENTS`** is the `ARGUMENTS` line of the context block; `(none)` means empty.
- **A `PIPELINE:` line** in the context block is the user's own instruction for this turn and overrides a skill's
  closing menus and handoffs. Agent Viewer decides the next stage from the files you leave, so write the files.
- Keep upstream's formats exactly: plan frontmatter with `artifact_contract: ce-unified-plan/v1`, `R1.` / `KTD1.` /
  `### U1.` ids, and solution frontmatter. Agent Viewer reads them.
