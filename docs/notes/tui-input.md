# Key hints, chords and links

Keep TUI shortcuts off the function row, which the operating system may own.
`functionKeySmoke.ts` checks the shell and bundled plugins. Terminal scripting
can still forward function keys to a program running inside the terminal.

## Every key hint is a button

`tui/opentui/mouseKeys.tsx` (exported through `shell/sdk`) makes the TUI mouse-drivable without a second action table: `KeyHints` draws a hint line ("r refresh · esc close") whose keys press themselves, `KeyPrompt` a "y/n" question, `ClickableTabs` a numbered tab strip, `rowMouse`/`wheelKeys` list rows (a click selects, a click on the selected row is ⏎), `menuRowMouse`/`pickByArrows` the ↑/↓ menus (composer /, @, history, stash, rewind; question cards), `selectMouse` OpenTUI's `<select>`, which has no mouse of its own. Status-bar segments carry `press` (`inlineSegmentPressProps`).

- **A click is a keystroke, routed as a typed one is.** Inside a plugin surface the host's `KeyDispatchProvider` sends it to that view's handler (so an unfocused window's hint works; a key a window declines goes on to the root). Anywhere else `dispatchRootKey` runs the root handler and then, unless handled, the focused renderable — which is what makes a clicked "⏎ send" reach the composer's textarea. Registered in `App.tsx`; `mouseDrivenSmoke.tsx` fails without it (verified).
- **Menus moved by arrows are picked by pressing the arrows**, a frame apart: they read their index from the render, so a burst of presses in one tick all see the old index.
- **Write a hint so its first word is the key.** `parseKeyHints` splits on ` · ` and double spaces; `j/k`, `1/2/3` and `↑↓` give each alternative its own button, and "Delete it? y yes" keeps the question as text. Capitalised `Delete`/`End`/`Home` are prose, not keys. Don't feed arbitrary text (git output, notices) through `KeyHints`: a leading single letter becomes a button.
- In a row of `<text>`s OpenTUI drops a text's leading space, so pieces keep their spaces at the end.
- **A form driven by a focus cursor uses `fieldMouse`**: a click moves the focus to the field, then presses that field's key (a toggle's space, a stepper's ←/→) a frame later, because the form reads focus from the render. `KeyButton` is one labelled button ("Save (^S)"). New Workflow's fields, Daily summary's ranges and the Git source menu were the gaps an audit found; hint text drawn as a plain `<text>` was the other.

## Chord help is derived from the chord table

`tui/opentui/chordHelp.ts` builds every description of a prefix chord — the
pending-chord hint in the status bar, the unknown-key notice, and the overlay —
from one table per prefix. Taken from opencode's which-key panel, which renders
from the binding registry rather than from a maintained list.

The problem is drift, not effort. ⌃B was described in two places and ⌃K in two
more, each a hand-written string, so a chord could be added to the dispatcher and
stay out of some of its own help — or, worse, a removed chord could go on being
advertised. `SPLIT_CHORD_HELP` had a partial guard; ⌃K had none, and its command
ids and labels lived apart, so a renamed command kept its old label.
`chordHelpSmoke.ts` now asserts both directions for ⌃K against
`PORTABLE_COMMAND_CHORDS`, which is the dispatcher's own table.

- **Wait for the letter after Shift.** Kitty can send standalone modifier presses
  between a prefix and its second key. modifyOtherKeys can send a lowercase
  sequence with Shift set. Resolve case before matching ⌃B commands so X reopens
  a pane and x closes it. For ⌃B and ⌃K, prefer the terminal's decoded symbol.
  When only Shift and the base key arrive, use US punctuation so Shift+5
  splits instead of selecting pane 5. `uppercaseChordSmoke.ts` covers both protocols.
- **A self-revealed panel must not consume the keystroke it is advertising.**
  Hesitating on a prefix reveals its keys after `CHORD_HELP_REVEAL_MS`; the
  overlay's dismiss branch sits *above* the chord dispatcher, so a panel that
  absorbed the next key would mean hesitating changed what that key does. Only a
  picker opened explicitly with `⌃B ?`, `⌃K ?` or the palette sets `dismissOnKey`.
  In all three pickers printable letters filter, ↑/↓ or ⌃J/K move, Enter runs and Esc closes.
  Keep distinct actions on separate chord rows since clicking runs the first alias.
  The main palette reads ⌃K labels from the installed bindings after keys.json loads.
  `paletteShortcutsSmoke.ts` checks the displayed keys and rebindings.
  `chordHelpRevealSmoke.tsx` presses an *unbound* key while a revealed panel is
  up and asserts the dispatcher's notice appears: the panel and the pending chord
  are both on screen, and which of them owns the next key is invisible in the
  frame until you press one. Widening the branch to `if (chordHelp)` was verified
  to fail it.
- **The hint lists only what the next keystroke can do.** ⌃B's table also
  documents the keys a *focused pane* takes, which need no prefix; those belong
  in the overlay as reference and never in the hint.
- **The hint is one line, and what truncation costs is the escape hatch.** It
  shows one key per entry (an entry may bind aliases — `% · v` — and spelling all
  of them out costs more width than the rest of the entry), uses `short` wording,
  and an entry may opt out with `hint: false`. Entries are **included by
  default**, so a new chord cannot go silently unadvertised; opting one out is a
  deliberate decision that it refines a listed key. The smoke pins the rendered
  width against a 120-column bar and asserts `cancel` and `all keys` survive.
- **The overlay is budgeted against the composer dock, which draws over it.**
  The old `height - 8` ignored the dock and clipped the footer — which is where
  the panel says how to dismiss it, so an overflow note the reader never sees.

## Clickable transcript targets

OpenTUI's `renderer.getLinkAt(x, y)` (0.5.11 and 0.6) reads a link id back out of the
**painted cell attributes**, so a URL or path is clickable only if the renderer
emitted an `<a href>` for it — a styled `<span>` with identical text renders
byte-identically and is completely inert. The element choice *is* the feature,
and no frame comparison can see the difference.

- **`lib/tuiLinkTargets.ts` is the whole risk surface.** A missed target is
  invisible; a false one paints ordinary prose as a link. It runs per rendered
  line on every transcript render, so it does no filesystem access — the
  detectors are conservative instead. A bare relative path needs a known
  extension (`and/or`, `w/ the`, `50/50` and `build/test` all have a slash), an
  absolute path does not, and a relative path with no cwd to resolve against
  stays plain text rather than becoming a dead link.
- **Link detection runs AFTER markdown tokenization, never before.** A path cited
  in backticks is the most common way an agent names a file; linkifying first
  would leave the backticks on screen as literal text. `parseInlineSpanTokens`
  splits each markdown token instead, so a path in backticks stays `code`-colored
  *and* clickable.
- **The probe and the tokenizer share one pattern.** `hasTuiLinkTarget` is what
  lets the renderer skip tokenizing most lines. An earlier version short-circuited
  on `includes('/')`, which a slash-free markdown target (`[mail me](mailto:…)`)
  has none of — so the probe silently dropped those lines before the tokenizer
  saw them. Sharing the pattern makes the dangerous direction impossible by
  construction rather than something a test must keep catching.
- **A file path travels as a `file://` URL with `#L<n>`**, so one mechanism covers
  both kinds and `parseTuiLinkTarget` maps it back for the editor.
- **Opening happens on mouse UP, only when the pointer has not moved.** On mouse
  down it would hijack the start of a text selection beginning on a path, which
  is a far more common intent than following it. One handler on the transcript
  scrollbox covers every card — `getLinkAt` resolves a screen cell, so nothing
  needs to know which row was hit.
- `linkTargetSmoke.ts` pins the tokenizer (reassembly, prose false positives,
  `path:line`, trailing punctuation, probe parity); `transcriptLinkSmoke.tsx`
  pins the rendered link cells, their boundaries, the click, and the drag guard,
  against the real App. **Its assertion order is load-bearing**: the editor covers
  the transcript, so the file-path click must come last or every later click lands
  on the editor — ordered earlier, the negative assertions passed against a
  covered transcript *and kept passing with the drag guard deleted*.

## Pointer feedback and keyboard inspection

- Attach the shared pointer handler to `onMouse`. OpenTUI bubbles this event before the specific hover and click handlers.
  The innermost control owns the cursor. `verticalTabsSmoke` covers grab, drag and the nested close button.
- Long paths use native `truncate` with `wrapMode="none"` and a width. Keep the full label in the renderable.
  File hover only updates the path footer. Session tab hover only updates the title preview.
- In Diagnostics, `i` opens a temporary inspector. It handles only events routed to that view, masks ordinary text,
  and clears the last sample on exit. Do not subscribe to global input or retain raw events. `diagnosticsPanelSmoke`
  checks keyboard and mouse entry, modifier decoding, dismissal and reset.

## Shortcuts for the focused pane

Open the palette with ? and press Tab or click its scope row to switch between all commands and shortcuts for the current pane. Tab keeps the query. Selecting Keyboard shortcut guide opens the focused list with a fresh query. Search accepts Ctrl+ and Shift+ as well as their symbols.

The palette stores the binding list for that visit in its own cell. Both the mouse rows and keyboard dispatch use that list. Rebuild it on entry from the enabled commands, current cursor and panels, and installed chords. Filter individual aliases so a still-active chord survives when its direct key belongs to another pane. See `shortcutExplorerSmoke.ts` and `commandPaletteMouseSmoke.tsx`.
