import { iOS, type HybridObject } from 'nitro-core'
import type { View } from 'nitro-ui-renderer/hybrids'

export * from '#nitro/PhoneServices'

export type PhonePermission = 'granted' | 'denied' | 'undetermined'
/** A photo as base64, in a format agents read. */
export interface PickedImage {
  readonly name: string
  readonly mimeType: string
  readonly data: string
}
export type ControlRole = 'button' | 'toggle' | 'link' | 'header' | 'text'
export type Haptic = 'light' | 'success' | 'warning'

/** Alerts, dictation and small phone behaviours. iPhone only: Android has no implementation yet. */
@iOS({ language: 'swift', implementation: { className: 'HybridPhoneServices' } })
export declare class PhoneServices extends HybridObject {
  public constructor()

  notificationPermission(): Promise<PhonePermission>
  /** Asks once. After a refusal only the phone's settings can change it. */
  requestNotificationPermission(): Promise<PhonePermission>
  /** Shows an alert now, replacing an earlier one with the same id. A Focus can let only some kinds through. */
  notify(id: string, title: string, body: string, kind: string): void
  /** An alert with this id is not shown while the app is in front. Empty for none. */
  setQuietNotification(id: string): void
  /** Receives the id of a tapped alert, including the one that launched the app, and the places Siri opens. */
  setOnNotificationOpened(listener: (id: string) => void): void

  /**
   * Tells VoiceOver what a view is and dims it while pressed. An empty label reads the text inside the view.
   * Nitro UI has no accessibility props.
   */
  describeView(view: View, label: string, value: string, role: ControlRole, selected: boolean, disabled: boolean): void
  /** Names a text box for VoiceOver and gives it the phone's text size. */
  describeInput(view: View, label: string, fontSize: number): void
  /**
   * Holding the view offers to copy its text or read it aloud and, with `canUse`, hands it to `onUse`. It can also be
   * dragged into another app.
   */
  offerText(view: View, text: string, canUse: boolean, onUse: (text: string) => void): void
  /**
   * Colours parts of a label that shows exactly `text`: triples of start, end and 0xRRGGBBAA. Its size stays as it was.
   * Nitro UI's text has one colour, and goes back to it when its text, size or colour changes.
   */
  colorText(view: View, text: string, runs: number[]): void
  /** Reads aloud with the phone's own voices, in place of anything being read. */
  readAloud(text: string): void
  isReadingAloud(): boolean
  stopReadingAloud(): void
  /** Has VoiceOver say something that changed without a touch. */
  announce(text: string): void
  /** Body text against its standard size: 1 normally, about 3 at the largest accessibility size. */
  textScale(): number
  /** Whether Increase Contrast is on. */
  increasedContrast(): boolean
  /** How wide the part of the window after an iPhone Duo's fold is, also while it lies flat. 0 where no fold runs top to bottom. */
  widthAfterFold(): number
  setOnDisplayChanged(listener: () => void): void

  /** Which session is on screen, for "this session" said to Siri. The id is an alert's id; empty for none. */
  setOnscreenSession(id: string, title: string): void

  /** Lists the computer's sessions in Spotlight and lets Siri suggest them, or removes them. Turning it on again brings the list up to date. */
  setDiscoverable(enabled: boolean): void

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
