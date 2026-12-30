// Brumby's own colours. No Nitro imports: the smoke measures their contrast.
export const dark = {
  screen: '#0c0c0e',
  card: '#19191d',
  raised: '#232328',
  border: '#36363d',
  text: '#f3f3f5',
  muted: '#a2a1ab',
  faint: '#6d6c76',
  accent: '#8ba6ff',
  primary: '#2f62ea',
  onPrimary: '#ffffff',
  user: '#26262b',
  good: '#4ccf94',
  warn: '#f0a35a',
  bad: '#ff7b76',
  dim: '#000000a6',
}
export const light: typeof dark = {
  screen: '#fbfbfb',
  card: '#f3f3f4',
  raised: '#e9e9ec',
  border: '#d9d9de',
  text: '#202024',
  muted: '#696871',
  faint: '#85848d',
  accent: '#2450d2',
  primary: '#265ee6',
  onPrimary: '#ffffff',
  user: '#eeeef0',
  good: '#13774a',
  warn: '#a54b13',
  bad: '#bf2626',
  dim: '#00000040',
}
export type Theme = typeof dark

/** The order colours are packed in (palettes.ts). `dim`, the shade behind a sheet, follows from the scheme. */
export const COLORS = [
  'screen',
  'card',
  'raised',
  'border',
  'text',
  'muted',
  'faint',
  'accent',
  'primary',
  'onPrimary',
  'user',
  'good',
  'warn',
  'bad',
] as const satisfies ReadonlyArray<keyof Theme>

export function unpackTheme(scheme: string, packed: string): Theme {
  const values = packed.split(' ')
  return { ...(Object.fromEntries(COLORS.map((name, at) => [name, `#${values[at]}`])) as Omit<Theme, 'dim'>), dim: (scheme === 'dark' ? dark : light).dim }
}
