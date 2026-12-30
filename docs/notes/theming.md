# Themes

## Theming

The host ships only `dark`, `light` (and the TUI's `terminal-palette`); every other theme is **data in a theme-pack plugin** (`plugins/themes-classic`, `-brand`, `-material`, `-terminal`), and mods can contribute them too (`themes` in `plugin.json`). A theme is `{ id, label, category, icon?, css?, rules?, tui? }`: `css` is Web CSS-variable declarations (the host wraps them in `[data-theme="<id>"]`), `rules` is bundled-plugin-only extra CSS (the `imessage` message list, the `terminal`/`paper` backdrops), `tui` is a whole 19-colour `palette` or five `swatch`es plus an optional menu label/description and `menu: 'omz'`.

- **Registries are runtime, not unions.** `Theme` and `TuiThemeMode` are `string`. `registerTheme` (`lib/themes.ts`) and `registerTuiPluginTheme` (`tui/opentui/app/themes.ts`) mutate `THEMES`/`THEME_META`/`THEME_GROUPS` (and the TUI's light/dark/omz lists) in place; `lib/plugins/themeContributions.ts` and `tui/opentui/shell/pluginThemes.ts` keep them in step with enabled plugins (registered while enabled, removed on disable/unload, only what changed is touched). Built-in ids cannot be replaced.
- **First paint uses a server stylesheet.** `app/themes.css/route.ts` serves every bundled theme (`lib/bundledThemeStyles.ts`), linked from `app/layout.tsx` under a content-hashed URL. The browser build drops the themes' `css`/`rules`/`tui` payloads from the manifests (`lib/build/strip-theme-payload-loader.cjs`; `css` becomes `SERVER_STYLED_THEME_CSS`), so client code must not read them. The layout's inline script sets `data-theme` and `data-theme-category`. Shared rules (`color-scheme`, native widgets) key on `[data-theme-category]`, never on lists of theme names — `applyTheme` sets it too.
- **A stored theme outlives its plugin.** An id nothing provides resolves to the light default and stays in `localStorage`/`tui.json`, so the choice returns when the plugin does. `tui/viewSpec.ts` does the same for plugin transcript views (`<plugin>.<view>`).
- **The TUI builds a plugin theme's palette the first time it is used** (`setPluginPalette` takes a function): correcting all of them at launch took 16ms, now 2ms.
- **Every theme is held to a contrast floor when it is painted** (`lib/themeReadability.ts`): a text, accent or tool colour below its floor on the theme's own backgrounds is moved away from them (darker on light, lighter on dark, same hue), in the Web stylesheet and the TUI palette alike; colours that pass are untouched. Lines and layers are nudged the same way, light and dark (`structureFixes`): a border that vanishes, a neutral `--border-2` dark enough to read as text (a coloured one is a chosen accent and kept), a hover layer or TUI diff band the eye cannot find; `high-contrast-*` keeps its hard lines. The built-ins in `globals.css`/`tui/theme.ts` are painted as written and must pass as written. `bun run themes:contrast` checks all of it (`--raw` shows the palettes before the floor).
- **Mod CSS is data, not code**: `css` is refused if it holds braces, `@`-rules, `url()`, backslashes or `<>`; mod theme ids are prefixed with the mod id; `rules` from a mod is ignored.
- **The desk keeps its own colours** (`DESK_COLORS` in `plugins/desk/tui/DeskView.tsx`); `THEME <GO>` only switches to the Bloomberg themes when `themes-classic` is on.
- Authoring guide: `.agents/skills/brumby-themes/SKILL.md`. Menus sort by label within each group (Web and TUI), never by registration order.
- `scripts/themeRegistrySmoke.ts` pins the registry, the mod parser, the plugin-manager headings and the packs (disabling `themes-brand` removes exactly its themes). Moving the built-ins out was verified by comparing every custom property of all 113 Web themes against the old stylesheet (0 differences of 3,834 values) and every TUI palette, label, description and group against the old tables (217 themes, 0 differences).

Register many themes inside `batchThemes()` (web) or `batchTuiThemes()` (terminal). Each registration rebuilds the menus otherwise, which made start-up slower with every theme added.

## A pack with its own menu category

`themeMenu: 'Wes Anderson'` in a manifest takes the pack's themes out of Light and Dark and gives them a category of their own, split into light and dark, in the web and terminal menus. The registries hold both halves as groups (`THEME_GROUPS`; ids `<pack>:light` and `<pack>:dark`), and a half with no themes is not offered. The phone always groups by pack (`scripts/mobileThemes.ts`).

`plugins/themes-wes-anderson/manifest.ts` is generated: change `scripts/wesAndersonThemes.ts`, then run `bun run themes:wes` and `bun run mobile:themes`. `themeRegistrySmoke` fails when it is out of date.

## The TUI theme can follow the terminal

OpenTUI infers `light`/`dark` from the terminal's answer to OSC 10/11 and re-asks when the
terminal reports an appearance change (`renderer.themeMode`, the `theme_mode` event). With
`themeFollowsTerminal` set in `tui.json` the root switches between two remembered themes, one per
side (`themeLight`, `themeDark`: the last theme picked by name from that group).

- **Following is the default only when no theme was ever stored.** A stored theme with no flag is
  a choice made before this existed, and it is kept.
- **Picking a theme by name turns following off**; Tab in the theme menu turns it back on.
- **A terminal that never answers changes nothing.** Until it answers, the stored theme is the
  last one it was seen in, which is why exit writes the flag together with the theme.

`themeFollowSmoke.tsx` plays the terminal's half on stdin (two mutations verified).

**`terminal-palette` (TERMINAL in the menu) is made of the terminal's own colours** —
`terminalPaletteTheme` in `tui/theme.ts`: the ANSI slots carry the accents, the surfaces are mixed
from the reported default pair, and an unreported slot falls back to the built-in theme of the same
lightness. It is asked for (`renderer.getPalette`) only once the theme is in use, and the root's
`palette` listener is what makes OpenTUI re-read the colours when the terminal changes them. Its
lightness depends on the terminal, so it heads whichever menu group it is on and every light/dark
test goes through `isLightThemeMode`, never `LIGHT_MODES`. The test renderer refuses palette
detection, so `terminalPaletteThemeSmoke.tsx` stubs the read and emits the event (two mutations
verified); the OSC exchange itself is OpenTUI's and is not covered here.
