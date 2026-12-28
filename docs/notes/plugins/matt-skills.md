# Matt Pocock skills

## Matt Pocock skills (`lib/mattSkills/`, `plugins/matt-skills`)

mattpocock/skills (MIT) vendored under `plugins/matt-skills/vendor` by `scripts/vendorMattSkills.mjs <clone>`: the 27
skills upstream's own plugin manifest ships (not `misc/` or `in-progress/`), without their bucket folders, contents
unchanged, commit pinned in `VENDOR.json`. **Never edit them**: harness differences belong in `adapter.md`.
It shares `lib/skillPacks/` (library lookup and command parsing) with pstack.

- **`/matt <task>` runs upstream's router `ask-matt`; `/matt /<skill> <task>` runs one.** Same prompt-command path as
  `/pstack`. The context block names the skill the user started and whether the checkout has
  `docs/agents/issue-tracker.md` (written by `setup-matt-pocock-skills`, which ships).
- **User-invoked skills stay user-invoked**: the adapter tells the agent never to start one itself. "Call the Skill
  tool with X" means read the bundled file. This is guidance the model reads, not something enforced.
- The panel shows repository setup and the skills (⏎ puts the command in the composer), and installs `matt-code-review`
  as a Coordinator playbook. Skills are a read-only root in Skills Manager and the Skill picker.

`npm run matt-skills:smoke`. Not verified live: a real provider following `/matt`, and the Web panel in a browser.
