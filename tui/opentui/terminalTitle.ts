import { useEffect } from 'react'
import type { CliRenderer } from '@opentui/core'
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

const encoder = new TextEncoder()

/**
 * Writes an OSC 2 window title; control characters become spaces so a session name cannot inject sequences.
 * It joins the renderer's own output queue. Written to stdout instead, it landed inside an image the
 * renderer's thread was still sending, and the terminal printed the rest of that image's data as text.
 * False when the queue is full.
 */
export function writeTerminalTitle(renderer: CliRenderer, title: string): boolean {
  if (!process.stdout.isTTY || renderer.isDestroyed) return true
  const session = (renderer as unknown as { nativeSession?: { write?(bytes: Uint8Array): boolean } }).nativeSession
  try {
    return session?.write?.(encoder.encode(`\x1b]2;${title.replace(/[\x00-\x1f\x7f]/g, ' ')}\x1b\\`)) ?? true
  } catch {
    // a suspended or closing terminal has no title to set
    return false
  }
}

/**
 * Keeps the terminal title current. It writes past the scene and never
 * touches React state: a tick that re-rendered the root would repaint the whole app.
 */
export function useTerminalTitle(
  renderer: CliRenderer,
  title: string,
  busy: boolean,
  mode: ViewActivityMarker,
): void {
  useEffect(() => {
    const frame = (beat: number) => busy ? `${titleMarker(mode, beat)} ${title}` : title
    const still = !busy || mode === 'static'
    let beat = 0
    if (writeTerminalTitle(renderer, frame(0)) && still) return
    const id = setInterval(() => {
      if (!still) beat += 1
      // A title that stands still is only here to be tried again until it is taken.
      if (writeTerminalTitle(renderer, frame(beat)) && still) clearInterval(id)
    }, TITLE_TICK_MS)
    return () => clearInterval(id)
  }, [renderer, title, busy, mode])
}
