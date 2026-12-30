// "Open this file in the in-app editor", asked from outside it (a transcript
// card's ✎). Browser-safe. The request is kept until the editor takes it, so
// asking before the editor has mounted still lands once it does.

export type EditorOpenRequest = { path: string; line: number | null; at: number }

let pending: EditorOpenRequest | null = null
const listeners = new Set<() => void>()

export function requestEditorFile(path: string, line: number | null = null): void {
  pending = { path, line, at: Date.now() }
  for (const listener of [...listeners]) listener()
}

/** The waiting request, once: the editor that takes it clears it. */
export function takeEditorRequest(): EditorOpenRequest | null {
  const request = pending
  pending = null
  return request
}

export function subscribeEditorRequests(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
