// Everything the Spec Kit views and hooks do to a repository. Node only.
import { randomUUID } from 'node:crypto'
import { clarifyArtifact, readArtifact, saveArtifact, toggleCheckbox } from './edit'
import { parseSpecCommand, specKitMessage, type SpecCommand } from './command'
import { advance, pipelineStages, settle } from './pipeline'
import {
  createFeature,
  currentFeature,
  featureArtifacts,
  featureDetail,
  initProject,
  isInitialized,
  listFeatureDirs,
  listFeatures,
  prepareStage,
  readConstitution,
  setCurrentFeature,
  specKitRoot,
} from './project'
import { specKitLibrary } from './library'
import { nextStep } from './insights'
import { bindFeature, putPipeline, readStore, updateStore } from './store'
import { STAGE_INFO, type SpecKitAction, type SpecKitState, type SpecPipeline, type SpecStage } from './types'

type Store = Awaited<ReturnType<typeof readStore>>

/** The session's own feature, else the checkout's `feature.json`, else the only one there is. */
function activeFeature(store: Store, root: string, session: string | undefined): string | null {
  const features = listFeatureDirs(root)
  const bound = session ? store.bindings[session] : undefined
  if (bound && bound.root === root && features.includes(bound.feature)) return bound.feature
  return currentFeature(root) ?? (features.length === 1 ? features[0]! : null)
}

const sessionPipeline = (store: Store, root: string, session: string | undefined) =>
  store.pipelines.find((item) => item.root === root && item.status !== 'stopped' && (!session || item.session === session)) ?? null

export async function readSpecKit(cwd: string, session?: string): Promise<SpecKitState> {
  const root = specKitRoot(cwd)
  const store = await readStore()
  const feature = activeFeature(store, root, session)
  return {
    root,
    initialized: isInitialized(root),
    version: specKitLibrary.version(),
    features: listFeatures(root),
    active: feature ? featureDetail(root, feature) : null,
    constitution: readConstitution(root),
    pipeline: sessionPipeline(store, root, session),
  }
}

export const readSpecArtifact = (cwd: string, path: string) => readArtifact(specKitRoot(cwd), path)

export async function actSpecKit(cwd: string, action: SpecKitAction): Promise<unknown> {
  const root = specKitRoot(cwd)
  switch (action.action) {
    case 'init':
      return { created: await initProject(root) }
    case 'select':
      await setCurrentFeature(root, action.feature)
      if (action.session) await bindFeature(action.session, root, action.feature)
      return {}
    case 'save':
      return saveArtifact(root, action.path, action.content, action.sha256)
    case 'toggle':
      return toggleCheckbox(root, action.path, action.line, action.done, action.sha256)
    case 'clarify':
      return clarifyArtifact(root, action.path, action.index, action.answer, action.sha256)
    case 'stop':
      return updateStore((store) => {
        const pipeline = store.pipelines.find((item) => item.id === action.pipeline && item.root === root)
        if (!pipeline) throw new Error('That pipeline no longer exists')
        Object.assign(pipeline, { status: 'stopped', reason: 'Stopped.', updatedAt: Date.now() })
        return {}
      })
    default:
      throw new Error('Unknown Spec Kit action')
  }
}

export async function specTeamPlan(cwd: string, feature: string) {
  const root = specKitRoot(cwd)
  if (!listFeatureDirs(root).includes(feature)) throw new Error(`There is no feature specs/${feature}`)
  const { tasks } = featureArtifacts(root, feature)
  if (!tasks) throw new Error(`specs/${feature} has no tasks.md yet`)
  // The playbook validator is Coordinator code; a repository read does not load it.
  const { teamPlaybook } = await import('./team')
  return teamPlaybook(feature, `${root}/specs/${feature}`, tasks)
}

const head = (stage: SpecStage, args: string) => args || `Spec Kit: ${STAGE_INFO[stage].label.toLowerCase()}`

