// The vendored Spec Kit command prompts and templates. Node only.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { skillPackLibrary } from '../skillPacks/library'

const pack = skillPackLibrary('spec-kit', 'BRUMBY_SPEC_KIT_DIR')
export const specKitLibrary = {
  dir: pack.dir,
  libraryDir: pack.libraryDir,
  adapter: () => path.join(pack.dir(), 'adapter.md'),
  command: (stage: string) => path.join(pack.libraryDir(), 'commands', `${stage}.md`),
  template: (name: string) => path.join(pack.libraryDir(), 'templates', `${name}.md`),
  version(): string {
    try {
      return String((JSON.parse(readFileSync(path.join(pack.libraryDir(), 'VENDOR.json'), 'utf8')) as { version?: string }).version ?? 'unknown')
    } catch {
      return 'missing'
    }
  },
}
