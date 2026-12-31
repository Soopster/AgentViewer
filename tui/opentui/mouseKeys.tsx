/** @jsxImportSource @opentui/react */
import { actionPointer } from './pointer'
// Mouse for every keyboard affordance. A popover advertises its keys in a hint
// line ("r refresh · ⏎ open · esc close") and its tabs as "1 Overview 2 Inbox";
// these primitives draw the same text and turn a click on it into the keystroke
// it names, so a surface gains the mouse without a second action table that
// could drift from its key handler.
//
// Where the keystroke goes: the nearest `KeyDispatchProvider` (a plugin surface
// host gives its own view's handler, so a click in an unfocused window reaches
// that window), else the root key handler, which routes it exactly as a real
// key would be routed.
import { createContext, memo, useContext, useState, type ReactNode } from 'react'
import type { TuiThemePalette } from '../theme'

export type SyntheticKey = { name: string; sequence: string; ctrl: boolean; shift: boolean; meta: boolean; option: boolean }
export type KeyDispatch = (key: SyntheticKey) => void

let rootDispatch: KeyDispatch | null = null
/** The root registers its key handler here; anything without a provider dispatches through it. */
export function registerRootKeyDispatch(dispatch: KeyDispatch | null): void {
  rootDispatch = dispatch
}
export function dispatchRootKey(key: SyntheticKey): void {
  rootDispatch?.(key)
}

const KeyDispatchContext = createContext<KeyDispatch | null>(null)
export function KeyDispatchProvider({ dispatch, children }: { dispatch: KeyDispatch; children: ReactNode }) {
  return <KeyDispatchContext.Provider value={dispatch}>{children}</KeyDispatchContext.Provider>
}
/** Dispatch into the surface this component is drawn in (or the root). */
export function useKeyDispatch(): KeyDispatch {
  const scoped = useContext(KeyDispatchContext)
  return scoped ?? dispatchRootKey
}

const ARROWS: Record<string, string> = { '←': 'left', '→': 'right', '↑': 'up', '↓': 'down' }
const NAMED: Record<string, [string, string]> = {
  enter: ['return', '\r'],
  return: ['return', '\r'],
  '⏎': ['return', '\r'],
  '↵': ['return', '\r'],
  '⌤': ['return', '\r'],
  esc: ['escape', '\x1b'],
  escape: ['escape', '\x1b'],
  '⎋': ['escape', '\x1b'],
  tab: ['tab', '\t'],
  '⇥': ['tab', '\t'],
  space: ['space', ' '],
  '␣': ['space', ' '],
  bksp: ['backspace', '\x7f'],
  backspace: ['backspace', '\x7f'],
  '⌫': ['backspace', '\x7f'],
  del: ['delete', ''],
  delete: ['delete', ''],
  pgup: ['pageup', ''],
  pgdn: ['pagedown', ''],
  dn: ['pagedown', ''],
  'page up': ['pageup', ''],
  'page down': ['pagedown', ''],
  pageup: ['pageup', ''],
  pagedown: ['pagedown', ''],
  home: ['home', ''],
  end: ['end', ''],
  up: ['up', ''],
  down: ['down', ''],
  left: ['left', ''],
  right: ['right', ''],
}
const key = (name: string, sequence: string, extra: Partial<SyntheticKey> = {}): SyntheticKey => ({
  name,
  sequence,
  ctrl: false,
  shift: false,
  meta: false,
  option: false,
  ...extra,
})

