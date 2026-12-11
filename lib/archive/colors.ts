// Series colours shared by both renderers, so one agent or project keeps its
// colour across the chart, the treemap and its legend. Mid-tones: readable on
// light and dark surfaces.
export const SERIES_COLORS = ['#5b9ee9', '#8b6bd9', '#d9a406', '#0aa58f', '#e8607a', '#2fa36b', '#e0823d', '#8a94a6'] as const

export const seriesColor = (index: number) => SERIES_COLORS[((index % SERIES_COLORS.length) + SERIES_COLORS.length) % SERIES_COLORS.length]
