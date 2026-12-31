import { registerCustomCSSVariableTheme, registerCustomTheme } from '@pierre/diffs'
import { codeScopes } from './codeThemeStyles'

// Workers cache syntax scopes. Changing the palette only repaints the mounted
// cards, preserving scroll, selections and in-progress conflict resolutions.
export const DIFF_CODE_THEME = 'brumby-code'
registerCustomCSSVariableTheme(DIFF_CODE_THEME, {})
registerCustomTheme(
  DIFF_CODE_THEME,
  async () => ({
    name: DIFF_CODE_THEME,
    appearance: 'dark' as const,
    cssVariables: { prefix: '--diffs-' },
    style: {
      'editor.foreground': 'foreground',
      'editor.background': 'background',
      syntax: Object.fromEntries(Object.keys(codeScopes).map((scope) => [scope, 'token-' + scope.replaceAll('.', '-')])),
    },
  }),
  'zed',
)
