# Brumby for phones

Read sessions, answer approvals and questions, send messages and start sessions, from a phone paired with a computer that runs Brumby. Built with [Nitro UI](https://github.com/margelo/nitro-ui): React components drawn as native views, without React Native.

It also shows changed files, pull requests, usage and scheduled tasks, searches messages, takes photos and dictation, and draws conversations in Brumby's transcript views, your own included (**Settings**, **Views**).

Alerts work while the app is open. Photos, dictation, alerts and the QR scanner are iPhone only for now.

## Build

You need [Bun](https://bun.sh). For iOS, an Apple Silicon Mac with Xcode 27 and an iOS simulator. For Android, JDK 17, SDK 36 and NDK 29.

```bash
cd mobile
bun install
bun run ios        # or: bun run android
bun run typecheck
```

## Pair

The computer must be reachable over HTTPS, for example with Tailscale Serve.

1. On the computer open **Remote access**, choose **Phone app**, then scan the code: on an iPhone with **Scan QR code** in the app, on Android with the phone's camera app. `brumby pair --app` prints the same code in a terminal.
2. Accept the computer in the app.

You can also paste a pairing link into the app. A read-only pairing can read but not answer or send. Removing a computer from the app forgets its key; revoke the phone in Remote access to end its access.
