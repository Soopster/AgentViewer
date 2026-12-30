/** How an agent runs one of Brumby's own commands from its shell. By Bun, which the apps need anyway: Node may not be there. */
export function launcherCommand(name: string, env: NodeJS.ProcessEnv = process.env): string {
  const entry = env.BRUMBY_BIN
  return entry ? `bun ${/^[\w./:-]+$/.test(entry) ? entry : JSON.stringify(entry)} ${name}` : `brumby ${name}`
}
