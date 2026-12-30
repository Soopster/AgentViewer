// `brumby advisor <verb>`: the Advisor from a shell, for agents with no advisor_ask tool (in-app Codex,
// OpenCode, Copilot and Pi) and for people. No daemon. A shell has no session, so the advisor sees the project
// (its changes and rules) and what is passed here, not the conversation: say what matters in --draft.
// Settings are the person's, changed in the Advisor panel: there is deliberately no verb that writes them.
import { readAdvisorConfig } from '../lib/advisor/config'
import { advisorStats, advisorHistory } from '../lib/advisor/panel'
import { nativeAdvisor, readAdvisorLedger } from '../lib/advisor/service'

const USAGE = `Usage: brumby advisor <verb>

  ask [--question text] [--draft text] [--git none|summary|patch]   ask the advisor model for an opinion
  config                                                           the settings in force (change them in the Advisor panel)
  stats                                                            consultations and outcomes so far`

function fail(message: string): never {
  process.stderr.write(`${message}\n`)
  process.exit(2)
}
const [verb, ...args] = process.argv.slice(2)

function flags(allowed: readonly string[]): Record<string, string> {
  const found: Record<string, string> = {}
  for (let index = 0; index < args.length; index++) {
    const match = args[index]!.match(/^--([a-z]+)(?:=([\s\S]*))?$/)
    if (!match || !allowed.includes(match[1]!)) fail(USAGE)
    found[match[1]!] = match[2] ?? args[++index] ?? ''
  }
  return found
}

if (verb === 'ask') {
  const options = flags(['question', 'draft', 'git'])
  if (options.git !== undefined && !['none', 'summary', 'patch'].includes(options.git)) fail(USAGE)
  try {
    const result = await nativeAdvisor().ask(
      {
        ...(options.question ? { question: options.question } : {}),
        ...(options.draft ? { draft: options.draft } : {}),
        ...(options.git ? { gitContext: options.git } : {}),
      },
      { cwd: process.cwd() },
      AbortSignal.timeout(180_000),
    )
    process.stdout.write(`${result.text}\n`)
  } catch (error) {
    process.stderr.write(`advisor failed: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
} else if (verb === 'config') {
  flags([])
  process.stdout.write(`${JSON.stringify(await readAdvisorConfig(), null, 2)}\n`)
} else if (verb === 'stats') {
  flags([])
  const ledger = await readAdvisorLedger()
  process.stdout.write(`${JSON.stringify({ stats: advisorStats(ledger), recent: advisorHistory(ledger).slice(0, 10) }, null, 2)}\n`)
} else {
  process.stderr.write(`${USAGE}\n`)
  process.exitCode = verb && verb !== 'help' && verb !== '--help' ? 2 : 0
}
