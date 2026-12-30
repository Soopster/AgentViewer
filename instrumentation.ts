export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  // First, and not in a try: without it no request is treated as local.
  const { installPeerGuard } = await import('./lib/peerGuard')
  installPeerGuard()
  // The packaged app starts the Next server directly rather than through
  // bin/brumby.mjs, so the server scrubs its own inherited identity.
  const { scrubInheritedAgentIdentity } = await import('./lib/inheritedIdentityEnv.mjs')
  scrubInheritedAgentIdentity()
  const { dropTuiAllocatorEnv } = await import('./lib/tuiAllocatorEnv.mjs')
  dropTuiAllocatorEnv()
  try {
    const { startParentWatchdog } = await import('./lib/parentWatchdog')
    startParentWatchdog('web')
  } catch (err) {
    console.warn('[instrumentation] parent watchdog failed to start:', err)
  }
  try {
    // Fires due schedules; a lease file keeps a TUI in the same checkout from double-firing.
    const { bootSchedules } = await import('./lib/schedules/boot')
    bootSchedules()
  } catch (err) {
    console.warn('[instrumentation] schedule engine failed to start:', err)
  }
  try {
    // Opt-in RSS/heap + cache-size logger (BRUMBY_MEM_LOG=1). No-op otherwise.
    const { startMemoryLogger } = await import('./lib/memoryLogger')
    startMemoryLogger()
    // Start continuous event-loop-delay + GC monitors when diagnostics are on so
    // the /api/diagnostics/runtime endpoint and the logger have data to report.
    const { diagnosticsEnabled, initTelemetry } = await import('./lib/telemetry')
    if (diagnosticsEnabled()) initTelemetry()
  } catch (err) {
    console.warn('[instrumentation] telemetry failed to start:', err)
  }
  try {
    if (process.env.NODE_ENV === 'production') {
      const { startIdleCollect } = await import('./lib/web/idleCollect')
      startIdleCollect()
      const { installWebBulkReads } = await import('./lib/web/bulkReads')
      installWebBulkReads()
    }
  } catch (err) {
    console.warn('[instrumentation] the memory savings are off:', err)
  }
  try {
    const { startPreparedWindows } = await import('./lib/preparedWindows')
    await startPreparedWindows()
  } catch (err) {
    console.warn('[instrumentation] kept transcripts are off:', err)
  }
  try {
    // Nothing of it runs until a client connects.
    const { startAhpSidecarOnDemand } = await import('./lib/ahpSidecar')
    startAhpSidecarOnDemand()
  } catch (err) {
    console.warn('[instrumentation] AHP sidecar port failed to open:', err)
  }
}
