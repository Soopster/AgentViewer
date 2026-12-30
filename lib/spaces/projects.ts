import { readIndexedProjects } from '../sessionPersistence'
import { isFolder } from './folders'

const TEMPORARY = /^(?:\/private)?\/(?:tmp|var\/folders)\//
/** Folders your sessions have run in, latest first, that are still there. Temporary ones are nobody's project. */
export async function knownProjects(): Promise<string[]> {
  const folders = (await readIndexedProjects()).filter((folder) => !TEMPORARY.test(folder))
  const there = await Promise.all(folders.map(isFolder))
  return folders.filter((_, index) => there[index])
}