/** The keystroke a hint's key label names, or null when it names none (a range like `1-7`, a word). */
export function keyFromLabel(label: string): SyntheticKey | null {
  const raw = label.trim()
  if (!raw) return null
  const lower = raw.toLowerCase()
  // Capitalised, these read as the first word of a sentence ("Delete run?").
  if (raw === 'Delete' || raw === 'End' || raw === 'Home') return null
  if (NAMED[lower]) return key(NAMED[lower]![0], NAMED[lower]![1])
  if (NAMED[raw]) return key(NAMED[raw]![0], NAMED[raw]![1])
  if (ARROWS[raw]) return key(ARROWS[raw]!, '')
  if (/^F([1-9]|1[0-2])$/.test(raw)) return key(raw.toLowerCase(), '')
  const shifted = raw.startsWith('⇧') ? raw.slice(1) : raw.toLowerCase().startsWith('shift+') ? raw.slice(6) : null
  if (shifted !== null) {
    if (ARROWS[shifted]) return key(ARROWS[shifted]!, '', { shift: true })
    if (NAMED[shifted.toLowerCase()]) return key(NAMED[shifted.toLowerCase()]![0], NAMED[shifted.toLowerCase()]![1], { shift: true })
    if (/^[a-z]$/i.test(shifted)) return key(shifted.toLowerCase(), shifted.toUpperCase(), { shift: true })
    return null
  }
  const ctrl =
    raw.startsWith('⌃') || (raw.startsWith('^') && raw.length === 2) ? raw.slice(1) : /^(ctrl|c)[+-]/i.test(raw) ? raw.replace(/^(ctrl|c)[+-]/i, '') : null
  if (ctrl !== null && /^[a-z]$/i.test(ctrl)) {
    const letter = ctrl.toLowerCase()
    return key(letter, String.fromCharCode(letter.charCodeAt(0) - 96), { ctrl: true })
  }
  const alt = /^(alt|opt|option|meta)[+-]/i.test(raw) ? raw.replace(/^(alt|opt|option|meta)[+-]/i, '') : null
  if (alt !== null && [...alt].length === 1) return key(alt.toLowerCase(), alt, { meta: true, option: true })
  if (raw.startsWith('⌥') && [...raw.slice(1)].length === 1) return key(raw.slice(1).toLowerCase(), raw.slice(1), { meta: true, option: true })
  if ([...raw].length === 1) {
    if (/[A-Z]/.test(raw)) return key(raw.toLowerCase(), raw, { shift: true })
    return key(raw === ' ' ? 'space' : raw, raw)
  }
  return null
}

export type HintPiece = { text: string; key: SyntheticKey | null }

/**
 * Split a hint line into pieces, each carrying the key a click on it sends.
 * Segments are separated by ` · ` (or two spaces); a segment's first word is its
 * key, and `j/k`, `1/2/3`, `←/→` give each alternative its own piece. Every
 * piece keeps its whitespace at the END: in a row of <text>s OpenTUI drops a
 * text's leading space.
 */
export function parseKeyHints(hint: string): HintPiece[][] {
  const segments = hint
    .split(/ · |\s{2,}/)
    .map((segment) => segment.trim())
    .filter(Boolean)
  return segments.flatMap((segment): HintPiece[][] => {
    // "Delete it? y yes": the question is text, what follows it is a hint.
    const question = /^(.*[?:]) (\S+(?: .*)?)$/.exec(segment)
    if (question && keyFromLabel(question[2]!.split(' ')[0]!.split('/')[0]!)) {
      return [[{ text: `${question[1]} `, key: null }, ...parseKeyHints(question[2]!)[0]!]]
    }
    return [parseSegment(segment)]
  })
}

function parseSegment(segment: string): HintPiece[] {
  {
    const space = segment.indexOf(' ')
    const head = space < 0 ? segment : segment.slice(0, space)
    const rest = space < 0 ? '' : segment.slice(space + 1)
    const alternatives = /^[↑↓←→]{2}$/.test(head) ? [...head] : head.length > 1 && head.includes('/') && !head.startsWith('/') ? head.split('/') : [head]
    const keys = alternatives.map(keyFromLabel)
    if (alternatives.length > 1 && keys.some((entry) => entry === null)) {
      // `1-7/tab`, `t/e/s`: send what can be sent, draw the rest as text.
      const pieces: HintPiece[] = []
      alternatives.forEach((alt, index) => pieces.push({ text: alt + (index < alternatives.length - 1 ? '/' : rest ? ' ' : ''), key: keys[index] }))
      if (rest) pieces.push({ text: rest, key: keys.find(Boolean) ?? null })
      return pieces
    }
    if (alternatives.length > 1) {
      const joiner = head.includes('/') ? '/' : ''
      const pieces: HintPiece[] = alternatives.map((alt, index) => ({
        text: alt + (index < alternatives.length - 1 ? joiner : rest ? ' ' : ''),
        key: keys[index],
      }))
      if (rest) pieces.push({ text: rest, key: keys[0] })
      return pieces
    }
    const only = keys[0]
    if (!only) return [{ text: segment, key: null }]
    return rest
      ? [
          { text: `${head} `, key: only },
          { text: rest, key: only },
        ]
      : [{ text: head, key: only }]
  }
}

const cells = (text: string) => [...text].length

/** Drop whole segments from the middle until the line fits; the last is how to leave. */
export function fitHintSegments(segments: HintPiece[][], width: number, separator = ' · '): HintPiece[][] {
  const widthOf = (list: HintPiece[][]) =>
    list.reduce((sum, segment, index) => sum + segment.reduce((s, piece) => s + cells(piece.text), 0) + (index ? cells(separator) : 0), 0)
  const kept = [...segments]
  while (kept.length > 2 && widthOf(kept) > width) kept.splice(kept.length - 2, 1)
  return kept
}

