// Guarded reads and writes of Spec Kit artifacts: only under specs/ or .specify/{memory,templates}.
// Node only.
import path from 'node:path'
import { keepLineEndings, readPackArtifact, updatePackArtifact, type ArtifactAreas } from '../skillPacks/artifacts'
import { answerClarification, setCheckbox } from './parse'
import type { SpecArtifact } from './types'

export { STALE_ARTIFACT } from '../skillPacks/artifacts'

const AREAS: ArtifactAreas = { label: 'Spec Kit', directories: ['specs', path.join('.specify', 'memory'), path.join('.specify', 'templates')] }

export const readArtifact = (root: string, relative: string): Promise<SpecArtifact> => readPackArtifact(root, relative, AREAS)

const update = (root: string, relative: string, expected: string, change: (content: string) => string): Promise<SpecArtifact> =>
  updatePackArtifact(root, relative, expected, AREAS, path.join(root, '.specify', 'brumby-edit'), change)

export const saveArtifact = (root: string, relative: string, content: string, sha256: string) => update(root, relative, sha256, keepLineEndings(content))
export const toggleCheckbox = (root: string, relative: string, line: number, done: boolean, sha256: string) =>
  update(root, relative, sha256, (content) => setCheckbox(content, line, done))
export const clarifyArtifact = (root: string, relative: string, index: number, answer: string, sha256: string) =>
  update(root, relative, sha256, (content) => answerClarification(content, index, answer))
