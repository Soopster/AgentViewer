// The colours of code, from the theme's own. No Nitro imports: the smoke measures their contrast.
import { CODE_KINDS, type CodeKind, type CodeRuns } from '../../../lib/codeRuns'
import type { Theme } from './brumby'

const channel = (color: string, at: number) => parseInt(color.slice(1 + at * 2, 3 + at * 2), 16)
const between = (a: string, b: string) =>
  `#${[0, 1, 2]
    .map((at) =>
      Math.round((channel(a, at) + channel(b, at)) / 2)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`

export function codeInk(theme: Theme): Record<CodeKind, string> {
  return {
    keyword: theme.accent,
    string: theme.good,
    number: theme.warn,
    comment: theme.muted,
    type: between(theme.warn, theme.text),
    function: between(theme.accent, theme.text),
    property: between(theme.good, theme.text),
    removed: theme.bad,
    added: theme.good,
  }
}

/** Runs with each kind as its colour, 0xRRGGBBAA, as the phone paints them. */
export function inkedRuns(runs: CodeRuns, theme: Theme): number[] {
  const ink = codeInk(theme)
  const colors = CODE_KINDS.map((kind) => parseInt(`${ink[kind].slice(1, 7)}ff`, 16))
  return runs.map((value, at) => (at % 3 === 2 ? colors[value]! : value))
}
