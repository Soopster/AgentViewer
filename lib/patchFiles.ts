import { parsePatchFiles, type FileDiffMetadata } from '@pierre/diffs'
import { compactStableFingerprint } from './compactFingerprint'

/**
 * The files of a patch. Pierre keeps highlighted rows, and decides whether a diff changed, by a key made from
 * the prefix and the file's place in the patch, so the prefix must name the patch's text. A fixed prefix gave
 * the first file of every patch one key, and a card could be drawn with another edit's lines.
 */
export function patchFiles(patch: string): FileDiffMetadata[] {
  return parsePatchFiles(patch, { cacheKeyPrefix: compactStableFingerprint(patch) }).flatMap((entry) => entry.files)
}
