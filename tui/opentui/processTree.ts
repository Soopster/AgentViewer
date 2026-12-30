export { killProcessTree } from '../../lib/processTree.mjs'

/** What runs a command line: the user's login shell, or `cmd.exe` on Windows. */
export function commandShell(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): { file: string; args: string[]; windowsVerbatimArguments?: boolean } {
  if (platform === 'win32') return { file: env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', command], windowsVerbatimArguments: true }
  return { file: env.SHELL || '/bin/sh', args: ['-lc', command] }
}
