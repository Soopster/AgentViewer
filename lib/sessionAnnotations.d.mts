export type SessionAnnotation = { labels: string[]; parent: string | null }
export function readAnnotations(): Record<string, SessionAnnotation>
export function labelSession(sessionId: string, add?: string[], options?: { remove?: string[]; replace?: boolean }): SessionAnnotation
export function setParent(sessionId: string, parent: string | null): SessionAnnotation
