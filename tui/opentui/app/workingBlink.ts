import { ANIMATION_STEP_MS } from './animationClock'
import type { CellFrame } from './cellAnimation'
import { onBehaviorChange, workingPeriod } from './behavior'
import { useSyncExternalStore } from 'react'
import type { ViewActivityMarker } from '../../viewSpec'
import type { TuiThemePalette } from '../../theme'
import { mixHexColor } from './transcriptStyle'

/** Beat period of each animated marker. They all step on the animation clock, so N running tools cost one tick. */
const BEAT_PERIOD_MS: Record<Exclude<ViewActivityMarker, 'static'>, number> = {
  flash: 650,
  pulse: ANIMATION_STEP_MS,
  spinner: ANIMATION_STEP_MS,
  fill: 2 * ANIMATION_STEP_MS,
  dots: 300,
}

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const FILL_FRAMES = ['○', '◔', '◑', '◕', '●']
const DOTS_FRAMES = ['·', '•', '●', '•']
const PULSE_WEIGHTS = [0.55, 0.66, 0.79, 0.91, 1, 0.91, 0.79, 0.66]

/** How long one step of a marker takes, at the user's chosen speed. */
export function useWorkingPeriod(mode: ViewActivityMarker): number {
  const read = () => (mode === 'static' ? 0 : workingPeriod(BEAT_PERIOD_MS[mode]))
  return useSyncExternalStore(onBehaviorChange, read, read)
}

/** The one-cell glyph a mode draws on a beat. */
export function workingMarkerGlyph(mode: ViewActivityMarker, beat: number): string {
  switch (mode) {
    case 'spinner':
      return SPINNER_FRAMES[beat % SPINNER_FRAMES.length]!
    case 'fill':
      return FILL_FRAMES[beat % FILL_FRAMES.length]!
    case 'dots':
      return DOTS_FRAMES[beat % DOTS_FRAMES.length]!
    default:
      return '●'
  }
}

/** The looks a working marker steps through: flash and pulse move through amber and dim, the rest stay amber. */
export function workingMarkerFrames(mode: Exclude<ViewActivityMarker, 'static'>, theme: TuiThemePalette): CellFrame[] {
  const looks = { flash: 2, pulse: PULSE_WEIGHTS.length, spinner: SPINNER_FRAMES.length, fill: FILL_FRAMES.length, dots: DOTS_FRAMES.length }[mode]
  return Array.from({ length: looks }, (_, beat) => ({
    text: workingMarkerGlyph(mode, beat),
    fg:
      mode === 'flash'
        ? beat
          ? theme.dim
          : theme.amber
        : mode === 'pulse'
          ? (mixHexColor(theme.amber, theme.dim, PULSE_WEIGHTS[beat]!) ?? theme.amber)
          : theme.amber,
  }))
}
