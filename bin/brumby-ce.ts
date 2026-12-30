// `brumby ce <verb>`: the Compound Engineering helpers its skills call, ported from upstream's
// Python scripts with the same arguments, output and exit codes. No daemon.
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { validateDocClaims } from '../lib/compound/docClaims'
import { findingsMechanics } from '../lib/compound/findings'
import { frontmatterIssues } from '../lib/compound/parse'
import { reviewScope } from '../lib/compound/reviewScope'

const USAGE = `Usage: brumby ce <verb>

  validate-frontmatter <doc>          parser-safety checks on a learning's frontmatter (exit 1 on a problem)
  validate-doc-claims <doc>           cited paths, commits and links against the tree (exit 1 when flagged)
  review-scope --base <ref> [--head <ref>] [--docs-root <dir>]   deterministic diff facts, as JSON
  findings-mechanics < returns.json   validate, dedupe, gate and number reviewer findings`

function fail(message: string): never {
  process.stderr.write(`${message}\n`)
  process.exit(2)
}

function document(verb: string, args: string[]): string {
  if (args.length !== 1) fail(`${verb}: usage: brumby ce ${verb} <doc-path>`)
  try {
    if (statSync(args[0]!).isFile()) return args[0]!
  } catch {}
  return fail(`${verb}: file not found: ${args[0]}`)
}

const [verb, ...args] = process.argv.slice(2)
if (verb === 'validate-frontmatter') {
  const file = document(verb, args)
  const issues = frontmatterIssues(readFileSync(file, 'utf8'))
  if (issues.length) {
    process.stderr.write(`FAIL: ${file}\n${issues.map((issue) => `  ${issue}`).join('\n')}\n`)
    process.exitCode = 1
  } else process.stdout.write(`OK: ${file}\n`)
} else if (verb === 'validate-doc-claims') {
  const result = validateDocClaims(path.resolve(document(verb, args)))
  process.stdout.write(`${result.output}\n`)
  process.exitCode = result.code
} else if (verb === 'review-scope') {
  const options: Record<string, string> = {}
  for (let index = 0; index < args.length; index++) {
    const match = args[index]!.match(/^--(base|head|docs-root)(?:=(.*))?$/)
    if (!match) fail(USAGE)
    options[match[1]!] = match[2] ?? args[++index] ?? ''
  }
  if (!('base' in options)) fail(USAGE)
  process.stdout.write(`${JSON.stringify(reviewScope({ base: options.base!, head: options.head, docsRoot: options['docs-root'] }))}\n`)
} else if (verb === 'findings-mechanics') {
  let result: Record<string, unknown>
  try {
    result = findingsMechanics(JSON.parse(readFileSync(0, 'utf8')))
  } catch (error) {
    result = { status: 'failed', reason: error instanceof Error ? error.message : 'unreadable input' }
  }
  process.stdout.write(`${JSON.stringify(result)}\n`)
  process.exitCode = result.status === 'failed' ? 2 : 0
} else if (!verb || verb === 'help' || verb === '--help') process.stdout.write(`${USAGE}\n`)
else fail(USAGE)