function HintPieceText({
  piece,
  isKey = /\S $/.test(piece.text) || !piece.text.includes(' '),
  fg,
  keyFg,
  hoverFg,
  hoverBg,
  dispatch,
}: {
  piece: HintPiece
  isKey?: boolean
  fg: string
  keyFg: string
  hoverFg: string
  hoverBg: string
  dispatch: KeyDispatch
}) {
  const [hovered, setHovered] = useState(false)
  if (!piece.key)
    return (
      <text fg={fg} wrapMode="none" selectable={false} flexShrink={0}>
        {piece.text}
      </text>
    )
  return (
    <text
      fg={hovered ? hoverFg : isKey ? keyFg : fg}
      bg={hovered ? hoverBg : undefined}
      wrapMode="none"
      selectable={false}
      flexShrink={0}
      onMouse={actionPointer}
      onMouseOver={() => setHovered(true)}
      onMouseOut={() => setHovered(false)}
      onMouseDown={(event: { button: number; stopPropagation?: () => void }) => {
        if (event.button !== 0) return
        event.stopPropagation?.()
        dispatch(piece.key!)
      }}
    >
      {piece.text}
    </text>
  )
}

/**
 * A hint line whose keys are buttons. Drop-in for `<text fg={dim}>{hint}</text>`.
 * `width` truncates by dropping middle segments rather than cutting the escape hatch.
 */
export const KeyHints = memo(function KeyHints({
  hint,
  theme,
  width,
  fg,
  keyFg,
  onKey,
  separator = ' · ',
  wrap = false,
}: {
  hint: string
  theme: TuiThemePalette
  width?: number
  fg?: string
  keyFg?: string
  /** Where clicks go; defaults to the surrounding surface, else the root. */
  onKey?: KeyDispatch | ((key: SyntheticKey) => unknown)
  separator?: string
  /** Flow onto further rows instead of dropping segments (a segment never splits). */
  wrap?: boolean
}) {
  const scoped = useKeyDispatch()
  const dispatch = (onKey as KeyDispatch | undefined) ?? scoped
  const parsed = parseKeyHints(hint)
  const segments = width && !wrap ? fitHintSegments(parsed, width, separator) : parsed
  const base = fg ?? theme.dim
  const accent = keyFg ?? theme.cyan
  const children = segments.map((segment, index) => (
    <box key={index} flexDirection="row" flexShrink={0} height={1}>
      {segment.map((piece, pieceIndex) => {
        const last = pieceIndex === segment.length - 1 && index < segments.length - 1
        const text = last ? `${piece.text}${separator}` : piece.text
        // What follows the key is its label, which only the text before the separator can say.
        const isKey = pieceIndex === 0 || !segment[pieceIndex - 1]!.text.endsWith(' ') || segment[pieceIndex - 1]!.key === null
        return (
          <HintPieceText
            key={pieceIndex}
            isKey={isKey}
            piece={{ ...piece, text }}
            fg={base}
            keyFg={accent}
            hoverFg={theme.text}
            hoverBg={theme.surface3}
            dispatch={dispatch}
          />
        )
      })}
    </box>
  ))
  return wrap ? (
    <box flexDirection="row" flexWrap="wrap" flexShrink={0} {...(width ? { width } : {})}>
      {children}
    </box>
  ) : (
    <box flexDirection="row" height={1} flexShrink={0} overflow="hidden" {...(width ? { width } : {})}>
      {children}
    </box>
  )
})

/**
 * A numbered tab strip ("1 Overview  2 Inbox"), each tab a button. `onSelect`
 * gets the tab's index; without one a click sends the tab's digit.
 */
export const ClickableTabs = memo(function ClickableTabs({
  tabs,
  active,
  theme,
  onSelect,
  numbered = true,
  activeFg,
  inactiveFg,
  gap = 2,
  width,
}: {
  tabs: ReadonlyArray<string | { id?: string; label: string }>
  active: number
  theme: TuiThemePalette
  onSelect?: (index: number) => void
  numbered?: boolean
  activeFg?: string
  inactiveFg?: string
  gap?: number
  width?: number
}) {
  const dispatch = useKeyDispatch()
  return (
    <box flexDirection="row" height={1} flexShrink={0} overflow="hidden" {...(width ? { width } : {})}>
      {tabs.map((tab, index) => {
        const label = typeof tab === 'string' ? tab : tab.label
        return (
          <TabText
            key={typeof tab === 'string' ? `${index}` : (tab.id ?? `${index}`)}
            text={`${numbered && index < 9 ? `${index + 1} ` : ''}${label}${' '.repeat(gap)}`}
            selected={index === active}
            fg={index === active ? (activeFg ?? theme.cyan) : (inactiveFg ?? theme.muted)}
            theme={theme}
            onPress={() => {
              if (onSelect) onSelect(index)
              else if (index < 9) dispatch(keyFromLabel(String(index + 1))!)
            }}
          />
        )
      })}
    </box>
  )
})

