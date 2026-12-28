# pstack

## pstack (`lib/pstack/`, `plugins/pstack`)

cursor/plugins' pstack (MIT) vendored under `plugins/pstack/vendor` by `scripts/vendorPstack.mjs <clone>`, which pins
the commit in `VENDOR.json`. **Never edit the vendored files**: Cursor names are translated by `plugins/pstack/adapter.md`.
Not shipped: `setup-pstack` (replaced by the panel's model roles), `make-bot-ui`, `statechart`, the Benny automations.
`vendor` is excluded in `tsconfig.json` (its scripts have their own dependencies).

- **`/pstack <task>` (or `/pstack /<skill> <task>`) is a prompt command** (`promptSlash`: listed in the `/` menu, never
  handled locally). The `beforeTurn` hook appends `<pstack_context>` with the adapter's and skill's paths, so all five
  providers get it by reading files; the task stays first for the session title. One message only, as upstream.
- **Model roles are the user's** (`~/.config/agent-viewer/pstack.json`, `AGENT_VIEWER_PSTACK_CONFIG`), one line each:
  `provider[:instance] [model] [effort]`, comma separated for panels. An unreadable line is refused; an unadvertised
  model is saved, shown, and left out of the prompt. A broken file is never overwritten.
- The skills are a read-only, copy-only root in Skills Manager and the Skill picker. Copying one skill alone breaks
  its `../<name>/` references. `arena` and `interrogate` also install as Coordinator playbooks (`lib/pstack/playbooks.ts`).

`npm run pstack:smoke`. Not verified live: a real provider following `/pstack`, and the Web panel in a browser.
