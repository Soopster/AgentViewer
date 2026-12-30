// Writes plugins/themes-wes-anderson/manifest.ts: `bun run themes:wes`, then `bun run mobile:themes`.
// `scripts/themeRegistrySmoke.ts` fails when the manifest is out of date.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { formatted } from './formatted'

export const WES_MANIFEST = fileURLToPath(new URL('../plugins/themes-wes-anderson/manifest.ts', import.meta.url))

/** Every palette on wesandersonpalettes.tumblr.com (by Present & Correct), newest first: id, name, post, and its swatches as sampled from the picture. */
export const WES_PALETTES: ReadonlyArray<readonly [id: string, label: string, post: string, swatches: string]> = [
  ['nescaffier', 'French Dispatch: Nescaffier', '611218007802396672', '#73a87c #c1bc78 #205d89 #cf784b'],
  ['newsroom', 'French Dispatch: Newsroom', '190786629500', '#5f8065 #881f24 #944c34 #bb9d79 #275066'],
  ['tracy', 'Isle of Dogs: Tracy Walker', '184134532240', '#eba2b6 #e7ccaf #292176 #e0bd59'],
  ['megasaki', 'Isle of Dogs: Megasaki', '172586941620', '#aa82a7 #9e2f28 #deb867 #110d0e #e3ced3 #948580'],
  ['alpha-dogs', 'Isle of Dogs: Alpha Dogs', '172304342835', '#ffd0bc #bd9184 #dc7c40 #412f2f #201718'],
  ['compartment', 'Darjeeling: Compartment', '160334044570', '#877b7b #7c5b76 #941504 #c9950d #bd6f6f'],
  ['chief-steward', 'Darjeeling: Chief Steward', '143938510215', '#b5b867 #ffea59 #b7dbdb #335b8e #6ca18f'],
  ['hennessey', 'Life Aquatic: Hennessey', '139482629630', '#deb058 #ce9486 #d4c5b2 #c9573c #77674e'],
  ['social-services', 'Moonrise: Social Services', '137096576550', '#313167 #747b74 #b66e56 #a33a36 #fee7a3'],
  ['royal', 'Tenenbaums: Royal', '129921576355', '#fe6d7e #f19167 #e8aa9d #3d1f1f #fcded4'],
  ['team-zissou', 'Life Aquatic: Team Zissou', '125170837755', '#9dadc4 #ebe85d #6cafcc #af9e73 #c9c6d7'],
  ['madame-d', 'Grand Budapest: Madame D.', '122169507295', '#e7a396 #9f295d #d9a34b #ecd1ca #430e00'],
  ['inlet', 'Moonrise: Inlet', '118877161325', '#cb654f #d3b1a7 #cfcb9c #8cbea3 #dfba47'],
  ['concierge', 'Rushmore: Concierge', '117849683385', '#c68006 #642e68 #fff7c9 #a9902b #2a1824'],
  ['khaki-scouts', 'Moonrise: Khaki Scouts', '116909186645', '#e69ea1 #ded9a2 #f6c83e #4d5b28 #db4372 #b77e60'],
  ['tenenbaums', 'Tenenbaums: Family', '115124780615', '#cebac6 #9f4f5c #c3bab5 #2d2e67 #dadbdd'],
  ['mendls', 'Grand Budapest: Mendl’s', '112305028860', '#ffe2c4 #314856 #ecbbad #798881 #9d5141 #a67f48'],
  ['supermarket', 'Fantastic Mr. Fox: Supermarket', '110716093015', '#e8c95d #d16b54 #a9d8c8 #433447 #b9b09f'],
  ['itinerary', 'Darjeeling: Itinerary', '109980167015', '#dde8e0 #749ca8 #f9e0a8 #bc5e21 #8b8378'],
  ['belafonte', 'Life Aquatic: Belafonte', '109568074320', '#433022 #235135 #f3d28f #7b6da8 #c5a495'],
  ['faint-glimmers', 'Grand Budapest: Faint Glimmers', '109473911685', '#ffb5a0 #fcd5c4 #9e1906 #370c03'],
  ['mr-fox', 'Fantastic Mr. Fox: Mr. Fox', '80149872170', '#f8e03e #a45e60 #541f0f #cd8b34 #e7d2b7'],
  ['brothers', 'Darjeeling: Brothers', '80149649946', '#aea8a8 #cc9e02 #95796d #ad6e45'],
  ['epitaph', 'Tenenbaums: Epitaph', '79957796915', '#89b151 #f4ddbe #715a38 #201a02'],
  ['zissou', 'Life Aquatic: Steve Zissou', '79956949771', '#01abe9 #1b346c #f54b1a #e5c39e #c3ced0'],
  ['coming-soon', 'Moonrise: Coming Soon', '79956897654', '#8d9876 #cbb345 #609f80 #4b574d #af420a'],
  ['lobby', 'Grand Budapest: Lobby', '79784389334', '#f1bb7b #fd6467 #5b1a18 #d67236'],
  ['suzy', 'Moonrise: Suzy', '79783357790', '#f3df6c #ceab07 #d5d5d3 #24281a'],
  ['margot', 'Tenenbaums: Margot', '79641785036', '#899da4 #c93312 #faefd1 #dc863b'],
  ['binoculars', 'Moonrise: Binoculars', '79641731527', '#798e87 #c27d38 #ccc591 #29211f'],
  ['cavalcanti', 'Castello Cavalcanti', '79348553036', '#d8b70a #02401b #a2a475 #81a88d #972d15'],
  ['mendls-heaven', 'Grand Budapest: Mendl’s Heaven', '79348206200', '#e6a0c4 #c6cdf7 #d8a499 #7294d4'],
  ['map', 'Moonrise: Map', '79263667140', '#85d4e3 #f4b5bd #9c964a #cdc08c #fad77b'],
  ['chevalier', 'Hotel Chevalier', '79263620764', '#446455 #fdd262 #d3dddc #c7b19c'],
]

