// The spaces file is written whole on every change, on the render thread: a save serialises once,
// parses nothing it wrote itself, and its reading positions are bounded.
import assert from 'assert'
import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { SpacesController } from './spacesStore'
import { parseSpacesState } from '../../lib/spaces/state'
import { MAX_TRANSCRIPT_WINDOW_POSITIONS, rememberTranscriptWindowPosition, type TranscriptWindowPosition } from './transcriptWindowState'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const controller = new SpacesController(mkdtempSync(path.join(tmpdir(), 'brumby-spaces-save-')))
const runtime = controller.runtime(controller.activeWorkspace()!)
runtime.get('note', '', true)
runtime.set('note', 'one')
controller.flush()

// JSON.stringify and JSON.parse of a whole state, counted across one timed save and one flush.
const { stringify, parse } = JSON
let written = 0
let parsed = 0
JSON.stringify = ((...args: Parameters<typeof stringify>) => {
  if ((args[0] as { spaces?: unknown })?.spaces) written += 1
  return stringify(...args)
}) as typeof stringify
JSON.parse = ((...args: Parameters<typeof parse>) => {
  if (String(args[0]).includes('"spaces"')) parsed += 1
  return parse(...args)
}) as typeof parse
runtime.set('note', 'two é')
await wait(700)
assert.deepStrictEqual([written, parsed], [1, 0], 'a timed save serialises once and parses nothing')
runtime.set('note', 'three')
controller.flush()
assert.deepStrictEqual([written, parsed], [2, 0], 'so does a flush')
JSON.stringify = stringify
JSON.parse = parse

const note = (file: string) => parseSpacesState(readFileSync(file, 'utf8'))!.spaces[0]!.workspaces[0]!.values.note
assert.strictEqual(note(controller.file), 'three')
assert.strictEqual(note(`${controller.file}.bak`), 'two é', 'the generation before is the backup')

// A file someone broke is never kept as the backup.
await wait(500)
writeFileSync(controller.file, '{"broken')
runtime.set('note', 'four')
controller.flush()
assert.strictEqual(note(controller.file), 'four')
assert.strictEqual(note(`${controller.file}.bak`), 'two é', 'the backup is the last good file')

const positions = new Map<string, TranscriptWindowPosition>()
const at = (followTail: boolean) =>
  ({
    windowStart: 0,
    scrollTop: 0,
    anchorKey: null,
    anchorOffset: 0,
    state: { followTail, cursorKey: null, topKey: null, expandedKeys: [], collapsedKeys: [] },
  }) as TranscriptWindowPosition
rememberTranscriptWindowPosition(positions, 'scrolled up', at(false))
for (let i = 0; i < 300; i++) rememberTranscriptWindowPosition(positions, `s${i}`, at(true))
assert.strictEqual(positions.size, MAX_TRANSCRIPT_WINDOW_POSITIONS)
assert(positions.has('scrolled up') && positions.has('s299') && !positions.has('s0'), 'a place someone scrolled to outlives ones at the tail')
for (let i = 0; i < 300; i++) rememberTranscriptWindowPosition(positions, `u${i}`, at(false))
assert.strictEqual(positions.size, MAX_TRANSCRIPT_WINDOW_POSITIONS)
assert(positions.has('u299') && !positions.has('scrolled up'))
console.log('spacesSaveSmoke: ok')
process.exit(0)