function TabText({ text, selected, fg, theme, onPress }: { text: string; selected: boolean; fg: string; theme: TuiThemePalette; onPress: () => void }) {
  const [hovered, setHovered] = useState(false)
  return (
    <text
      fg={hovered && !selected ? theme.text : fg}
      bg={hovered ? theme.surface3 : undefined}
      wrapMode="none"
      selectable={false}
      flexShrink={0}
      attributes={selected ? 1 : 0}
      onMouse={actionPointer}
      onMouseOver={() => setHovered(true)}
      onMouseOut={() => setHovered(false)}
      onMouseDown={(event: { button: number; stopPropagation?: () => void }) => {
        if (event.button !== 0) return
        event.stopPropagation?.()
        onPress()
      }}
    >
      {text}
    </text>
  )
}

/**
 * Props for a list row: a click selects it, a click on the row already selected
 * activates it (⏎ by default). Spread onto the row's <text> or <box>.
 */
export function rowMouse(options: { index: number; selected: boolean; select: (index: number) => void; activate?: () => void; dispatch?: KeyDispatch }) {
  return {
    onMouseDown: (event: { button: number; stopPropagation?: () => void }) => {
      if (event.button !== 0) return
      event.stopPropagation?.()
      if (options.selected) {
        if (options.activate) options.activate()
        else (options.dispatch ?? dispatchRootKey)(keyFromLabel('enter')!)
      } else options.select(options.index)
    },
  }
}

/** Props that turn the wheel over a list into ↑/↓ (or a custom step). */
export function wheelKeys(dispatch: KeyDispatch, step?: (direction: -1 | 1) => void) {
  return {
    onMouseScroll: (event: { scroll?: { direction?: string }; stopPropagation?: () => void }) => {
      event.stopPropagation?.()
      const direction = event.scroll?.direction === 'up' ? -1 : 1
      if (step) step(direction)
      else dispatch(keyFromLabel(direction < 0 ? 'up' : 'down')!)
    },
  }
}

/**
 * A question with its answers as buttons: "Close #12? y/n" draws the question
 * and makes `y` and `n` clickable. A prompt whose last word is not a set of
 * keys is drawn as plain text, with Esc to cancel.
 */
export const KeyPrompt = memo(function KeyPrompt({
  prompt,
  theme,
  width,
  fg,
  onKey,
}: {
  prompt: string
  theme: TuiThemePalette
  width?: number
  fg?: string
  onKey?: KeyDispatch | ((key: SyntheticKey) => unknown)
}) {
  const scoped = useKeyDispatch()
  const dispatch = (onKey as KeyDispatch | undefined) ?? scoped
  const color = fg ?? theme.amber
  const match = /^(.*?)\s*(\(?([^\s()]+(?:\/[^\s()]+)+)\)?)$/.exec(prompt)
  const alternatives = match ? match[3]!.split('/') : []
  const keys = alternatives.map(keyFromLabel)
  const answerable = alternatives.length > 1 && keys.every(Boolean)
  const question = answerable ? `${match![1]} ` : `${prompt} `
  const pieces: HintPiece[] = answerable
    ? alternatives.map((alt, index) => ({ text: index < alternatives.length - 1 ? `${alt}/` : `${alt}  `, key: keys[index] }))
    : []
  pieces.push({ text: 'esc', key: keyFromLabel('esc') })
  return (
    <box flexDirection="row" height={1} flexShrink={0} overflow="hidden" {...(width ? { width } : {})}>
      <text fg={color} wrapMode="none" selectable={false} flexShrink={1}>
        {question}
      </text>
      {pieces.map((piece, index) => (
        <HintPieceText key={index} piece={piece} fg={color} keyFg={theme.cyan} hoverFg={theme.text} hoverBg={theme.surface3} dispatch={dispatch} />
      ))}
    </box>
  )
})

/**
 * Pick row `target` of a menu that is moved with ↑/↓ and committed with a key,
 * by pressing those keys. Each press waits a frame so the next one is read
 * against the state the last one produced — the menus read their index from
 * the render, not from a ref.
 */
