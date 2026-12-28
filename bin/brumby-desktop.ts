// The one program the desktop app ships beside its web server: the terminal app, or with `ahp` first
// the AHP host. Most of either is Bun itself, so as two programs the app carried 140MB twice.
// scripts/buildDesktopBinary.ts compiles it.
if (process.argv[2] === 'ahp') await import('./brumby-ahp')
else await import('../tui/opentui/main')

export {}
