import { onBehaviorChange, workingPeriod } from './behavior'
import { useSyncExternalStore } from 'react'
import type { ViewActivityMarker } from '../../viewSpec'
import type { TuiThemePalette } from '../../theme'
import { mixHexColor } from './transcriptStyle'

/** Beat period of each animated marker. Every marker of a mode shares one timer, so N running tools cost one tick. */
const BEAT_PERIOD_MS: Record<Exclude<ViewActivityMarker, 'static'>, number> = {
  flash: 650, pulse: 140, spinner: 100, fill: 220, dots: 300,
}

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const FILL_FRAMES = ['○', '◔', '◑', '◕', '●']
const DOTS_FRAMES = ['·', '•', '●', '•']
const PULSE_WEIGHTS = [0.55, 0.66, 0.79, 0.91, 1, 0.91, 0.79, 0.66]

type BeatStore = { subscribe: (listener: () => void) => () => void; getBeat: () => number }

function createBeatStore(periodMs: () => number): BeatStore & { retime: () => void } {
  const listeners = new Set<() => void>()
  let beat = 0
  let timer: ReturnType<typeof setInterval> | null = null
  const start = () => {
    timer = setInterval(() => {
      beat += 1
      for (const notify of listeners) notify()
    }, periodMs())
  }
  return {
    // A speed change restarts a running timer; an idle store reads the period when it next starts.
    retime() {
      if (!timer) return
      clearInterval(timer)
      start()
    },
    subscribe(listener) {
      listeners.add(listener)
      if (!timer) start()
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0 && timer) {
          clearInterval(timer)
          timer = null
        }
      }
    },
    getBeat: () => beat,
  }
}

const BEAT_STORES = Object.fromEntries(
  Object.entries(BEAT_PERIOD_MS).map(([mode, period]) => [mode, createBeatStore(() => workingPeriod(period))]),
) as Record<Exclude<ViewActivityMarker, 'static'>, BeatStore & { retime: () => void }>
onBehaviorChange(() => { for (const store of Object.values(BEAT_STORES)) store.retime() })

const noopSubscribe = () => () => {}
const zeroBeat = () => 0

/** The current beat of a marker mode; an inactive or static marker subscribes to nothing, so a settled card never re-renders. */
export function useWorkingBeat(mode: ViewActivityMarker, active: boolean): number {
  const store = active && mode !== 'static' ? BEAT_STORES[mode] : null
  return useSyncExternalStore(store ? store.subscribe : noopSubscribe, store ? store.getBeat : zeroBeat)
}

/** The one-cell glyph a mode draws on a beat. */
export function workingMarkerGlyph(mode: ViewActivityMarker, beat: number): string {
  switch (mode) {
    case 'spinner': return SPINNER_FRAMES[beat % SPINNER_FRAMES.length]!
    case 'fill': return FILL_FRAMES[beat % FILL_FRAMES.length]!
    case 'dots': return DOTS_FRAMES[beat % DOTS_FRAMES.length]!
    default: return '●'
  }
}

/** Glyph and colour of a working marker on a beat: flash and pulse move through amber and dim, the rest stay amber. */
export function workingMarkerFrame(mode: ViewActivityMarker, beat: number, theme: TuiThemePalette): { glyph: string; fg: string } {
  const glyph = workingMarkerGlyph(mode, beat)
  if (mode === 'flash') return { glyph, fg: beat % 2 === 0 ? theme.amber : theme.dim }
  if (mode === 'pulse') {
    const weight = PULSE_WEIGHTS[beat % PULSE_WEIGHTS.length]!
    return { glyph, fg: mixHexColor(theme.amber, theme.dim, weight) ?? theme.amber }
  }
  return { glyph, fg: theme.amber }
}
