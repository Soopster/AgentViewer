/** The results this browser has reviewed for a lead's conversation. `provider` is its instance id where it has one. */
export function readReviewedResults(provider: string, sessionId: string): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(`coordinator:seen:v1:${provider}:${sessionId}`) || '[]')
    return Array.isArray(stored) ? stored.filter((value): value is string => typeof value === 'string') : []
  } catch {
    return [] /* unreadable markers re-show results */
  }
}
