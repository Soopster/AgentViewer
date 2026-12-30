// The vendored Compound Engineering skills. Node only.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { skillPackLibrary } from '../skillPacks/library'
import type { CeSkill } from './types'

const pack = skillPackLibrary('compound-engineering', 'BRUMBY_CE_DIR')

export function parseSkillHeader(name: string, source: string): CeSkill {
  const front = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''
  const raw = front.match(/^description:[ \t]*(.*)$/m)?.[1]?.trim() ?? ''
  return { name, description: raw.startsWith('"') ? raw.slice(1, -1).replace(/\\"/g, '"') : raw }
}

// The vendored files never change while the app runs; the state read asks for them every poll.
const cache = new Map<string, { skills?: CeSkill[]; version?: string }>()
const cached = () => {
  const key = pack.libraryDir()
  let value = cache.get(key)
  if (!value) cache.set(key, (value = {}))
  return value
}

export const compoundLibrary = {
  dir: pack.dir,
  libraryDir: pack.libraryDir,
  skillsDir: pack.skillsDir,
  list: pack.list,
  adapter: () => path.join(pack.dir(), 'adapter.md'),
  skills: (): CeSkill[] => (cached().skills ??= pack.list().map((name) => parseSkillHeader(name, readFileSync(pack.skillFile(name), 'utf8')))),
  version(): string {
    const entry = cached()
    if (entry.version) return entry.version
    try {
      return (entry.version = String(
        (JSON.parse(readFileSync(path.join(pack.libraryDir(), 'VENDOR.json'), 'utf8')) as { version?: string }).version ?? 'unknown',
      ))
    } catch {
      return 'missing'
    }
  },
}
