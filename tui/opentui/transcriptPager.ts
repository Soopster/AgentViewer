import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

// The transcript is drawn on the alternate screen, so the terminal's own search
// and copy tools cannot see it. This hands the whole conversation back to them:
// written to a temporary file and opened in the user's pager or editor while
// the renderer is suspended, the way Claude Code's fullscreen `v` does.

// OpenTUI 0.6 hands the terminal back asynchronously: suspend() resolves once
// the alternate screen, raw mode and mouse reporting are actually off. A child
// started before that inherits a terminal still in the renderer's modes.
export type TranscriptPagerRenderer = {
  suspend(): Promise<void>
  resume(): Promise<void>
}

// While the child owns the terminal, the event loop must still service
// provider streams, persistence and other sessions.
const busy = new WeakSet<TranscriptPagerRenderer>()
async function runExternal(renderer: TranscriptPagerRenderer, command: string, file: string, platform: NodeJS.Platform) {
  if (busy.has(renderer)) return 'another program is using the terminal'
  busy.add(renderer)
  try {
    await renderer.suspend()
    try {
      return await new Promise<string | null>((resolve) => {
        const child =
          platform === 'win32'
            ? spawn(`${command} "${file}"`, { stdio: 'inherit', shell: true })
            : spawn('/bin/sh', ['-c', `${command} "$1"`, 'sh', file], { stdio: 'inherit' })
        child.once('error', (error) => resolve(error.message))
        child.once('close', (status, signal) => {
          resolve(signal ? `terminated by ${signal}` : status === 0 ? null : `exited with status ${status}`)
        })
      })
    } finally {
      await renderer.resume()
    }
  } finally {
    busy.delete(renderer)
  }
}

export type PagerEnv = Record<string, string | undefined>

/**
 * What opens the file: `$VISUAL`, then `$EDITOR`, then a pager. Either variable
 * may carry arguments (`code --wait`), so it is run through the shell the way
 * git runs `core.editor`.
 */
export function transcriptPagerCommand(env: PagerEnv = process.env, platform = process.platform): string {
  const configured = env.VISUAL?.trim() || env.EDITOR?.trim()
  if (configured) return configured
  return platform === 'win32' ? 'more' : 'less'
}

export async function openTranscriptInPager(
  renderer: TranscriptPagerRenderer,
  text: string,
  options: { env?: PagerEnv; platform?: NodeJS.Platform } = {},
): Promise<{ ok: true; command: string } | { ok: false; command: string; error: string }> {
  const platform = options.platform ?? process.platform
  const command = transcriptPagerCommand(options.env, platform)
  const dir = await mkdtemp(path.join(tmpdir(), 'brumby-transcript-'))
  const file = path.join(dir, 'transcript.txt')
  try {
    await writeFile(file, text, { mode: 0o600 })
    const error = await runExternal(renderer, command, file, platform)
    if (error) return { ok: false, command, error }
    return { ok: true, command }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/**
 * Claude Code's and Codex's ⌃G: the prompt opens in `$VISUAL`/`$EDITOR` (falling
 * back to vi, not a pager — this one is for writing) and comes back as whatever
 * was saved. An editor that fails hands back nothing, so the draft is kept.
 */
export async function editTextInEditor(
  renderer: TranscriptPagerRenderer,
  text: string,
  options: { env?: PagerEnv; platform?: NodeJS.Platform } = {},
): Promise<{ ok: true; text: string } | { ok: false; command: string; error: string }> {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const command = env.VISUAL?.trim() || env.EDITOR?.trim() || (platform === 'win32' ? 'notepad' : 'vi')
  const dir = await mkdtemp(path.join(tmpdir(), 'brumby-prompt-'))
  const file = path.join(dir, 'prompt.md')
  try {
    await writeFile(file, text, { mode: 0o600 })
    const error = await runExternal(renderer, command, file, platform)
    if (error) return { ok: false, command, error }
    // Editors commonly add one trailing newline.
    return { ok: true, text: (await readFile(file, 'utf8')).replace(/\r?\n$/, '') }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
