// Presentation only. Preserve the original message for copying, search and export.
export function labelPromptImages(text: string): string {
  return text.replace(/^\[local image\] (?:\/|[A-Za-z]:[\\/])[^\r\n]+$/gm, '[Image attachment]')
}
