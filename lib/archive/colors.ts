// Series colours shared by both renderers, so one agent or project keeps its
// colour across the chart, the treemap and its legend. Mid-tones: readable on
// light and dark surfaces.
export const SERIES_COLORS = ['#5b9ee9', '#8b6bd9', '#d9a406', '#0aa58f', '#e8607a', '#2fa36b', '#e0823d', '#8a94a6'] as const

/** Okabe and Ito's palette, which stays apart under the common colour vision deficiencies. */
export const SAFE_SERIES_COLORS = ['#0072b2', '#e69f00', '#009e73', '#cc79a7', '#56b4e9', '#d55e00', '#f0e442', '#999999'] as const

let palette: readonly `#${string}`[] = SERIES_COLORS

/** Switches every chart drawn from here on. A renderer sets it from its saved choice. */
export const setColorBlindSafe = (safe: boolean) => {
  palette = safe ? SAFE_SERIES_COLORS : SERIES_COLORS
}

export const seriesColor = (index: number) => palette[((index % palette.length) + palette.length) % palette.length]
