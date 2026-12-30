# Phone app (`mobile/`)

A native app on **Nitro UI 0.6.1** (Margelo; React, no React Native), modelled on t3code's `apps/mobile-nitro`. It has its own `package.json` and `bun.lock` and is outside the root's tsconfig, lint and npm package. It needs no server route of its own.

- `src/api/`: links, HTTP, event streams, transcript windows, turns, rows. **No Nitro import**, so `bun run mobile:smoke` runs it under Bun.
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
- A `ScrollView` sizes its content to the screen. Long content is a `List` (`ui/Evidence.tsx`, which sizes itself while it is short).
- `clearTimeout(undefined)` throws. There is no `crypto`.
- A multiline `TextInput` does not size itself to its text; `Composer.tsx` estimates its lines.
- There is no drag event on a `List`, and `onScroll` also fires while heights settle. A pan gesture that never begins tells a finger from a layout change.
- A Debug build opens a server picker. `simctl launch <udid> com.soopster.brumby -NitroUIDevServerURL http://127.0.0.1:8081` goes straight to `bun run start`.
- `Text` takes strings only and cannot style part of itself. Styled text and code are drawn by the app's own native views: see Rich text and code.
- **A row exactly as tall as `estimatedItemSize` is never recorded by UIKit**, which later gives it the average of the others: a gap or a cut row. Pass `estimated(n)` (`ui/useRows.ts`), which no real height equals.
- A new `placeholder` also replaces a text box's VoiceOver name. `ui/Text.tsx` gives the name again after each one.
- `useKeyboardInset` counts from the safe area up: add `insets.bottom`, or the keyboard covers 34 points of what sits on it.
- Never close one modal while opening another in the same change: the native stack loses count, shows an empty sheet, and stops the app when that is closed (`HybridNavigationStack.didDismissModal`). `Sheet` therefore hands the open sheet to the one replacing it.
- A row of chips is a `ScrollView` with `flex: 0`, a height and `contentInsetAdjustmentBehavior="never"`; without them it takes half the screen.
- `ImageFactory` comes from `nitro-ui-renderer/hybrids`.
- Give `Text` either `iosRenderer="core-text"` with `numberOfLines={1}` or nothing: `ui/Text.tsx` then asks for the label renderer, which also silences a hint per text. `src/quietRowHints.ts` holds back the hint about a new list's first rows below 50 ms, in development only.
- A build prints one warning about `CKShareMetadata` from Nitro UI's own module. Importing CloudKit does not remove it.
- `nitro-ui ios --build-only` drops entitlements, and the Keychain then fails with -34018. Build for the simulator with `xcodebuild` and ad-hoc signing (`CODE_SIGN_IDENTITY=- CODE_SIGNING_REQUIRED=NO`).

## Rows and repeated updates

- **A list redraws a row whenever its object is new**, and every transcript update makes all rows again. `useRows(…, true)` compares by content (`src/api/same.ts`), which took an update of a 560-message session from 235 redrawn rows to about 1. Two functions count as equal there, so a row's callbacks may use only the row's own fields, state setters and stable events; leave it off where the machine can change under a screen.
- `Entry.running` is true only for rows still without a result. Passing the session's own running state to every row redraws them all at each start and stop.
- The server repeats an unchanged runtime frame every 5 seconds. `src/state/activity.ts` drops it.

## Rich text and code

- `api/markdown.ts` parses Markdown into blocks and runs, and `ui/Markdown.tsx` draws them. `RichTextView` (native, `AppPlatform`) draws one block of styled, selectable text; `CodeView` draws code and diffs, with line numbers, bands and sideways scrolling. Both measure themselves. Where they do not exist (Android) `ui/native.tsx` falls back to plain `Text`.
- `inline` must stay linear: marks with no closer are remembered in `open`. `mobile:smoke` times a long unclosed line.
- A sideways swipe that begins on wide code scrolls the code: `useSwipe` asks `phone.touchingWideCode()`.
- Hermes has no WebAssembly, so the phone asks its computer for colours: `POST /api/highlight` (`lib/codeRuns.ts`) says which parts of a block are what, and `src/ui/codeInk.ts` picks colours from the phone's theme.
- Blocks wanted at the same moment go in one request; a block still being written keeps the colours of its beginning and is asked about once it rests; an older computer (404) is asked once.
- **The React compiler remembers a plain call with the same arguments.** `knownRuns(...)` in a component never showed the answer that came later. Read anything that changes outside React with `useSyncExternalStore`. A `console.log` in the component hides the fault, because the compiler then skips it.

