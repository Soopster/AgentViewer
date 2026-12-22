import { ANIMATION_STEP_MS, useAnimationBeat } from './animationClock'
import { onBehaviorChange, workingPeriod } from './behavior'
import { useSyncExternalStore } from 'react'
import type { ViewActivityMarker } from '../../viewSpec'
import type { TuiThemePalette } from '../../theme'
import { mixHexColor } from './transcriptStyle'

/** Beat period of each animated marker. They all step on the animation clock, so N running tools cost one tick. */
const BEAT_PERIOD_MS: Record<Exclude<ViewActivityMarker, 'static'>, number> = {
  flash: 650, pulse: ANIMATION_STEP_MS, spinner: ANIMATION_STEP_MS, fill: 2 * ANIMATION_STEP_MS, dots: 300,
}

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const FILL_FRAMES = ['○', '◔', '◑', '◕', '●']
const DOTS_FRAMES = ['·', '•', '●', '•']
const PULSE_WEIGHTS = [0.55, 0.66, 0.79, 0.91, 1, 0.91, 0.79, 0.66]

/** The current beat of a marker mode; an inactive or static marker subscribes to nothing, so a settled card never re-renders. */
export function useWorkingBeat(mode: ViewActivityMarker, active: boolean): number {
  const moving = active && mode !== 'static'
  const read = () => moving ? workingPeriod(BEAT_PERIOD_MS[mode]) : 0
  return useAnimationBeat(useSyncExternalStore(onBehaviorChange, read, read), moving)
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