export function pickByArrows(
  current: number,
  target: number,
  commit: string | null,
  dispatch: KeyDispatch = dispatchRootKey,
  frameMs = 16,
  axis: 'vertical' | 'horizontal' = 'vertical',
): void {
  const steps: SyntheticKey[] = []
  const arrow = keyFromLabel(axis === 'horizontal' ? (target > current ? 'right' : 'left') : target > current ? 'down' : 'up')!
  for (let i = 0; i < Math.abs(target - current); i += 1) steps.push(arrow)
  if (commit) steps.push(keyFromLabel(commit)!)
  const run = (index: number) => {
    if (index >= steps.length) return
    dispatch(steps[index]!)
    if (index + 1 < steps.length) setTimeout(() => run(index + 1), frameMs)
  }
  run(0)
}

/** Row props for a menu driven by ↑/↓: a click moves to the row and commits it. */
export function menuRowMouse(current: number, target: number, commit: string | null, dispatch?: KeyDispatch) {
  return {
    onMouseDown: (event: { button: number; stopPropagation?: () => void }) => {
      if (event.button !== 0) return
      event.stopPropagation?.()
      pickByArrows(current, target, commit, dispatch)
    },
  }
}

type SelectLike = {
  y: number
  getSelectedIndex(): number
  setSelectedIndex(index: number): void
  selectCurrent(): void
  moveUp(steps?: number): void
  moveDown(steps?: number): void
}
/**
 * Mouse for OpenTUI's <select>, which has none: a click highlights the row
 * under the pointer (firing onChange), a click on the highlighted row selects
 * it (onSelect), and the wheel moves the highlight. Spread onto the <select>.
 */
export function selectMouse(options: { activateOnFirstClick?: boolean } = {}) {
  return {
    onMouseDown(this: SelectLike, event: { button: number; y: number; stopPropagation?: () => void }) {
      if (event.button !== 0) return
      event.stopPropagation?.()
      const internals = this as unknown as { scrollOffset?: number; linesPerItem?: number; options?: unknown[] }
      const index = (internals.scrollOffset ?? 0) + Math.floor((event.y - this.y) / Math.max(1, internals.linesPerItem ?? 1))
      if (index < 0 || (internals.options && index >= internals.options.length)) return
      const already = index === this.getSelectedIndex()
      if (!already) this.setSelectedIndex(index)
      if (already || options.activateOnFirstClick) this.selectCurrent()
    },
    onMouseScroll(this: SelectLike, event: { scroll?: { direction?: string }; stopPropagation?: () => void }) {
      event.stopPropagation?.()
      if (event.scroll?.direction === 'up') this.moveUp()
      else this.moveDown()
    },
  }
}

/** Press `keys` one frame apart, starting a frame from now, so each is read against the state the last produced. */
export function pressKeysLater(keys: ReadonlyArray<string>, dispatch: KeyDispatch = dispatchRootKey, frameMs = 16): void {
  const steps = keys.map((label) => keyFromLabel(label)).filter((entry): entry is SyntheticKey => Boolean(entry))
  const run = (index: number) => {
    if (index >= steps.length) return
    dispatch(steps[index]!)
    setTimeout(() => run(index + 1), frameMs)
  }
  if (steps.length) setTimeout(() => run(0), frameMs)
}

/**
 * Props for a form field driven by a focus cursor: a click moves the focus to
 * the field, then presses `keys` (a toggle's space, a stepper's arrow). The
 * keys wait a frame, because the form's key handler reads focus from the render.
 */
export function fieldMouse(focus: () => void, keys: ReadonlyArray<string> = [], dispatch?: KeyDispatch) {
  return {
    onMouseDown: (event: { button: number; stopPropagation?: () => void }) => {
      if (event.button !== 0) return
      event.stopPropagation?.()
      focus()
      if (keys.length) pressKeysLater(keys, dispatch)
    },
  }
}

/** One labelled button that presses a key ("Save (^S)" → ⌃S), routed like a hint's key. */
export const KeyButton = memo(function KeyButton({
  text,
  keyLabel,
  fg,
  theme,
  onKey,
}: {
  text: string
  keyLabel: string
  fg: string
  theme: TuiThemePalette
  onKey?: KeyDispatch | ((key: SyntheticKey) => unknown)
}) {
  const scoped = useKeyDispatch()
  const dispatch = (onKey as KeyDispatch | undefined) ?? scoped
  return <HintPieceText piece={{ text, key: keyFromLabel(keyLabel) }} fg={fg} keyFg={fg} hoverFg={theme.text} hoverBg={theme.surface3} dispatch={dispatch} />
})
