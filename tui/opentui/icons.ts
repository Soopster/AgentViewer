import type { ViewIconSet } from '../viewSpec'

// Nerd Fonts v3. Keep these BMP glyphs single-cell in both OpenTUI width modes.
export const NERD_FONT_ICONS = {
  repository: '\uf126',
  session: '\uf075',
  'new-session': '\uf067',
  files: '\uf07c',
  processes: '\uf120',
  'index-search': '\uf002',
  editor: '\uf044',
  'pull-requests': '\uea64',
  github: '\uf09b',
  checkpoints: '\uf017',
  analytics: '\uf080',
  attention: '\uf071',
  commands: '\uf0c9',
  waiting: '\uf252',
  updated: '\uf021',
  success: '\uf00c',
  // The session rail's open marks: on screen here (eye), open in another workspace (the way out to it).
  'open-here': '\uf06e',
  'open-elsewhere': '\uf08e',
  error: '\uf00d',
  system: '\uf05a',
  prompt: '\uf054',
  model: '\uf2db',
  effort: '\uf0e7',
  folder: '\uf07b',
  layout: '\uf00a',
  expand: '\uf065',
  restore: '\uf066',
  detach: '\uf08e',
  dock: '\uf2d2',
  dropdown: '\uf0d7',
  'chevron-down': '\uf078',
  team: '\uf0c0',
  pin: '\uf08d',
  'pin-outline': '\uf006',
  more: '\uf141',
  sort: '\uf0dc',
  popup: '\uf2d0',
  'powerline-end': '\ue0b0',
  'powerline-start': '\ue0b2',
  'bubble-start': '\ue0b6',
  'bubble-end': '\ue0b4',
  'slant-start': '\ue0ba',
  'slant-end': '\ue0bc',
  'pixel-start': '\ue0c7',
  'pixel-end': '\ue0c6',
  'flame-start': '\ue0c2',
  'flame-end': '\ue0c0',
  // Trees, files and source control. Every codepoint here was checked against a patched
  // Nerd Font's own glyph names (fa-*, oct-*, dev-*, seti-*): a wrong guess renders as some
  // other icon, with no error.
  'tree-open': '\uf0d7',
  'tree-closed': '\uf0da',
  file: '\uf4a5',
  'folder-open': '\uf07c',
  branch: '\ue725',
  commit: '\ue729',
  merge: '\ue727',
  tag: '\uf02b',
  stash: '\uf187',
  remote: '\uf0c2',
  worktree: '\uf1bb',
  submodule: '\uf414',
  history: '\uf1da',
  filter: '\uf0b0',
  ahead: '\uf062',
  behind: '\uf063',
  diff: '\uf440',
  added: '\uf457',
  removed: '\uf458',
  modified: '\uf459',
  renamed: '\uf45a',
  question: '\uf420',
  running: '\uf111',
  idle: '\uf10c',
  play: '\uf04b',
  stop: '\uf04d',
  tasks: '\uf0ae',
  bookmark: '\uf02e',
  checked: '\uf14a',
  unchecked: '\uf096',
  trash: '\uf1f8',
  link: '\uf0c1',
  agent: '\uec20',
  user: '\uf415',
  clock: '\uf43a',
  settings: '\uf013',
  'arrow-right': '\uf061',
  'arrow-left': '\uf060',
  snooze: '\uf186',
  'angle-double-right': '\uf101',
} as const

export type TuiIconName = keyof typeof NERD_FONT_ICONS

/**
 * Segment separators, one family per Oh My Posh theme style: agnoster's arrows,
 * atomic/bubbles' diamonds, blue-owl's slants, slimfat's pixels and nu4a's flames.
 * `joined` segments butt against each other; a diamond is capped on both sides.
 */
export const SEGMENT_CAPS = {
  powerline: { left: NERD_FONT_ICONS['powerline-start'], right: NERD_FONT_ICONS['powerline-end'], joined: true },
  diamond: { left: NERD_FONT_ICONS['bubble-start'], right: NERD_FONT_ICONS['bubble-end'], joined: false },
  slant: { left: NERD_FONT_ICONS['slant-start'], right: NERD_FONT_ICONS['slant-end'], joined: true },
  pixel: { left: NERD_FONT_ICONS['pixel-start'], right: NERD_FONT_ICONS['pixel-end'], joined: true },
  flame: { left: NERD_FONT_ICONS['flame-start'], right: NERD_FONT_ICONS['flame-end'], joined: true },
} as const

