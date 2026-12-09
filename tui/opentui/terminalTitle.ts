import { useEffect } from 'react'
import type { ViewActivityMarker } from '../viewSpec'
import { workingMarkerGlyph } from './app/workingBlink'

/** Redraw period of an animated title; slower than the in-transcript beats, since each write is a terminal round trip. */
const TITLE_TICK_MS = 250

/** The busy marker a title leads with: `●` when static, alternating `●`/`○` for flash and pulse, else the mode's own glyph. */
export function titleMarker(mode: ViewActivityMarker, beat: number): string {
  if (mode === 'static') return '●'
  if (mode === 'flash' || mode === 'pulse') return beat % 2 === 0 ? '●' : '○'
  return workingMarkerGlyph(mode, beat)
}

/** Writes an OSC 2 window title; control characters become spaces so a session name cannot inject sequences. */
export function writeTerminalTitle(title: string): void {
  if (!process.stdout.isTTY) return
  try {
    process.stdout.write(`\x1b]2;${title.replace(/[\x00-\x1f\x7f]/g, ' ')}\x1b\\`)
  } catch {
    // a closed stdout has no title to set
  }
}

/**
 * Keeps the terminal title current. It writes straight to the terminal and never
 * touches React state: a tick that re-rendered the root would repaint the whole app.
 */
export function useTerminalTitle(
  title: string,
  busy: boolean,
  mode: ViewActivityMarker,
  write: (title: string) => void = writeTerminalTitle,
): void {
  useEffect(() => {
    const frame = (beat: number) => busy ? `${titleMarker(mode, beat)} ${title}` : title
    write(frame(0))
    if (!busy || mode === 'static') return
    let beat = 0
    const id = setInterval(() => {
      beat += 1
      write(frame(beat))
    }, TITLE_TICK_MS)
    return () => clearInterval(id)
  }, [title, busy, mode, write])
}