type Lch = { l: number; c: number; h: number }
const linear = (part: number) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)
const gamma = (part: number) => (part <= 0.0031308 ? part * 12.92 : 1.055 * part ** (1 / 2.4) - 0.055)

/** To OKLCH, where equal steps of lightness look equal. */
function toLch(hex: string): Lch {
  const [r, g, b] = [1, 3, 5].map((at) => linear(Number.parseInt(hex.slice(at, at + 2), 16) / 255)) as [number, number, number]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(x, y), h: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360 }
}

/** Back to a screen colour, with less colour where the screen cannot show as much. */
function toHex({ l, c, h }: Lch): string {
  for (let chroma = c; ; chroma = Math.max(0, chroma - 0.004)) {
    const x = chroma * Math.cos((h * Math.PI) / 180),
      y = chroma * Math.sin((h * Math.PI) / 180)
    const L = (l + 0.3963377774 * x + 0.2158037573 * y) ** 3,
      M = (l - 0.1055613458 * x - 0.0638541728 * y) ** 3,
      S = (l - 0.0894841775 * x - 1.291485548 * y) ** 3
    const parts = [
      4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
      -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
      -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
    ].map(gamma)
    if (chroma === 0 || parts.every((part) => part >= -0.0005 && part <= 1.0005))
      return `#${parts
        .map((part) =>
          Math.round(Math.min(1, Math.max(0, part)) * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')}`
  }
}

