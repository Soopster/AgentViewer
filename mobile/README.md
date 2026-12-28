# Brumby: Agent Viewer for phones

Read sessions, answer approvals and questions, send messages and start sessions, from a phone paired with a computer that runs Agent Viewer. Built with [Nitro UI](https://github.com/margelo/nitro-ui): React components drawn as native views, without React Native.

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

1. On the computer open **Remote access**, choose **Phone app**, and scan the code with the phone's camera. `agent-viewer pair --app` prints the same code in a terminal.
2. Accept the computer in the app.

You can also paste a pairing link into the app. A read-only pairing can read but not answer or send. Removing a computer from the app forgets its key; revoke the phone in Remote access to end its access.
