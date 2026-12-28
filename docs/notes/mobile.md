# Brumby, the phone app (`mobile/`)

A native app on **Nitro UI 0.6.1** (Margelo; React, no React Native), modelled on t3code's `apps/mobile-nitro`. It has its own `package.json` and `bun.lock` and is outside the root's tsconfig, lint and npm package. It needs no server route of its own.

- `src/api/`: links, HTTP, event streams, transcript windows, turns, rows. **No Nitro import**, so `npm run mobile:smoke` runs it under Bun.
- `src/state/`: paired computers (one JSON value in the Keychain / Keystore), the activity stream, one transcript.
- `src/screens/`, `src/ui/`: what is drawn.
- `Modules/AppPlatform`: the one native module: secure storage and opened links.

It imports `lib/` by relative path. Import only modules that reach no Node API, and take care with types: `import type` from a server module makes the app's `tsc` check the server too (`lib/sessionActivity.ts` did).

## Reading

- The first page is `messages?tail=1&limit=150&media=ref`, then `messages/events?offset=<end-20>`. Do not open events with `tail=1`: it sends 2,000 messages.
- After a reconnect the first window is checked against the rows held. If they differ, the transcript was rewritten and is read again from its end.
- `running` is `null` until the computer has said, and again when the connection drops. It never reads as "nothing running".
- A tool call with no result says *Running* only while the session's turn does.
- Project memory and context records added to a message are taken out before it is shown.

## Acting

- A turn is sent with `detachOnClientAbort` and `manualPermissions`: it outlives the phone, and never approves itself.
- Steering sends `allowInterrupt: false`. An agent that cannot take a message mid-turn is reported; its turn is not stopped.
- An approval shows its whole command, diff, paths and address in a scrolling box, never shortened. `410` means another screen answered first.
- A link opened from outside is an offer. The person accepts it before the code is spent.

## Nitro UI 0.6.1 traps

- A `List` keeps the **first height** it measured for a key. A row whose height can change carries what changes it in its key (`shape` in `Conversation.tsx`).
- A `ScrollView` sizes its content to the screen. Long content is a `List` (`LongText.tsx`).
- `clearTimeout(undefined)` throws. There is no `crypto`.
- `Text` takes strings only and cannot style part of itself, so inline Markdown marks are dropped (`plainInline`).
- `nitro-ui ios --build-only` drops entitlements, and the Keychain then fails with -34018. Build for the simulator with `xcodebuild` and ad-hoc signing (`CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO`).

## Icon

The web icon's prompt mark, redrawn as vectors. iOS: `ios/NitroUI/AppIcon.icon` (Icon Composer; Xcode makes the dark, tinted and older sizes). Android: `drawable/ic_launcher_{background,foreground,monochrome}.xml`. The mark is the same outline in both, so change them together.
