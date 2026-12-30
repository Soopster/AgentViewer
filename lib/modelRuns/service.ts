import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { estimateSessionCostUsd } from '../analytics'
import { withFileLock } from '../fileLock'
import { readPluginSettingsFile } from '../plugins/settingsFile'
import { listProviderInstances, withProviderInstance } from '../providerInstances'
import { rememberSessionInstances } from '../sessionInstances'
import { drainTurnStream } from '../schedules/turnOutcome'
import { createWorktreeTask, findRepoRoot } from '../worktreeTasks'
import type { Candidate, ModelRun, ModelRunsService } from '../plugins/modelRuns'
import { checkout, checkoutRoot, inspect, stage } from './git'

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500)
const filename = (dir: string, id: string) => {
  if (!/^\d{13}-[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid run')
  return path.join(dir, id + '.json')
}
async function save(dir: string, run: ModelRun) {
  const file = filename(dir, run.id)
  const tmp = file + '.' + randomUUID()
  await writeFile(tmp, JSON.stringify(run), { mode: 0o600 })
  await rename(tmp, file)
}
async function load(dir: string, id: string, root: string) {
  const run: ModelRun = JSON.parse(await readFile(filename(dir, id), 'utf8'))
  if (run.root !== root || run.id !== id) throw new Error('Run belongs to a different repository.')
  try {
    process.kill(run.pid, 0)
  } catch {
    for (const item of run.candidates) if (!item.finished) item.status = 'interrupted'
    run.settled = true
  }
  return run
}

async function dispatch(run: ModelRun, item: Candidate, checkpoint: () => Promise<void>) {
  const { account, provider, model } = item
  const { createNewViewSession, streamViewSessionTurn } = await import('../sessionBackend')
  await withProviderInstance(account, provider, async () => {
    const cwd = item.path!
    const session = await createNewViewSession({ provider, cwd, title: run.prompt.slice(0, 80) })
    if (!session.sessionId || session.cwd !== cwd || session.provider !== provider) throw new Error('Provider opened a different workspace.')
    const identify = (id: string) => {
      item.sessionId = id
      rememberSessionInstances(provider, [id], account)
    }
    identify(session.sessionId)
    item.status = 'running'
    await checkpoint()
    const response = await streamViewSessionTurn({
      provider,
      sessionId: session.sessionId,
      signal: new AbortController().signal,
      body: { cwd, isPendingSession: session.isPending, message: run.prompt, providerInstanceId: account, ...(model ? { model } : {}) },
    })
    if (!response.ok || !response.body) throw new Error((await response.text()).slice(0, 300) || 'Provider refused turn')
    const failure = await drainTurnStream(response.body, (id) => {
      if (id === item.sessionId) return
      identify(id)
      void checkpoint().catch(() => {})
    })
    if (failure !== null) throw new Error(failure || 'Turn failed')
    item.status = 'complete'
    item.finished = Date.now()
    // Some adapters persist transcripts later or omit usage. Neither invalidates a completed turn.
    try {
      const adapter = await (await import('../adapters/registry')).getSessionAdapter(provider)
      const page = await adapter.readAllMessages?.(item.sessionId!)
      if (page) {
        item.cost = estimateSessionCostUsd(page.messages, model)
        const content = page.messages.findLast((m) => m.type === 'assistant' && !m.parent_tool_use_id)?.message.content
        item.answer = (
          typeof content === 'string' ? content : Array.isArray(content) ? content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n') : ''
        ).slice(0, 3000)
      }
    } catch {
      /* Optional transcript metadata. */
    }
  })
}

// Provision serially (the checkout shares Git metadata), then run turns in parallel.
// Persist intermediate identities even if a picker closes before a provider responds.
async function execute(dir: string, run: ModelRun) {
  let writes = Promise.resolve()
  const checkpoint = () => (writes = writes.catch(() => {}).then(() => save(dir, run)))
  const jobs: Promise<void>[] = []
  for (const [index, item] of run.candidates.entries()) {
    try {
      const task = await createWorktreeTask(run.root, 'compare-' + run.id.slice(14, 22) + '-' + (index + 1) + '-' + item.account, run.base)
      item.branch = task.branch
      item.path = task.path
      await checkpoint()
    } catch (error) {
      item.error = message(error)
      item.status = 'failed'
      item.finished = Date.now()
      continue
    }
    jobs.push(
      (async () => {
        try {
          await dispatch(run, item, checkpoint)
        } catch (error) {
          item.status = 'failed'
          item.error = message(error)
        }
        item.finished ??= Date.now()
        try {
          item.files = (await inspect(run, item)).files
        } catch (error) {
          item.error ??= message(error)
        }
        await checkpoint()
      })(),
    )
  }
  await Promise.allSettled(jobs)
  run.settled = true
  await checkpoint()
}

export const modelRuns: ModelRunsService = async (cwd, request, signal) => {
  if (readPluginSettingsFile().disabled.includes('model-runs')) throw new Error('Model runs disabled')
  if (!cwd || !path.isAbsolute(cwd)) throw new Error('Choose a Git repository.')
  const root = await checkoutRoot(cwd)
  const dir = path.join(/* turbopackIgnore: true */ process.cwd(), '.brumby-data', 'model-runs', createHash('sha256').update(root).digest('hex'))
  const instances = await listProviderInstances()
  const account = (id: string) => {
    const found = instances.find((i) => i.id === id)
    if (!found) throw new Error('Select an enabled provider account.')
    return found
  }
  signal?.throwIfAborted()
  if (request.action === 'list') {
    const names = await readdir(dir).catch((e) => {
      if (e.code === 'ENOENT') return [] as string[]
      throw e
    })
    const runs = await Promise.all(
      names
        .filter((n) => n.endsWith('.json'))
        .sort()
        .reverse()
        .slice(0, 20)
        .map((name) => load(dir, name.slice(0, -5), root)),
    )
    return { board: { accounts: instances.map((i) => ({ id: i.id, label: i.displayName })), runs } }
  }
  if (request.action === 'models') {
    const target = account(request.account)
    const { readViewSessionModels } = await import('../sessionReads')
    const list = await withProviderInstance(target.id, target.provider, () => readViewSessionModels('new-' + target.id, target.provider))
    return { models: list.models.map((m) => m.value) }
  }
  if (request.action === 'start') {
    const { base, branch } = await checkout(root)
    if (!branch || (await findRepoRoot(root)) !== root) throw new Error('Start in the main checkout on a named branch.')
    const { choices, prompt } = request
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 64000 || /^[!/]/.test(prompt.trim()))
      throw new Error('Enter a regular prompt up to 64,000 characters.')
    if (!Array.isArray(choices) || choices.length < 2 || choices.length > 4) throw new Error('Choose two to four models.')
    const candidates = choices.map((choice): Candidate => {
      const instance = account(choice.account)
      if (typeof choice.model !== 'string' || choice.model.length > 256 || /[\r\n\0]/.test(choice.model)) throw new Error('Invalid model')
      return { provider: instance.provider, account: instance.id, model: choice.model.trim(), status: 'starting' }
    })
    if (new Set(candidates.map((c) => JSON.stringify([c.account, c.model]))).size !== candidates.length) throw new Error('Choose distinct models or accounts.')
    const started = Date.now()
    const run: ModelRun = { root, branch, base, prompt, candidates, pid: process.pid, started, id: started + '-' + randomUUID() }
    await mkdir(dir, { recursive: true, mode: 0o700 })
    signal?.throwIfAborted()
    await save(dir, run)
    void execute(dir, run).catch((error) => console.error('Model run persistence failed', error))
    return { run: structuredClone(run) }
  }
  const read = async () => {
    const run = await load(dir, request.id, root)
    const item = run.candidates[request.index]
    if (!Number.isInteger(request.index) || !item || !item.finished) throw new Error('Wait for this candidate to finish.')
    return { run, item }
  }
  if (request.action === 'review') {
    const { run, item } = await read()
    return { review: await inspect(run, item) }
  }
  if (request.action !== 'stage') throw new Error('Unknown operation')
  return withFileLock(path.join(dir, 'stage'), async () => {
    const { run, item } = await read()
    if (!run.settled) throw new Error('Wait for all models to finish.')
    await stage(run, item, request.revision)
    run.staged = request.index
    await save(dir, run)
    return { run }
  })
}
