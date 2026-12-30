// What a person can choose on this phone. No Nitro imports: the smoke runs it under Bun.

const CHOICES = {
  scheme: ['auto', 'light', 'dark'],
  textSize: ['small', 'normal', 'large'],
  startTab: ['sessions', 'activity', 'pulls', 'usage'],
  rowDetail: ['none', 'agent', 'folder'],
  whileRunning: ['steer', 'queue'],
  toolCalls: ['all', 'failed', 'none'],
  returnKey: ['newline', 'send'],
  transcribeOn: ['phone', 'computer'],
  alerts: ['off', 'needs', 'all'],
} as const
type Choices = { -readonly [Name in keyof typeof CHOICES]: (typeof CHOICES)[Name][number] }

export type Settings = Choices & {
  /** A transcript view; see api/look.ts. */
  view: string
  /** Let a view that has its own colours use them. */
  viewColors: boolean
  lightTheme: string
  darkTheme: string
  showActivity: boolean
  showPulls: boolean
  showUsage: boolean
  rowIcon: boolean
  rowTime: boolean
  groupByProject: boolean
  workingFirst: boolean
  /** Days before an idle session moves to Earlier. 0 never moves it. */
  earlierAfterDays: number
  /** Agents left out of the lists, by provider instance. */
  hiddenAgents: string[]
  reuseLastFolder: boolean
  openAtLastMessage: boolean
  resizePhotos: boolean
  streamHaptics: boolean
  keepAwake: boolean
  hideKeyboard: boolean
  /** Sessions in Spotlight and Siri's suggestions, which show their titles outside the app. */
  discoverable: boolean
  dictation: boolean
  /** A language tag, or empty for the phone's own language. */
  dictationLanguage: string
  sendAfterDictation: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  view: 'phone',
  viewColors: true,
  scheme: 'auto',
  lightTheme: 'brumby',
  darkTheme: 'brumby',
  textSize: 'normal',
  startTab: 'sessions',
  showActivity: true,
  showPulls: true,
  showUsage: true,
  rowIcon: true,
  rowTime: true,
  rowDetail: 'none',
  groupByProject: true,
  workingFirst: false,
  earlierAfterDays: 3,
  hiddenAgents: [],
  reuseLastFolder: false,
  whileRunning: 'steer',
  openAtLastMessage: false,
  toolCalls: 'all',
  resizePhotos: true,
  streamHaptics: false,
  keepAwake: false,
  returnKey: 'newline',
  hideKeyboard: false,
  discoverable: false,
  dictation: true,
  transcribeOn: 'phone',
  dictationLanguage: '',
  sendAfterDictation: false,
  alerts: 'off',
}

/** Settings stored by an older or newer app: what is missing or not understood keeps its default. */
export function readSettings(stored: string | undefined): Settings {
  let held: unknown
  try {
    held = JSON.parse(stored ?? '{}')
  } catch {
    return DEFAULT_SETTINGS
  }
  if (typeof held !== 'object' || held === null) return DEFAULT_SETTINGS
  const settings: Record<string, unknown> = { ...DEFAULT_SETTINGS }
  for (const [name, fallback] of Object.entries(DEFAULT_SETTINGS)) {
    const value = (held as Record<string, unknown>)[name]
    const choices = (CHOICES as Record<string, readonly string[] | undefined>)[name]
    const fits = Array.isArray(fallback)
      ? Array.isArray(value) && value.every((item) => typeof item === 'string')
      : choices
        ? choices.includes(value as string)
        : typeof value === typeof fallback
    if (fits) settings[name] = value
  }
  return settings as Settings
}