export type SegmentCaps = (typeof SEGMENT_CAPS)[keyof typeof SEGMENT_CAPS]

/** The separators an icon set draws between toolbar segments, or null for a flat set. */
export function iconSetSegmentCaps(iconSet: ViewIconSet | undefined): SegmentCaps | null {
  return iconSet && iconSet in SEGMENT_CAPS ? SEGMENT_CAPS[iconSet as keyof typeof SEGMENT_CAPS] : null
}

export function tuiIcon(iconSet: ViewIconSet | undefined, name: keyof typeof NERD_FONT_ICONS, fallback: string): string {
  // A name with no icon (one cast to fit, or from a plugin newer than this table) keeps its own glyph.
  return iconSet && iconSet !== 'standard' ? (NERD_FONT_ICONS[name] ?? fallback) : fallback
}

const CONTROL_ICONS: Readonly<Partial<Record<string, keyof typeof NERD_FONT_ICONS>>> = {
  '×': 'error',
  '≡': 'commands',
  '⊞': 'layout',
  '⊠': 'layout',
  '↗': 'expand',
  '⤢': 'expand',
  '▣': 'expand',
  '▭': 'restore',
  '⧉': 'detach',
  '⇥': 'dock',
  '▾': 'dropdown',
  '+': 'new-session',
  '★': 'pin',
  '☆': 'pin-outline',
  '✓': 'success',
  '⋯': 'more',
}

/**
 * The glyphs the app draws in Standard, and what each becomes in a Nerd Font set. One table,
 * so every surface (Git, the editor, Coordinator, pull requests, popovers) draws the same
 * thing for the same meaning. A glyph not listed is drawn as it is.
 */
const GLYPH_ICONS: Readonly<Partial<Record<string, TuiIconName>>> = {
  ...CONTROL_ICONS,
  '▼': 'tree-open',
  '▽': 'tree-open',
  '▶': 'tree-closed',
  '▸': 'tree-closed',
  '►': 'tree-closed',
  '▷': 'tree-closed',
  '◀': 'arrow-left',
  '◂': 'arrow-left',
  '→': 'arrow-right',
  '←': 'arrow-left',
  '✔': 'success',
  '✗': 'error',
  '✘': 'error',
  '⚠': 'attention',
  '▲': 'attention',
  '●': 'running',
  '○': 'idle',
  '◌': 'idle',
  '◆': 'pin',
  '◇': 'pin-outline',
  '⎇': 'branch',
  '⌕': 'index-search',
  '⌘': 'commands',
  '↑': 'ahead',
  '⇡': 'ahead',
  '↓': 'behind',
  '⇣': 'behind',
  '±': 'diff',
  '⧗': 'waiting',
  '⏳': 'waiting',
  '↻': 'updated',
  '⟳': 'updated',
  '☐': 'unchecked',
  '☑': 'checked',
  '■': 'stop',
  '▪': 'stop',
  '☾': 'snooze',
  '◷': 'waiting',
  '›': 'prompt',
  '»': 'angle-double-right',
  '?': 'question',
  '◉': 'running',
  '◐': 'waiting',
  '✕': 'error',
  '✖': 'error',
  '⑂': 'repository',
  '❯': 'prompt',
}

/** The icon set's form of a Standard glyph (`▼`, `✓`, `⚠`, `⎇` …); the glyph itself in Standard or when unknown. */
export function tuiGlyph(iconSet: ViewIconSet | undefined, glyph: string): string {
  if (!iconSet || iconSet === 'standard') return glyph
  const name = GLYPH_ICONS[glyph]
  return name ? NERD_FONT_ICONS[name] : glyph
}

/** A line's leading status glyph (after indentation) in the icon set, for rows built as plain text. */
export function tuiLeadingGlyph(iconSet: ViewIconSet | undefined, line: string): string {
  if (!iconSet || iconSet === 'standard') return line
  return line.replace(/^(\s*)(\S)(?=\s)/u, (match, spaces: string, glyph: string) =>
    GLYPH_ICONS[glyph] && glyph !== '?' ? spaces + tuiGlyph(iconSet, glyph) : match,
  )
}

/** A tree row's fold marker. */
export function tuiTreeMarker(iconSet: ViewIconSet | undefined, open: boolean): string {
  return tuiIcon(iconSet, open ? 'tree-open' : 'tree-closed', open ? '▼' : '▶')
}

