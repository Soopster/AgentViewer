# Remote access and other machines

## Remote access

Opt-in pairing for a phone or a second browser, off by default. `lib/remoteAuth.ts` owns two
credential kinds that are deliberately different:

- A **pairing token** is what the QR carries: single-use, ~10 minute TTL, stored in plaintext so the
  popover can re-render the same code while it is live. It rides in the URL **hash**
  (`/pair#token=…`, `app/pair/page.tsx`) so it never reaches the server or any access log.
- A **device session secret** is what a paired device keeps. It is returned exactly once by
  `POST /api/remote/handshake` as an httpOnly cookie (`<sessionId>.<secret>`) and persisted only as
  a SHA-256 hash, so the state file cannot be replayed as a device. One session per device, so
  revoking one phone leaves the others paired.

`proxy.ts` calls `evaluateRequestTrust()` and enforces two scopes — `full` and `read-only`. Keep it
at two: a scope set can widen later, it cannot shrink.

**What read-only may reach is declared per route+method in `lib/routeScopes.ts`, not inferred from
the HTTP method.** The method is a proxy for intent and gets it wrong both ways: `POST
/api/sessions/project/messages` is a pure read (so a read-only phone could not load the project
feed), and `GET /api/remote-access` returns the live pairing token (so a read-only device could mint
itself a full-scope credential). Anything undeclared is `write`, so a new route fails closed, and
`npm run routes:smoke` asserts every route file and every method it exports appears in the table —
the same anti-drift pairing as `CAPABILITY_METHODS` in `lib/adapters/registry.ts`. Where patterns
overlap (`/api/sessions/running` vs `/api/sessions/[sessionId]`), the one with more literal segments
wins.

State files under `.agent-viewer-data/` that hold credentials are written `0600` via temp-and-rename:
`remote-access.json` carries a live plaintext pairing token, and a torn write would leave
unparseable JSON, which reads as "no state" and silently unpairs every device.

**`lib/remoteAuth.ts` and `lib/remoteEndpoints.ts` must not cache their state files in module
scope** (load-bearing). Next gives `proxy.ts` and the route handlers *separate module instances*, so
a cache in one never sees writes made by the other — an earlier version let a revoked device keep
working because the proxy's copy was stale. Reads only happen for genuinely remote requests; local
callers short-circuit before touching disk.

`lib/remoteEndpoints.ts` enumerates every interface and tags it `loopback | lan | private | tunnel`,
persisting the user's default **by kind, not by literal address** — a remembered IP stops matching
the moment DHCP hands out a new lease. `lib/tailscale.ts` is an opt-in *endpoint provider* on top of
that, not a new connection kind: tailnet addresses become extra `listAdvertisedEndpoints()` entries
and pair through the ordinary bearer path. A missing or logged-out Tailscale reports
`available`/`running` false and is never an error.

Upgrade path: the pre-per-device state file (`{ enabled, token, createdAt }`) migrates on read into
one device session with a fixed id, so already-paired devices keep working rather than being
silently signed out.

## Other machines' teams (`agent-viewer machines`)

The TUI's coordinator rail can list other machines' Coordinator teams beside this one's — herdr's
combined agent list across machines. `agent-viewer machines add <name> <pairing url>` redeems a
pairing URL from `agent-viewer pair --scope read-only` run on the other machine, once, for the same
per-device credential a phone gets (so the other machine lists and can revoke it); it is stored in
`.agent-viewer-data/machines.json`, 0600 via temp-and-rename, and never printed. `lib/machines.mjs`
is the store (plain JS: the bin CLI shares it), `lib/tui/machines.ts` the read side.

- **A machine never holds up the local list.** Each has its own feed with its own deadline
  (`MACHINE_READ_TIMEOUT_MS`), separate from the local refresh and from the others; a failed read
  keeps the last good roster and says why on the machine's heading (herdr #4234). An unreadable
  machine is shown under every filter — dropping it would read as "nobody there needs you".
- **Run and agent ids are only unique within one ledger**, so remote entry keys are scoped by
  machine name. Enter on a remote agent says where it runs rather than opening a transcript this
  process cannot read.
- Machines are read at feed start; one added while the TUI runs appears after a restart.
  `scripts/machinesSmoke.ts` runs against a fake daemon that enforces the credential.
