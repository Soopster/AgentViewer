// What upstream Spec Kit's `specify init` and helper scripts do, in TypeScript, on the same layout. Node only.
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { mkdir, readdir, writeFile, rename } from 'node:fs/promises'
import path from 'node:path'
import { specKitLibrary } from './library'
import { parseChecklist, parseConstitution, parsePlan, parseSpec, parseTasks } from './parse'
import { featureInsights, featureStages, nextStep, specWritten, planWritten, tasksWritten, type FeatureArtifacts } from './insights'
import type { ArtifactInfo, ArtifactKind, ChecklistDocument, ConstitutionDocument, FeatureDetail, FeatureSummary, SpecStage } from './types'

export const CONSTITUTION_PATH = '.specify/memory/constitution.md'
const TEMPLATES = ['spec-template', 'plan-template', 'tasks-template', 'checklist-template', 'constitution-template'] as const
const MAX_ARTIFACT_BYTES = 1_000_000

export function readText(file: string): string | null {
  try {
    const info = statSync(file)
    return info.isFile() && info.size <= MAX_ARTIFACT_BYTES ? readFileSync(file, 'utf8') : null
  } catch {
    return null
  }
}

/** The directory holding `.specify/`, else the checkout root, never above the checkout `cwd` is in. */
export function specKitRoot(cwd: string): string {
  const start = path.resolve(cwd)
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (existsSync(path.join(/* turbopackIgnore: true */ dir, '.specify')) || existsSync(path.join(/* turbopackIgnore: true */ dir, '.git'))) {
      try {
        return realpathSync(dir)
      } catch {
        return dir
      }
    }
    if (path.dirname(dir) === dir) {
      try {
        return realpathSync(start)
      } catch {
        return start
      }
    }
  }
}

export const isInitialized = (root: string) => existsSync(path.join(root, '.specify'))

async function writeNew(file: string, content: string): Promise<boolean> {
  await mkdir(path.dirname(file), { recursive: true })
  try {
    await writeFile(file, content, { flag: 'wx' })
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  }
}

const localized = (content: string) => content.replace(/__SPECKIT_COMMAND_([A-Z]+)__/g, (_, name: string) => `/speckit /${name.toLowerCase()}`)

/** Overrides, then the project's templates, then the vendored ones. Presets and extensions are not composed. */
export function templatePath(root: string, name: string): string {
  const local = [path.join(root, '.specify/templates/overrides', `${name}.md`), path.join(root, '.specify/templates', `${name}.md`)]
  return local.find((file) => existsSync(file)) ?? specKitLibrary.template(name)
}

/** Adds what is missing and never overwrites. Returns the files it created. */
export async function initProject(root: string): Promise<string[]> {
  const created: string[] = []
  const add = async (relative: string, content: string) => {
    if (await writeNew(path.join(root, relative), content)) created.push(relative)
  }
  for (const name of TEMPLATES) await add(`.specify/templates/${name}.md`, localized(readFileSync(specKitLibrary.template(name), 'utf8')))
  await add(CONSTITUTION_PATH, localized(readFileSync(templatePath(root, 'constitution-template'), 'utf8')))
  await add('.specify/.gitignore', 'feature.json\n')
  await add(
    '.specify/init-options.json',
    `${JSON.stringify({ ai: 'brumby', script: 'none', feature_numbering: 'sequential', speckit_version: specKitLibrary.version() }, null, 2)}\n`,
  )
  return created
}

const STOP_WORDS = new Set(
  'i a an the to for of in on at by with from is are was were be been being have has had do does did will would should could can may might must shall this that these those my your our their want need add get set'.split(
    ' ',
  ),
)

