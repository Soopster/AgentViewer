// Everything the Compound Engineering views and hooks do to a repository. Node only.
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { keepLineEndings, readPackArtifact, updatePackArtifact } from '../skillPacks/artifacts'
import { ceMessage, parseCeCommand, type CeCommand } from './command'
import { compoundLibrary } from './library'
import { parseReview } from './parse'
import { advance, settle, type CeEvidence } from './pipeline'
import {
  changedSince,
  compoundAreas,
  compoundRoot,
  CONFIG_FILE,
  docsRoot,
  documentHashes,
  initProject,
  readDocuments,
  readPlan,
  readPlans,
  readSolutions,
} from './project'
import { dataDir, putPipeline, readStore, updateStore } from './store'
import { STAGE_INFO, type CeAction, type CePipeline, type CeState } from './types'

type Store = Awaited<ReturnType<typeof readStore>>
const sessionPipeline = (store: Store, root: string, session: string | undefined) =>
  store.pipelines.find((item) => item.root === root && item.status !== 'stopped' && (!session || item.session === session)) ?? null

export async function readCompound(cwd: string, session?: string): Promise<CeState> {
  const root = compoundRoot(cwd)
  const docs = docsRoot(root)
  return {
    root,
    docs,
    configured: existsSync(path.join(root, CONFIG_FILE)),
    version: compoundLibrary.version(),
    plans: readPlans(root, docs),
    solutions: readSolutions(root, docs),
    documents: readDocuments(root, docs),
    skills: compoundLibrary.skills(),
    pipeline: sessionPipeline(await readStore(), root, session),
  }
}

export const readCompoundArtifact = (cwd: string, file: string) => {
  const root = compoundRoot(cwd)
  return readPackArtifact(root, file, compoundAreas(docsRoot(root)))
}

export async function actCompound(cwd: string, action: CeAction): Promise<unknown> {
  const root = compoundRoot(cwd)
  switch (action.action) {
    case 'init':
      return { created: await initProject(root) }
    case 'save':
      return updatePackArtifact(
        root,
        action.path,
        action.sha256,
        compoundAreas(docsRoot(root)),
        path.join(root, '.compound-engineering', 'brumby-edit'),
        keepLineEndings(action.content),
      )
    case 'stop':
      return updateStore((store) => {
        const pipeline = store.pipelines.find((item) => item.id === action.pipeline && item.root === root)
        if (!pipeline) throw new Error('That pipeline no longer exists')
        Object.assign(pipeline, { status: 'stopped', reason: 'Stopped.', updatedAt: Date.now() })
        return {}
      })
    default:
      throw new Error('Unknown Compound Engineering action')
  }
}

export async function compoundTeamPlan(cwd: string, plan: string) {
  const root = compoundRoot(cwd)
  const docs = docsRoot(root)
  const found = readPlans(root, docs).find((item) => item.path === plan)
  if (!found) throw new Error(`There is no plan ${plan}`)
  // The playbook validator is Coordinator code; a repository read does not load it.
  const { teamPlaybook } = await import('./team')
  return teamPlaybook(found)
}

const reviewFile = (id: string) => path.join(dataDir(), 'reviews', `${id}.json`)

async function worktreeTree(root: string): Promise<string | null> {
  const { snapshotWorktreeTree } = await import('../checkpoints')
  return snapshotWorktreeTree(root).catch(() => null)
}

/** Records what the stage starts from, so that what it wrote can be told apart afterwards. */
async function beginStage(pipeline: CePipeline): Promise<CePipeline> {
  const docs = docsRoot(pipeline.root)
  const folder = pipeline.stage === 'compound' ? 'solutions' : 'plans'
  if (!pipeline.plan && (pipeline.stage === 'work' || pipeline.stage === 'review'))
    throw new Error(`The ${pipeline.stage} stage needs a plan. Say /ce /continue to retry the stage that writes it.`)
  let tree: string | null = null
  if (pipeline.stage === 'work') {
    tree = await worktreeTree(pipeline.root)
    if (!tree) throw new Error('The work stage needs a git repository, to tell what it changed.')
  }
  if (pipeline.stage === 'review' && !pipeline.fixing) {
    await mkdir(path.dirname(reviewFile(pipeline.id)), { recursive: true })
    await rm(reviewFile(pipeline.id), { force: true })
  }
  return { ...pipeline, tree, baseline: documentHashes(pipeline.root, path.join(docs, folder)) }
}

function stageTurn(pipeline: CePipeline): { skill: string; args: string; note?: string } {
  const skill = STAGE_INFO[pipeline.stage].skill
  const plan = pipeline.plan ?? ''
  switch (pipeline.stage) {
    case 'brainstorm':
      return {
        skill,
        args: pipeline.idea,
        note: 'PIPELINE: write a requirements-only unified plan file even if the scope is small. Do not start ce-plan yourself; end your turn once the file is written.',
      }
    case 'plan':
      return {
        skill,
        args: plan || pipeline.idea,
        note: 'PIPELINE: write a Durable implementation-ready plan with Implementation Units. Do not present the handoff menu or start ce-work; end your turn once the plan is written.',
      }
    case 'work':
      return {
        skill,
        args: `mode:return-to-caller ${plan}`,
        note: 'PIPELINE: the user explicitly directed this work in the current checkout and branch. Return your result and end the turn; do not review, push or open a PR.',
      }
    case 'review':
      return pipeline.fixing
        ? {
            skill: 'ce-work',
            args: `Apply the actionable findings in ${reviewFile(pipeline.id)} (plan: ${plan}), then verify.`,
            note: 'PIPELINE: read ce-work/references/review-findings-followup.md. Do not commit, push or open a PR.',
          }
        : {
            skill,
            args: `mode:agent plan:${plan}`,
            note: `PIPELINE: also write the exact mode:agent JSON object to ${reviewFile(pipeline.id)} before ending your turn.`,
          }
    case 'compound':
      return { skill, args: `mode:non-interactive The work of ${plan} was implemented and reviewed in this session.` }
  }
}

