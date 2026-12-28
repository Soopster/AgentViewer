import { iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/PhoneServices'

export type PhonePermission = 'granted' | 'denied' | 'undetermined'
/** A photo as base64, in a format agents read. */
export interface PickedImage {
  readonly name: string
  readonly mimeType: string
  readonly data: string
}
export type Haptic = 'light' | 'success' | 'warning'

/** Alerts, dictation and small phone behaviours. iPhone only: Android has no implementation yet. */
@iOS({ language: 'swift', implementation: { className: 'HybridPhoneServices' } })
export declare class PhoneServices extends HybridObject {
  public constructor()

  notificationPermission(): Promise<PhonePermission>
  /** Asks once. After a refusal only the phone's settings can change it. */
  requestNotificationPermission(): Promise<PhonePermission>
  /** Shows an alert now, replacing an earlier one with the same id. */
  notify(id: string, title: string, body: string): void
  /** An alert with this id is not shown while the app is in front. Empty for none. */
  setQuietNotification(id: string): void
  /** Receives the id of a tapped alert, including the one that launched the app. */
  setOnNotificationOpened(listener: (id: string) => void): void

  setKeepAwake(enabled: boolean): void
  haptic(kind: Haptic): void

  /**
   * Opens the photo picker, which needs no permission. Photos longer than `longestEdge` are scaled
   * down to it; 0 keeps their size. Empty when the person cancels.
   */
  pickImages(limit: number, longestEdge: number): Promise<PickedImage[]>

  microphonePermission(): PhonePermission
  /** Asks once. After a refusal only the phone's settings can change it. */
  requestMicrophonePermission(): Promise<PhonePermission>
  /** Records to a temporary file, for a computer to transcribe. */
  startRecording(): Promise<void>
  /** Ends the recording, deletes its file and gives back its audio. */
  finishRecording(): Promise<ArrayBuffer>
  cancelRecording(): void

  /** Whether speech in this language can be transcribed without leaving the phone. Empty is the phone's own language. */
  canTranscribeOnDevice(language: string): boolean
  /** Languages speech recognition knows, as `en-AU`. */
  dictationLanguages(): string[]
  /**
   * Transcribes on the phone until stopped, asking for the microphone if it has to. `onText` gets everything heard so
   * far. `onEnd` is called once, with a message when it failed and an empty string when it did not.
   * An empty language is the phone's own.
   */
  startDictation(language: string, onText: (text: string) => void, onEnd: (problem: string) => void): void
  /** Stops listening. The last words may still arrive before `onEnd`. */
  stopDictation(): void
}