/** Git's status letter as an icon (M A D R ? U); the letter in Standard. */
export function tuiGitStatusIcon(iconSet: ViewIconSet | undefined, status: string): string {
  if (!iconSet || iconSet === 'standard') return status
  const letter = status.trim().charAt(0).toUpperCase()
  const name: TuiIconName | null =
    letter === 'M'
      ? 'modified'
      : letter === 'A'
        ? 'added'
        : letter === 'D'
          ? 'removed'
          : letter === 'R' || letter === 'C'
            ? 'renamed'
            : letter === '?'
              ? 'question'
              : letter === 'U'
                ? 'attention'
                : null
  return name ? status.replace(status.trim().charAt(0), NERD_FONT_ICONS[name]) : status
}

// File types by extension (seti/dev glyphs, as editors' file trees draw them).
const FILE_TYPE_ICONS: Readonly<Record<string, string>> = {
  ts: '\ue628',
  mts: '\ue628',
  cts: '\ue628',
  tsx: '\ue625',
  jsx: '\ue625',
  js: '\ue60c',
  mjs: '\ue60c',
  cjs: '\ue60c',
  json: '\ue80b',
  jsonc: '\ue80b',
  md: '\ue609',
  mdx: '\ue609',
  css: '\ue614',
  scss: '\ue603',
  sass: '\ue603',
  html: '\ue60e',
  htm: '\ue60e',
  py: '\ue606',
  go: '\ue627',
  rs: '\ue68b',
  java: '\ue66d',
  kt: '\ue634',
  swift: '\ue699',
  rb: '\ue605',
  php: '\ue608',
  c: '\ue649',
  h: '\ue649',
  cpp: '\ue646',
  cc: '\ue646',
  hpp: '\ue646',
  lua: '\ue620',
  vue: '\ue6a0',
  svg: '\ue698',
  png: '\ue60d',
  jpg: '\ue60d',
  jpeg: '\ue60d',
  gif: '\ue60d',
  webp: '\ue60d',
  ico: '\ue60d',
  sh: '\ue691',
  bash: '\ue691',
  zsh: '\ue691',
  fish: '\ue691',
  yml: '\ue6a8',
  yaml: '\ue6a8',
  toml: '\ue6b2',
  xml: '\ue619',
  csv: '\ue64a',
  txt: '\ue64e',
  log: '\ue64e',
  lock: '\ue672',
  sql: '\ue7c4',
  db: '\ue64d',
  sqlite: '\ue7c4',
  zip: '\ue6aa',
  gz: '\ue6aa',
  tgz: '\ue6aa',
  pdf: '\ue67d',
  ttf: '\ue659',
  otf: '\ue659',
  woff: '\ue659',
  woff2: '\ue659',
}
const FILE_NAME_ICONS: Readonly<Record<string, string>> = {
  'package.json': '\ue71e',
  'package-lock.json': '\ue71e',
  'pnpm-lock.yaml': '\ue865',
  'bun.lock': '\ue672',
  dockerfile: '\ue650',
  makefile: '\ue673',
  license: '\ue60a',
  '.gitignore': '\ue65d',
  '.gitattributes': '\ue702',
  'tsconfig.json': '\ue69d',
  'readme.md': '\ue66a',
}

/** A file or directory's icon for a tree row; `''` in Standard (trees there draw no icon). */
export function tuiFileIcon(iconSet: ViewIconSet | undefined, name: string, kind: 'file' | 'dir' = 'file', open = false): string {
  if (!iconSet || iconSet === 'standard') return ''
  if (kind === 'dir') return NERD_FONT_ICONS[open ? 'folder-open' : 'folder']
  const base = name.split(/[\\/]/).pop()!.toLowerCase()
  if (FILE_NAME_ICONS[base]) return FILE_NAME_ICONS[base]!
  if (base.startsWith('.env')) return NERD_FONT_ICONS.settings
  const dot = base.lastIndexOf('.')
  return (dot > 0 ? FILE_TYPE_ICONS[base.slice(dot + 1)] : undefined) ?? NERD_FONT_ICONS.file
}

/** Only translate a control's leading decoration, leaving its text and key hints intact. */
export function tuiControlLabel(iconSet: ViewIconSet, label: string): string {
  if (iconSet === 'standard') return label
  return label.replace(/^(\s*)(\S)(?=\s|$)/, (prefix, spaces: string, glyph: string) => {
    const name = CONTROL_ICONS[glyph]
    return name ? spaces + tuiIcon(iconSet, name, glyph) : prefix
  })
}
