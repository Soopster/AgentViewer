// Whether two Coordinator locks have a path in common. A lock is a file, a folder (with all in it) or a glob.
// Where that cannot be told, for two globs, they are taken to meet: a lock refused is asked for again, and two agents in one file is lost work.
import path from 'node:path'

/** One way of writing each path: `./src//a/`, `/src/a` and `src\a` are all `src/a`. */
export function normalizeLockPath(input: string): string {
  const normalized = path.posix.normalize(input.trim().replace(/\\/g, '/')).replace(/^\/+|\/+$/g, '')
  return !normalized || normalized === '.' ? '**' : normalized
}

const GLOB = /[*?[{]/
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** One folder or file name of each. `[id]` is also a name here (Next's routes), which the equal ones cover. */
function namesMeet(a: string, b: string): boolean {
  if (a === b) return true
  const aGlob = GLOB.test(a)
  if (aGlob && GLOB.test(b)) {
    const [start, other] = [a, b].map((name) => name.slice(0, name.search(GLOB)))
    return start!.startsWith(other!) || other!.startsWith(start!)
  }
  if (!aGlob && !GLOB.test(b)) return false
  const [glob, name] = aGlob ? [a, b] : [b, a]
  const pattern = glob
    .split(/(\*+|\?|\[[^\]]*\]|\{.*\})/)
    .map((part, index) => (index % 2 === 0 ? escape(part) : part === '?' || part.startsWith('[') ? '.' : '.*'))
    .join('')
  return new RegExp(`^${pattern}$`).test(name)
}

export function lockPathsOverlap(aRaw: string, bRaw: string): boolean {
  const a = normalizeLockPath(aRaw).split('/')
  const b = normalizeLockPath(bRaw).split('/')
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    // Any number of folders, and `{a,b/c}` has one inside it.
    if ([a[index]!, b[index]!].some((name) => name.includes('**') || (name.includes('{') && !name.includes('}')))) return true
    if (!namesMeet(a[index]!, b[index]!)) return false
  }
  return true
}