export function featureSlug(description: string): string {
  const words = description
    .toLowerCase()
    .replace(/[^\p{L}\p{Nd}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  const meaningful = words.filter(
    (word) =>
      !STOP_WORDS.has(word) &&
      (word.length >= 3 || !/^[\x00-\x7f]+$/.test(word) || new RegExp(`(?<![0-9A-Za-z_])${word.toUpperCase()}(?![0-9A-Za-z_])`).test(description)),
  )
  const chosen = meaningful.length ? meaningful.slice(0, meaningful.length === 4 ? 4 : 3) : words.slice(0, 3)
  return chosen.join('-').slice(0, 60).replace(/-+$/, '') || 'feature'
}

export function listFeatureDirs(root: string): string[] {
  try {
    return readdirSync(path.join(root, 'specs'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort()
  } catch {
    return []
  }
}

export function currentFeature(root: string): string | null {
  const env = readText(path.join(root, '.specify/feature.json'))
  if (!env) return null
  try {
    const value = String((JSON.parse(env) as { feature_directory?: unknown }).feature_directory ?? '')
    const id = path.relative(path.join(root, 'specs'), path.resolve(root, value))
    return id && !id.startsWith('..') && !id.includes(path.sep) && existsSync(path.join(root, 'specs', id)) ? id : null
  } catch {
    return null
  }
}

export async function setCurrentFeature(root: string, id: string): Promise<void> {
  if (!listFeatureDirs(root).includes(id)) throw new Error(`There is no feature specs/${id}`)
  const file = path.join(root, '.specify/feature.json')
  await mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify({ feature_directory: `specs/${id}` })}\n`)
  await rename(temporary, file)
}

/** The next sequential feature directory with a seeded spec. An untouched one for the same name is reused. */
export async function createFeature(root: string, description: string): Promise<string> {
  await initProject(root)
  const slug = featureSlug(description)
  const existing = listFeatureDirs(root)
  const untouched = existing.find((id) => id.replace(/^(?:\d{8}-\d{6}|\d{3,})-/, '') === slug && !specWritten(readSpec(root, id)))
  let id = untouched
  if (!id) {
    let number = existing.reduce((highest, name) => (/^\d{8}-/.test(name) ? highest : Math.max(highest, Number(name.match(/^(\d{3,})-/)?.[1] ?? 0))), 0) + 1
    await mkdir(path.join(root, 'specs'), { recursive: true })
    // mkdir is the claim: two sessions specifying at once get different numbers.
    for (; ; number++) {
      const name = `${String(number).padStart(3, '0')}-${slug}`
      try {
        await mkdir(path.join(root, 'specs', name))
        id = name
        break
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  }
  const today = new Date().toLocaleDateString('en-CA')
  await writeNew(
    path.join(root, 'specs', id, 'spec.md'),
    localized(readFileSync(templatePath(root, 'spec-template'), 'utf8'))
      .replace('[DATE]', today)
      .replace('[###-feature-name]', id),
  )
  await setCurrentFeature(root, id)
  return id
}

const readSpec = (root: string, id: string) => {
  const text = readText(path.join(root, 'specs', id, 'spec.md'))
  return text === null ? null : parseSpec(text)
}

export function readConstitution(root: string): ConstitutionDocument {
  return parseConstitution(CONSTITUTION_PATH, readText(path.join(root, CONSTITUTION_PATH)))
}

function checklistsOf(root: string, id: string): ChecklistDocument[] {
  const dir = path.join(root, 'specs', id, 'checklists')
  let names: string[] = []
  try {
    names = readdirSync(dir)
      .filter((name) => name.endsWith('.md'))
      .sort()
  } catch {}
  return names.map((file) => {
    const items = parseChecklist(readText(path.join(dir, file)) ?? '')
    return { name: file.slice(0, -3), path: `specs/${id}/checklists/${file}`, items, done: items.filter((item) => item.done).length }
  })
}

export function featureArtifacts(root: string, id: string): FeatureArtifacts {
  const text = (name: string) => readText(path.join(root, 'specs', id, name))
  const plan = text('plan.md'),
    tasks = text('tasks.md')
  return {
    spec: readSpec(root, id),
    plan: plan === null ? null : parsePlan(plan),
    tasks: tasks === null ? null : parseTasks(tasks),
    checklists: checklistsOf(root, id),
    constitution: readConstitution(root),
  }
}

function artifactList(root: string, id: string, checklists: ChecklistDocument[]): ArtifactInfo[] {
  const base = `specs/${id}`
  const fixed = (name: string, kind: ArtifactKind, label: string): ArtifactInfo => ({
    path: `${base}/${name}`,
    kind,
    label,
    exists: existsSync(path.join(root, base, name)),
  })
  let contracts: string[] = []
  try {
    contracts = readdirSync(path.join(root, base, 'contracts'), { withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort()
  } catch {}
  return [
    fixed('spec.md', 'spec', 'Spec'),
    fixed('plan.md', 'plan', 'Plan'),
    fixed('tasks.md', 'tasks', 'Tasks'),
    ...[
      fixed('research.md', 'research', 'Research'),
      fixed('data-model.md', 'data-model', 'Data model'),
      fixed('quickstart.md', 'quickstart', 'Quickstart'),
    ].filter((item) => item.exists),
    ...contracts.map((name) => ({ path: `${base}/contracts/${name}`, kind: 'contract' as const, label: `contracts/${name}`, exists: true })),
    ...checklists.map((list) => ({ path: list.path, kind: 'checklist' as const, label: `checklist: ${list.name}`, exists: true })),
    { path: CONSTITUTION_PATH, kind: 'constitution', label: 'Constitution', exists: existsSync(path.join(root, CONSTITUTION_PATH)) },
  ]
}

function summarize(id: string, artifacts: FeatureArtifacts): FeatureSummary {
  const slug = id.replace(/^(?:\d{8}-\d{6}|\d{3,})-/, '').replace(/-/g, ' ')
  const title = specWritten(artifacts.spec) && artifacts.spec!.title ? artifacts.spec!.title : slug
  const tasks = tasksWritten(artifacts.tasks) ? artifacts.tasks! : null
  return { id, dir: `specs/${id}`, title, stage: nextStep(artifacts).stage, done: tasks?.done ?? 0, total: tasks?.total ?? 0 }
}

export const listFeatures = (root: string): FeatureSummary[] => listFeatureDirs(root).map((id) => summarize(id, featureArtifacts(root, id)))

export function featureDetail(root: string, id: string): FeatureDetail {
  const artifacts = featureArtifacts(root, id)
  return {
    ...summarize(id, artifacts),
    artifacts: artifactList(root, id, artifacts.checklists),
    spec: artifacts.spec,
    plan: artifacts.plan,
    tasks: artifacts.tasks,
    checklists: artifacts.checklists,
    insights: featureInsights(artifacts),
    stages: featureStages(artifacts),
    next: nextStep(artifacts),
  }
}

/** The upstream scripts' prerequisite checks, answering the JSON each command expects. Throws with what to run first. */
export async function prepareStage(root: string, stage: SpecStage, feature: string | null): Promise<Record<string, unknown>> {
  await initProject(root)
  const template = (name: string) => templatePath(root, name)
  if (stage === 'constitution') return { TEMPLATE_NAME: 'constitution-template', TEMPLATE_PATH: template('constitution-template') }
  if (!feature) throw new Error('No Spec Kit feature is selected. Start one with /speckit <feature description>, or pick one in the Spec Kit panel.')
  const directory = path.join(root, 'specs', feature)
  const file = (name: string) => path.join(directory, name)
  const base = { REPO_ROOT: root, BRANCH: feature, FEATURE_DIR: directory, FEATURE_SPEC: file('spec.md'), IMPL_PLAN: file('plan.md'), TASKS: file('tasks.md') }
  if (stage === 'specify')
    return {
      SPECIFY_FEATURE_DIRECTORY: `specs/${feature}`,
      SPEC_FILE: base.FEATURE_SPEC,
      TEMPLATE_NAME: 'spec-template',
      TEMPLATE_PATH: template('spec-template'),
    }
  const artifacts = featureArtifacts(root, feature)
  const need = (ok: boolean, what: string, run: SpecStage) => {
    if (!ok) throw new Error(`specs/${feature} has no ${what} yet. Run /speckit /${run} first.`)
  }
  need(specWritten(artifacts.spec), 'written spec.md', 'specify')
  if (stage === 'clarify') return base
  if (stage === 'plan') {
    await writeNew(
      file('plan.md'),
      localized(readFileSync(template('plan-template'), 'utf8'))
        .replaceAll('[DATE]', new Date().toLocaleDateString('en-CA'))
        .replaceAll('[###-feature-name]', feature),
    )
    return { FEATURE_SPEC: base.FEATURE_SPEC, IMPL_PLAN: base.IMPL_PLAN, FEATURE_DIR: directory, BRANCH: feature }
  }
  need(planWritten(artifacts.plan), 'written plan.md', 'plan')
  const docs = ['research.md', 'data-model.md', 'quickstart.md'].filter((name) => existsSync(file(name)))
  if ((await readdir(file('contracts')).catch(() => [])).length) docs.splice(2, 0, 'contracts/')
  if (stage === 'tasks') return { FEATURE_DIR: directory, AVAILABLE_DOCS: docs, TASKS: base.TASKS, TASKS_TEMPLATE_PATH: template('tasks-template') }
  if (stage === 'checklist') return { FEATURE_DIR: directory, AVAILABLE_DOCS: docs, TEMPLATE_PATH: template('checklist-template') }
  need(tasksWritten(artifacts.tasks), 'tasks.md', 'tasks')
  return { FEATURE_DIR: directory, AVAILABLE_DOCS: [...docs, 'tasks.md'] }
}