/** Turns a /speckit message into the turn the agent gets, doing the stage's file work first. Throws with the reason to show. */
export async function expandSpecCommand(params: { message: string; cwd: string; session: string }): Promise<string | null> {
  const command: SpecCommand | null = parseSpecCommand(params.message)
  if (!command) return null
  if ('error' in command) throw new Error(command.error)
  if (specKitLibrary.version() === 'missing') throw new Error(`The Spec Kit files are missing from ${specKitLibrary.libraryDir()}.`)
  const root = specKitRoot(params.cwd)
  const store = await readStore()
  let feature = activeFeature(store, root, params.session)
  let pipeline = sessionPipeline(store, root, params.session)
  let stage: SpecStage,
    args = command.args,
    note: string | undefined
  if (command.kind === 'stage') {
    stage = command.stage
    // A stage typed by hand takes over from a pipeline, unless it is the pipeline's own current stage.
    if (pipeline && pipeline.stage !== stage) pipeline = null
    if (stage === 'specify') {
      if (!args) throw new Error('Describe the feature: /speckit <what you want to build>')
      feature = await createFeature(root, args)
    }
  } else if (command.kind === 'run') {
    if (command.args) feature = await createFeature(root, command.args)
    else if (!feature) throw new Error('Describe the feature: /speckit /run <what you want to build>')
    const stages = pipelineStages(command)
    const from = command.args ? 'specify' : nextStep(featureArtifacts(root, feature!)).stage
    stage = stages.includes(from) ? from : 'plan'
    pipeline = {
      id: randomUUID(),
      root,
      cwd: params.cwd,
      feature: feature!,
      session: params.session,
      stages,
      gates: command.gates,
      stage,
      status: 'running',
      reason: '',
      remaining: null,
      convergeRounds: 0,
      updatedAt: Date.now(),
    }
  } else {
    if (command.kind === 'next') {
      if (pipeline && pipeline.status !== 'done') pipeline = advance(pipeline)
      else pipeline = null
      if (pipeline?.status === 'done') {
        await putPipeline(pipeline)
        throw new Error('The pipeline has finished.')
      }
    } else if (!pipeline || pipeline.status === 'done') throw new Error('There is no pipeline to continue. Start one with /speckit /run <feature description>.')
    if (pipeline) {
      pipeline = { ...pipeline, status: 'running', reason: '' }
      stage = pipeline.stage
      feature = pipeline.feature
    } else {
      if (!feature) throw new Error('No Spec Kit feature is selected. Start one with /speckit <feature description>.')
      stage = nextStep(featureArtifacts(root, feature)).stage
    }
    if (command.kind === 'revise') {
      if (!args) throw new Error('Say what to change: /speckit /revise <feedback>')
      note = 'The ARGUMENTS are review feedback on what this stage already produced. Update those files; do not start over.'
    }
  }
  const script = await prepareStage(root, stage, feature)
  // Counted before the turn, so a first implement turn that ticks nothing is already no progress.
  if (pipeline && stage === 'implement')
    pipeline = {
      ...pipeline,
      remaining:
        featureArtifacts(root, pipeline.feature)
          .tasks?.phases.flatMap((phase) => phase.tasks)
          .filter((task) => !task.done).length ?? null,
    }
  if (pipeline) await putPipeline(pipeline)
  if (feature) await bindFeature(params.session, root, feature)
  return specKitMessage({
    head: head(stage, args),
    stage,
    args,
    library: specKitLibrary.libraryDir(),
    adapter: specKitLibrary.adapter(),
    script,
    note,
    feature: stage === 'constitution' ? null : feature,
    pipeline: pipeline?.id ?? null,
  })
}

/** After a turn: move the session's pipeline on from what is now on disk. */
export async function settleSpecPipeline(id: string, session: string): Promise<{ pipeline: SpecPipeline; follow: boolean } | null> {
  return updateStore((store) => {
    const found = store.pipelines.find((item) => item.id === id)
    if (!found || found.status === 'gate' || found.status === 'done' || found.status === 'stopped') return null
    const result = settle({ ...found, session }, featureArtifacts(found.root, found.feature))
    // Recorded before the follow-up is sent, so a crash cannot run a stage twice.
    Object.assign(found, result.pipeline, { updatedAt: Date.now() })
    if (store.bindings[found.session] === undefined) store.bindings[found.session] = { root: found.root, feature: found.feature, at: Date.now() }
    return result
  })
}
