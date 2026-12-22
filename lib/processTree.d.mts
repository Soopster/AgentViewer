export declare function killProcessTree(
  child: { pid?: number; exitCode?: number | null; signalCode?: NodeJS.Signals | null; kill?(signal?: NodeJS.Signals): unknown } | null | undefined,
  signal: NodeJS.Signals,
  platform?: NodeJS.Platform,
): void