## TestFlight

The app archives for a device (`xcodebuild archive`, Release) and has its privacy manifest. Uploading needs a paid Apple Developer team signed in to Xcode, or an App Store Connect API key on disk, and an app record for `com.soopster.brumby`.

## Icon

The web icon's prompt mark, redrawn as vectors. iOS: `ios/NitroUI/AppIcon.icon` (Icon Composer; Xcode makes the dark, tinted and older sizes). Android: `drawable/ic_launcher_{background,foreground,monochrome}.xml`. The mark is the same outline in both, so change them together.

## Look

- Every screen draws its own `Header`, so the native bar is off (`headerShown: false`). `Home` holds the tabs (Settings, Navigation tabs turns three of them off) and the floating bar; the other screens are pushed over it.
- Floating controls use `Glass` (`src/ui/Glass.tsx`): Liquid Glass on iOS 26 and later, a plain surface with a rim elsewhere.
- Icons are SVGs in `src/assets/icons`, black shapes that `Icon` tints. Adding one needs a native rebuild.
- `TextInput` has no text colour. `Appearance.setColorScheme` switches it and the glass natively, but only while the app runs, so `applyScheme` sets it at each start and a view with its own colours sets it while open.
- Every shipped theme is on the phone. `bun run mobile:themes` writes `src/ui/palettes.ts` from all theme packs, and `mobile:smoke` fails when it is out of date or a theme lacks contrast. Run it after any theme change. Colours mixed in CSS (`color-mix`) fall back to the theme's terminal palette. Themes from a person's own mods are not on the phone.
- A `List` row is drawn through a portal, so React context (`ViewTheme`) reaches it.
- A `ScrollView` scrolls sideways when its layout is a row and its content is wider than it.

## Conversation

- The phone's own view folds tool calls into one line (`tools: 'counts'` in `api/look.ts`). Sub-agent calls stay out of the fold, because they open in the details panel.
- `LiveStatus.tsx` is the last row while a turn runs. It keeps its own clock, so nothing else renders as time passes.
- The list runs under the header (`contentPadding.top`), which fades it out with a gradient. Change the header's height and `HEADER_HEIGHT` together.
- Pictures arrive by reference (`media: 'ref'`) and are fetched with the phone's credential by `ui/Picture.tsx`, which holds the newest eight.
- `Panel.tsx` (outline, agents, changes) is an inspector on an open iPhone Duo and a sheet elsewhere. It shows tokens in context, never a percentage: Claude and Codex do not say how large the window is.
- Swiping left opens the panel. `Switcher.tsx` shows other sessions while the list is not beside; an ordinary phone gets only those working or waiting.

## iPhone Duo poses

Apple asks for layout from the reserved regions, never the hinge's angle. `FoldView` (`ControlTraits.swift`) reads the active division in `layoutSubviews` and `useDisplay()` carries it: `keys` and `fold` (heights from the bottom, 0 unless the phone stands like a laptop) and `narrow`.

- **Open or half open, wide**: list and conversation side by side. The system's own list width ends at the fold, so set no width there. The details panel takes the far side (`widthAfterFold`).
- **Open or half open, upright** (`narrow`): the conversation alone, with the list behind a button. Side by side, both are too thin to read.
- **Standing like a laptop** (`keys > 0`): the message box keeps its controls in reach. Filling the lower half with it was tried and looked empty. With the keyboard up it is one row, and sits above the fold when it does not fit below.
- Recent-session chips go while the keyboard is up.
- A UI test sets the pose with `XCUIDevice.shared.hinge?.angle` (0 shut, about 1.9 half, `.pi` open) and `orientation`. Look at every pose after a layout change, and with an approval waiting.

