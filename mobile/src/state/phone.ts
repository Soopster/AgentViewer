import { AppPlatform, PhoneServices } from 'app-appplatform'
import { Platform } from 'nitro-ui-core'

export const platform = new AppPlatform()

/** Alerts, dictation, photos and vibration. Null on Android, which has no implementation yet. */
export const phone = Platform.OS === 'ios' ? new PhoneServices() : null
