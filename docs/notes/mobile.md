# Phone app (`mobile/`)

A native app on **Nitro UI 0.6.1** (Margelo; React, no React Native), modelled on t3code's `apps/mobile-nitro`. It has its own `package.json` and `bun.lock` and is outside the root's tsconfig, lint and npm package. It needs no server route of its own.

- `src/api/`: links, HTTP, event streams, transcript windows, turns, rows. **No Nitro import**, so `npm run mobile:smoke` runs it under Bun.
- `src/state/`: paired computers (one JSON value in the Keychain / Keystore), the activity stream, one transcript.
- `src/screens/`, `src/ui/`: what is drawn.
- `Modules/AppPlatform`: the one native module: secure storage and opened links on both systems (`AppPlatform`); on iPhone also `QrScannerView` and `PhoneServices` (alerts, photos, recording, dictation, vibration, keep awake). `phone` in `src/state/phone.ts` is `null` where `PhoneServices` does not exist, and the rows that need it are hidden.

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
- A multiline `TextInput` does not size itself to its text; `Composer.tsx` estimates its lines.
- There is no drag event on a `List`, and `onScroll` also fires while heights settle. A pan gesture that never begins tells a finger from a layout change.
- A Debug build opens a server picker. `simctl launch <udid> com.soopster.brumby -NitroUIDevServerURL http://127.0.0.1:8081` goes straight to `bun run start`.
- `Text` takes strings only and cannot style part of itself, so inline Markdown marks are dropped (`plainInline`).
- `nitro-ui ios --build-only` drops entitlements, and the Keychain then fails with -34018. Build for the simulator with `xcodebuild` and ad-hoc signing (`CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO`).

## Icon

The web icon's prompt mark, redrawn as vectors. iOS: `ios/NitroUI/AppIcon.icon` (Icon Composer; Xcode makes the dark, tinted and older sizes). Android: `drawable/ic_launcher_{background,foreground,monochrome}.xml`. The mark is the same outline in both, so change them together.

## Look

- Every screen draws its own `Header`, so the native bar is off (`headerShown: false`). `Home` holds the tabs (Settings, Navigation tabs turns three of them off) and the floating bar; the other screens are pushed over it.
- Floating controls use `Glass` (`src/ui/Glass.tsx`): Liquid Glass on iOS 26 and later, a plain surface with a rim elsewhere.
- Icons are SVGs in `src/assets/icons`, black shapes that `Icon` tints. Adding one needs a native rebuild.
- `TextInput` has no text colour. `Appearance.setColorScheme` switches it and the glass natively, but only while the app runs, so `applyScheme` sets it at each start and a view with its own colours sets it while open.
- Palettes are generated: `npm run mobile:themes` writes `src/ui/palettes.ts` from the theme packs, and `mobile:smoke` fails when it is out of date.
- A `List` row is drawn through a portal, so React context (`ViewTheme`) reaches it.
- A `Text` has one weight. `splitHeadings` in `rows.ts` gives headings and all-bold lines a row of their own.
- A `ScrollView` scrolls sideways when its layout is a row and its content is wider than it.

## Views

- The phone offers Brumby's own transcript views. `src/api/look.ts` imports `tui/viewSpec.ts` and reads each spec as a `Look`: the dozen things a phone can draw (prompt shape, markers, tool rows, thinking, folding, turn ends, density, times, colours). It compares fields, never view ids. A new built-in view appears by itself.
- **Phone** is the default and exists only here. Engineering is left out: it is Stream inside a desktop workspace. Agents counts calls like Claude does, because rows do not say which agent made them.
- A person's own views and their edits to built-ins come from `GET /api/views`, per computer, and are kept so a conversation opens in them. Their ids carry the computer (`<machine>:view-1`), because two computers can each have a `view-1`. The phone never writes them.
- Text has one typeface in Nitro UI 0.6.1, so terminal views are not monospaced.

## Composer, queue and alerts

- A message to a working agent is steered or queued (Settings, Chat); holding send does the other. Photos are always queued then, because steering takes text only.
- The queue lives in memory on the phone and is sent when the turn ends while Brumby is open. Stopping a turn holds what waits behind it.
- Photos are sent inside the request, which the server caps at 10 MB. `MAX_PHOTO_CHARACTERS` refuses more, with a reason.
- Alerts come from the open app's activity stream. iOS suspends the app soon after it closes, so there are none then; that needs push, and an Apple Developer account.

## Scanning the pairing code

- `QrScannerView` (`Modules/AppPlatform`) is iPhone only. `CAN_SCAN` in `Machines.tsx` hides the button elsewhere; Android needs a CameraX view first.
- The view asks for the camera itself and reports `starting`, `scanning`, `denied` or `unavailable`, so a black preview always has a reason beside it.
- A scanned link goes through `offeredLink`, like a link opened from outside, so the person still confirms the computer before the single-use code is spent.
- The simulator has no camera and always shows `unavailable`. Scanning has to be tried on a real iPhone.
