import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/AppPlatform'

/** What the app needs from the phone that Nitro UI does not have: secret storage and incoming links. */
@iOS({ language: 'swift', implementation: { className: 'HybridAppPlatform' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridAppPlatform' } })
export declare class AppPlatform extends HybridObject {
  public constructor()

  /** Reads a secret from the Keychain or Android Keystore, or `undefined` when there is none. */
  getSecureItem(key: string): string | undefined

  /** Stores a secret on this device only: it is in no backup and moves to no other phone. */
  setSecureItem(key: string, value: string): void

  removeSecureItem(key: string): void

  /** Receives `brumby://` links, including the one that launched the app. */
  setOpenURLListener(listener: (url: string) => void): void
}
