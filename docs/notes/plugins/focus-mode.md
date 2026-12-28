# Focus Mode

## Focus Mode (`lib/plugins/deliveryGate.ts`, `lib/focus/`, `plugins/focus-mode`)

A timed block (`/focus 45m`, `/focus off`, the panel's 1/2/3) during which interruptions that can wait are held and shown as one
digest when it ends. **Every interruption path passes `holdDelivery`**: the notification center's `show` (toasts, island),
the application host's `notice`/`desktop` wrappers (session alerts and every application plugin), and the TUI's teammate alerts.
A new path that skips it interrupts a focus block. **Urgent is never offered to the gate**: warnings, errors, `urgent: true`
(session alerts pass it for needs-input), and teammates that need the lead. The block is one file (`.agent-viewer-data/focus.json`,
`/api/focus`) shared by TUI and web; held items are batched to it, never dropped on a failed write. A block past its end holds
nothing even before it is settled, and a digest from before launch is never replayed. Web teammate desktop alerts pass the
gate too (`CoordinatorConversation`), and held session alerts carry their session so ⏎ opens it. ⌃K z (`hint: false`).

`npm run focus:smoke` (four mutations verified: warnings held, urgent notice held, launch replay, extend dropping held items).
