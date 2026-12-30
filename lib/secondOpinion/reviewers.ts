// The two reviewers. Both are single-turn and see only the text handed to them:
// Claude through Brumby's tool-less one-shot query, Codex through
// `codex exec` run ephemeral and read-only in an empty directory, so the only
// code it can see is the diff in its prompt. The diff is another agent's text;
// nothing in it can make either call act.
import { killProcessTree } from '../processTree.mjs'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { SECOND_OPINION_SCHEMA, type SecondOpinionReviewer } from './review'

export type ReviewerCall = (input: { prompt: string; model: string; signal: AbortSignal }) => Promise<unknown>

export const SECOND_OPINION_DEFAULT_MODELS: Record<SecondOpinionReviewer, string> = {
  claude: process.env.BRUMBY_SECOND_OPINION_CLAUDE_MODEL?.trim() || 'claude-opus-5-5',
  codex: process.env.BRUMBY_SECOND_OPINION_CODEX_MODEL?.trim() || '',
}

/** The Codex executable; a test points this at a fake. */
export const codexExecutable = () => process.env.BRUMBY_SECOND_OPINION_CODEX?.trim() || 'codex'

/** Raised when a reviewer's CLI is not installed, so the service can fall back to the other. */
export class ReviewerUnavailableError extends Error {}

const askClaude: ReviewerCall = async ({ prompt, model, signal }) => {
  const { runStructuredQuery, parseJsonObject } = await import('../oneShotLlm')
  const result = await runStructuredQuery({ prompt, schema: SECOND_OPINION_SCHEMA, model, signal })
  return result.structuredOutput ?? parseJsonObject(result.text)
}

/** argv for one review; exported so a smoke can pin exactly what is run. */
export function codexReviewArgs(schemaFile: string, outputFile: string, model: string): string[] {
  return [
    'exec',
    '--ephemeral',
    '--sandbox',
    'read-only',
    '-c',
    'approval_policy="never"',
    '--skip-git-repo-check',
    '--output-schema',
    schemaFile,
    '-o',
    outputFile,
    ...(model ? ['-m', model] : []),
    // The prompt arrives on stdin.
    '-',
  ]
}

/** One tool-less `codex exec` turn whose reply must match `schema`, returned parsed. Shared with the Advisor plugin. */
export async function runCodexOneShot({
  prompt,
  model,
  signal,
  schema,
  scratchPrefix = 'brumby-second-opinion-',
}: {
  prompt: string
  model: string
  signal: AbortSignal
  schema: Record<string, unknown>
  scratchPrefix?: string
}): Promise<unknown> {
  // An empty directory: with nothing to read, the prompt is all it sees.
  const scratch = await mkdtemp(path.join(/* turbopackIgnore: true */ tmpdir(), scratchPrefix))
  const workdir = path.join(scratch, 'work')
  const schemaFile = path.join(scratch, 'schema.json')
  const outputFile = path.join(scratch, 'reply.json')
  try {
    await mkdir(workdir)
    await writeFile(schemaFile, JSON.stringify(schema), 'utf8')
    await new Promise<void>((resolve, reject) => {
      const child = spawn(/* turbopackIgnore: true */ codexExecutable(), codexReviewArgs(schemaFile, outputFile, model), {
        cwd: workdir,
        stdio: ['pipe', 'ignore', 'pipe'],
        shell: false,
      })
      let stderr = ''
      const abort = () => killProcessTree(child, 'SIGTERM')
      signal.addEventListener('abort', abort, { once: true })
      child.stderr.on('data', (chunk) => {
        stderr = (stderr + String(chunk)).slice(-4000)
      })
      child.on('error', (error) => {
        signal.removeEventListener('abort', abort)
        reject((error as NodeJS.ErrnoException).code === 'ENOENT' ? new ReviewerUnavailableError('Codex CLI is not installed') : error)
      })
      child.on('close', (code) => {
        signal.removeEventListener('abort', abort)
        if (signal.aborted) reject(new Error('The review was cancelled.'))
        else if (code === 0) resolve()
        else reject(new Error(`codex exec exited ${code}: ${stderr.trim().split('\n').slice(-3).join(' ').slice(0, 400)}`))
      })
      child.stdin.end(prompt)
    })
    const reply = await readFile(outputFile, 'utf8')
    const { parseJsonObject } = await import('../oneShotLlm')
    return parseJsonObject(reply)
  } finally {
    await rm(scratch, { recursive: true, force: true }).catch(() => {})
  }
}

const askCodex: ReviewerCall = ({ prompt, model, signal }) => runCodexOneShot({ prompt, model, signal, schema: SECOND_OPINION_SCHEMA })

export const SECOND_OPINION_REVIEWER_CALLS: Record<SecondOpinionReviewer, ReviewerCall> = { claude: askClaude, codex: askCodex }
