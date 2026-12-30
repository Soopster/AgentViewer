import { sharedJson, type SharedJson } from './poll'

export const WEB_STARTUP_PATHS = ['/api/provider', '/api/plugins', '/api/sidebar-preferences', '/api/views', '/api/spaces'] as const
export type WebStartupPath = (typeof WEB_STARTUP_PATHS)[number]
export type WebStartupSnapshot = Partial<Record<WebStartupPath, SharedJson>>

export function createWebStartupReader() {
  let batch: Promise<WebStartupSnapshot | null> | undefined
  let expiresAt = 0
  const invalidated = new Set<WebStartupPath>()

  return {
    async read(path: WebStartupPath, maxAgeMs?: number): Promise<SharedJson> {
      if (invalidated.has(path)) return sharedJson(path, maxAgeMs)
      if (!batch && !expiresAt) {
        batch = sharedJson('/api/web/startup')
          .then(
            (response) => (response.ok ? (response.body as WebStartupSnapshot | null) : null),
            () => null,
          )
          .finally(() => {
            expiresAt = Date.now() + 10_000
            const expiry = setTimeout(() => {
              batch = undefined
            }, 10_000)
            if (typeof expiry === 'object') expiry.unref?.()
          })
      }
      // The selected reader and its view preferences may mount after Spaces restores.
      if (!expiresAt || Date.now() < expiresAt) {
        const result = (await batch)?.[path]
        if (!invalidated.has(path) && result?.ok) return result
      }
      return sharedJson(path, maxAgeMs)
    },
    invalidate(path: WebStartupPath) {
      invalidated.add(path)
    },
  }
}