## Widgets (`ios/BrumbyWidgets/`)

- They read the computer directly, through the pairing in the Keychain. An extension cannot see the app's own Keychain group, so `SecureStore.share` moves the pairing to `com.soopster.brumby.shared` once at launch. On a real phone both targets need that group in their signing.
- `brumby://open?id=…` opens a session. A Debug build started cold by such a link lands on Sessions, because the development loader runs the JavaScript twice. Release is right.
- `activity.ts` asks for a refresh when what runs or waits changes; iOS decides the rest.

## Siri, Shortcuts and Spotlight (`ios/NitroUI/Siri/`)

- Plain `AppIntent`s that talk to the computer themselves (`PairedComputer.swift`), so they work without JavaScript. `extension X: ToolIntent {}` under iOS 27.3 is what makes one callable by Siri AI; the `@AppIntent(.tool)` macro cannot be used on a type that earlier systems also have.
- **Approving a request is left out on purpose.** Siri opens the session, where the command can be read.
- Going somewhere in the app (`OpenScreen`, `SearchSessions`) uses the tapped-alert path with ids `go:<place>` and `search:<words>`, read by `readPlace` in `api/alerts.ts`.
- `WaitForAgent` must keep reporting progress or the system ends it. Its bar is the time allowed, since the work left is not known.
- `AlertsInFocus` filters by an alert's `filterCriteria`, which is `needs` or `finished`.
- Spotlight and Siri suggestions (`Discovery.swift`) are off until turned on, because titles show outside the app. Turning them off, or removing the last computer, empties the index and the donations.
- App skills are `Skills.skillsbundle/Skills/<name>/SKILL.md`. Name actions by what they do, not by type. `mobile:smoke` checks Apple's limits. The simulator cannot run them.
- The metadata step reads the source: one `static let` per line, or the build fails with "Unable to get name of variable declaration syntax".
- To test, use Apple's `AppIntentsTesting` from a UI test target: it runs intents out of process, as Siri does.

## Views

- The phone offers Brumby's own transcript views. `src/api/look.ts` imports `tui/viewSpec.ts` and reads each spec as a `Look`: the dozen things a phone can draw (prompt shape, markers, tool rows, thinking, folding, turn ends, density, times, colours). It compares fields, never view ids. A new built-in view appears by itself.
- **Phone** is the default and exists only here. Engineering is left out: it is Stream inside a desktop workspace. Agents counts calls like Claude does, because rows do not say which agent made them.
- A person's own views and their edits to built-ins come from `GET /api/views`, per computer, and are kept so a conversation opens in them. Their ids carry the computer (`<machine>:view-1`), because two computers can each have a `view-1`. The phone never writes them.
- Text has one typeface in Nitro UI 0.6.1; monospaced text goes through `RichTextView`.

## Composer, queue and alerts

- A message to a working agent is steered or queued (Settings, Chat); holding send does the other. Photos are always queued then, because steering takes text only.
- The queue lives in memory on the phone and is sent when the turn ends while Brumby is open. Stopping a turn holds what waits behind it.
- Photos are sent inside the request, which the server caps at 10 MB. `MAX_PHOTO_CHARACTERS` refuses more, with a reason.
- In Swift's C++ mode `willPresent` does not match the delegate method (only a "nearly matches" warning), so alerts never showed while the app was open. `PhoneNotifications.addWillPresent` registers it at run time.
- Alerts come from the open app's activity stream. iOS suspends the app soon after it closes, so there are none then; that needs push, and an Apple Developer account.

## Scanning the pairing code

- `QrScannerView` (`Modules/AppPlatform`) is iPhone only. `CAN_SCAN` in `Machines.tsx` hides the button elsewhere; Android needs a CameraX view first.
- The view asks for the camera itself and reports `starting`, `scanning`, `denied` or `unavailable`, so a black preview always has a reason beside it.
- A scanned link goes through `offeredLink`, like a link opened from outside, so the person still confirms the computer before the single-use code is spent.
- The simulator has no camera and always shows `unavailable`. Scanning has to be tried on a real iPhone.
