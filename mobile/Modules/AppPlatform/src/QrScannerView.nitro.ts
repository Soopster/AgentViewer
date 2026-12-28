import { iOS } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/QrScannerView'

/** What the scanner is doing. `denied` needs the phone's settings; `unavailable` means it has no camera. */
export type QrScannerState = 'starting' | 'scanning' | 'denied' | 'unavailable'

/**
 * The back camera filling its frame, reporting the QR codes it reads. While it is `active` and on
 * screen it asks for the camera if it has to. iPhone only: Android has no implementation yet.
 */
@iOS({ language: 'swift', implementation: { className: 'HybridQrScannerView' } })
export declare class QrScannerView extends View {
  public constructor()
  active: boolean
  setOnScan(listener: ((text: string) => void) | undefined): void
  setOnState(listener: ((state: QrScannerState) => void) | undefined): void
}