const mix = (a: string, b: string, share: number) =>
  `#${[1, 3, 5]
    .map((at) =>
      Math.round(Number.parseInt(a.slice(at, at + 2), 16) * (1 - share) + Number.parseInt(b.slice(at, at + 2), 16) * share)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
const turn = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

export type WesPalette = Record<
  | 'bg'
  | 'surface'
  | 'surface2'
  | 'surface3'
  | 'diffAddBg'
  | 'diffRemoveBg'
  | 'diffMetaBg'
  | 'border'
  | 'border2'
  | 'text'
  | 'muted'
  | 'dim'
  | 'violet'
  | 'cyan'
  | 'green'
  | 'red'
  | 'amber'
  | 'pink'
  | 'userBg',
  string
>

/** Paper and ink take their tint from the palette's lightest and darkest swatches; everything coloured is a swatch, or a tone beside them. */
export function wesPalette(swatches: readonly string[], category: 'light' | 'dark'): { palette: WesPalette; accents: string[] } {
  const colors = swatches.map((hex) => ({ hex, ...toLch(hex) }))
  const byLight = [...colors].sort((a, b) => b.l - a.l)
  const vivid = colors.filter((color) => color.c >= 0.035 && color.l >= 0.3).sort((a, b) => b.c - a.c)
  const pale = byLight.find((color) => color.c >= 0.012) ?? byLight[0]!,
    deep = byLight.findLast((color) => color.c >= 0.008) ?? byLight.at(-1)!
  const lead = vivid[0]!
  const second = vivid.slice(1).sort((a, b) => Math.min(turn(b.h, lead.h), 90) * b.c - Math.min(turn(a.h, lead.h), 90) * a.c)[0] ?? lead
  const accents = [lead.hex, second.hex, ...vivid.filter((color) => color !== lead && color !== second).map((color) => color.hex)]
  const tone = Math.min(0.13, Math.max(0.08, vivid.reduce((sum, color) => sum + color.c, 0) / vivid.length))
  /** The swatch that already means this, or a tone of the palette's strength where none does. */
  const meaning = (hue: number, reach: number) =>
    vivid.filter((color) => color.c >= 0.05 && turn(color.h, hue) <= reach).sort((a, b) => turn(a.h, hue) - turn(b.h, hue))[0]?.hex ??
    toHex({ l: category === 'light' ? 0.55 : 0.72, c: tone, h: hue })
  const green = meaning(148, 30),
    red = meaning(26, 14),
    amber = meaning(80, 18)
  const ground = category === 'light' ? pale : deep,
    ink = category === 'light' ? deep : pale
  const paper = (l: number, most: number) => toHex({ l, c: Math.min(ground.c, most), h: ground.h })
  const print = (l: number, most: number) => toHex({ l, c: Math.min(ink.c, most), h: ink.h })
  const [bg, surface, surface2, surface3, border] =
    category === 'light'
      ? [paper(0.972, 0.018), paper(0.95, 0.026), paper(0.925, 0.036), paper(0.89, 0.048), paper(0.85, 0.052)]
      : [paper(0.19, 0.034), paper(0.225, 0.04), paper(0.262, 0.046), paper(0.31, 0.052), paper(0.355, 0.054)]
  const [text, muted, dim] =
    category === 'light' ? [print(0.26, 0.05), print(0.43, 0.05), print(0.56, 0.045)] : [print(0.94, 0.03), print(0.79, 0.04), print(0.64, 0.045)]
  const wash = category === 'light' ? 0.2 : 0.22
  return {
    accents,
    palette: {
      bg,
      surface,
      surface2,
      surface3,
      border,
      border2: mix(border, lead.hex, 0.6),
      text,
      muted,
      dim,
      diffAddBg: mix(bg, green, wash),
      diffRemoveBg: mix(bg, red, wash),
      diffMetaBg: mix(bg, second.hex, wash),
      violet: lead.hex,
      cyan: second.hex,
      green,
      red,
      amber,
      pink: accents[2] ?? red,
      userBg: mix(bg, second.hex, category === 'light' ? 0.22 : 0.2),
    },
  }
}

export const WES_THEMES = WES_PALETTES.flatMap(([id, label, , swatches]) =>
  (['light', 'dark'] as const).map((category) => {
    const { palette: p, accents } = wesPalette(swatches.split(' '), category)
    const tool = (at: number) => accents[at % accents.length]!
    const css = `--bg: ${p.bg}; --surface: ${p.surface}; --surface-2: ${p.surface2}; --surface-3: ${p.surface3}; --border: ${p.border}; --border-2: ${p.border2}; --text: ${p.text}; --text-2: ${p.muted}; --text-3: ${p.dim}; --violet: ${p.violet}; --violet-glow: color-mix(in srgb, ${p.violet} 16%, transparent); --cyan: ${p.cyan}; --cyan-glow: color-mix(in srgb, ${p.cyan} 14%, transparent); --green: ${p.green}; --red: ${p.red}; --amber: ${p.amber}; --t-bash: ${tool(0)}; --t-edit: ${p.green}; --t-write: ${tool(1)}; --t-read: ${tool(2)}; --t-grep: ${tool(3)}; --t-glob: ${tool(4)}; --t-agent: ${p.pink}; --t-other: ${p.dim};`
    return {
      id: `wes-${id}-${category}`,
      label: `${label} ${category === 'light' ? 'Light' : 'Dark'}`,
      category,
      icon: category === 'light' ? '☀' : '☾',
      css,
      tui: { palette: p, description: `Wes Anderson, ${label}` },
    }
  }),
)

export function wesManifestSource(): string {
  const themes = WES_THEMES.map(
    ({ id, label, category, icon, css, tui }) =>
      `    { id: ${JSON.stringify(id)}, label: ${JSON.stringify(label)}, category: "${category}", icon: "${icon}", css: ${JSON.stringify(css)}, tui: ${JSON.stringify(tui)} },`,
  )
  return formatted(
    WES_MANIFEST,
    `// GENERATED by scripts/wesAndersonThemes.ts. Run \`bun run themes:wes\`.
import { PLUGIN_API_VERSION, type PluginManifest } from '../../lib/plugins/types'

export const manifest = {
  apiVersion: PLUGIN_API_VERSION, id: 'themes-wes-anderson', title: "Wes Anderson themes",
  description: "Every palette from wesandersonpalettes.tumblr.com by Present & Correct, each in light and dark.",
  group: 'Themes', themeMenu: 'Wes Anderson', renderers: ['web', 'tui'], stateVersion: 1, surfaces: [], commands: [],
  themes: [
${themes.join('\n')}
  ],
} as const satisfies PluginManifest
`,
  )
}

if (import.meta.main) writeFileSync(WES_MANIFEST, wesManifestSource())
