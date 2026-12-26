// How wide the View Studio panel is (the plugin draws it; the host sizes it).
export function viewStudioWidth(columns: number) {
  // Keep enough of the live transcript visible to inspect draft changes.
  return Math.min(134, Math.max(30, columns - 4), Math.max(74, columns - 76))
}
