import { spawnSync } from 'node:child_process'

/** Generated code as `bun fmt` leaves it, so that formatting the project does not make the file look out of date. */
export function formatted(file: string, source: string): string {
  const result = spawnSync(process.execPath, ['fmt', '--no-script', '--stdin-filepath', file], { input: source, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(result.stderr)
  return result.stdout
}