const head = (skill: string, args: string) => args || `Compound Engineering: ${skill.replace(/^ce-/, '')}`

/** Turns a /ce message into the turn the agent gets. Throws with the reason to show. */
export async function expandCeCommand(params: { message: string; cwd: string; session: string }): Promise<string | null> {
  const skills = compoundLibrary.list()
  const command: CeCommand | null = parseCeCommand(params.message, skills)
  if (!command) return null
  if ('error' in command) throw new Error(command.error)
  if (!skills.length) throw new Error(`The Compound Engineering files are missing from ${compoundLibrary.libraryDir()}.`)
  const root = compoundRoot(params.cwd)
  const docs = docsRoot(root)
  const context = { library: compoundLibrary.libraryDir(), adapter: compoundLibrary.adapter(), docs }
  if (command.kind === 'skill')
    return ceMessage({ ...context, head: head(command.skill, command.args), skill: command.skill, args: command.args, pipeline: null })

  const current = sessionPipeline(await readStore(), root, params.session)
  let pipeline: CePipeline,
    words = command.args,
    extra: string | undefined
  if (command.kind === 'run') {
    if (!command.args) throw new Error('Describe the change: /ce /run <what you want to build>')
    pipeline = {
      id: randomUUID(),
      root,
      cwd: params.cwd,
      session: params.session,
      idea: command.args,
      gates: command.gates,
      stage: 'brainstorm',
      status: 'running',
      reason: '',
      plan: null,
      baseline: {},
      tree: null,
      fixed: false,
      fixing: false,
      updatedAt: Date.now(),
    }
    pipeline = await beginStage(pipeline)
  } else {
    if (!current || current.status === 'done') throw new Error('There is no pipeline to continue. Start one with /ce /run <what you want to build>.')
    if (command.kind === 'next') {
      const next = advance(current)
      if (next.status === 'done') {
        await putPipeline(next)
        throw new Error('The pipeline has finished.')
      }
      pipeline = await beginStage(next)
    } else if (command.kind === 'revise') {
      if (!command.args) throw new Error('Say what to change: /ce /revise <feedback>')
      // The gate's baseline stands: the stage's documents are already its own.
      pipeline = { ...current, status: 'running', reason: '' }
      extra = `The user's review feedback on what this stage already produced (${current.plan ?? 'its output'}): ${command.args}\nUpdate those files; do not start over.`
    } else {
      // A retry keeps the stage's baseline, so what it wrote before pausing still counts.
      pipeline = { ...current, status: 'running', reason: '' }
    }
    words = ''
  }
  const turn = stageTurn(pipeline)
  await putPipeline(pipeline)
  return ceMessage({
    ...context,
    head: words || `Compound Engineering: ${STAGE_INFO[pipeline.stage].label.toLowerCase()}`,
    skill: turn.skill,
    args: turn.args,
    note: [turn.note, extra].filter(Boolean).join('\n') || undefined,
    pipeline: pipeline.id,
  })
}

async function evidenceFor(pipeline: CePipeline): Promise<CeEvidence> {
  const docs = docsRoot(pipeline.root)
  const changed = (folder: string) => changedSince(pipeline.baseline, documentHashes(pipeline.root, path.join(docs, folder)))
  const evidence: CeEvidence = {
    changedPlans: [],
    plan: pipeline.plan ? readPlan(pipeline.root, pipeline.plan) : null,
    treeChanged: false,
    review: null,
    learnings: [],
  }
  if (pipeline.stage === 'brainstorm' || pipeline.stage === 'plan') {
    const files = new Set(changed('plans'))
    evidence.changedPlans = readPlans(pipeline.root, docs).filter((plan) => files.has(plan.path))
  } else if (pipeline.stage === 'work') {
    const tree = await worktreeTree(pipeline.root)
    evidence.treeChanged = Boolean(tree && pipeline.tree && tree !== pipeline.tree)
  } else if (pipeline.stage === 'review') {
    evidence.review = await readFile(reviewFile(pipeline.id), 'utf8').then(parseReview, () => null)
  } else {
    const files = new Set(changed('solutions'))
    evidence.learnings = readSolutions(pipeline.root, docs).filter((solution) => files.has(solution.path))
  }
  return evidence
}

/** After a turn: move the session's pipeline on from what is now on disk. */
export async function settleCePipeline(id: string, session: string): Promise<{ pipeline: CePipeline; follow: boolean } | null> {
  return updateStore(async (store) => {
    const found = store.pipelines.find((item) => item.id === id)
    if (!found || found.status === 'gate' || found.status === 'done' || found.status === 'stopped') return null
    const result = settle({ ...found, session }, await evidenceFor(found))
    // A new stage is prepared and recorded before the follow-up is sent, so a crash cannot run it twice.
    if (result.follow) result.pipeline = result.pipeline.fixing ? result.pipeline : await beginStage(result.pipeline)
    Object.assign(found, result.pipeline, { updatedAt: Date.now() })
    return result
  })
}
