// One directory per project under the user's home, because a project can span repositories. A TUI, a
// daemon and the CLI all write it, so every change is a locked read-modify-write replaced by rename.
import { existsSync } from 'node:fs'
import { chmod, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import { RUNNING_DEFAULT, type Project, type ProjectThread } from './model'

const PROJECT_ID = /^[a-z0-9][a-z0-9-]{0,63}$/

export const projectsDirectory = () => process.env.BRUMBY_PROJECTS_DIR || path.join(homedir(), '.brumby', 'projects')

export function projectDirectory(id: string): string {
  if (!PROJECT_ID.test(id)) throw new Error(`Not a project id: ${id.slice(0, 80)}`)
  return path.join(projectsDirectory(), id)
}

export const anyProjects = () => existsSync(/* turbopackIgnore: true */ projectsDirectory())

const projectFile = (id: string) => path.join(projectDirectory(id), 'project.json')

/** Null when there is no such project. One that cannot be parsed throws, so nothing overwrites it. */
export async function readProject(id: string): Promise<Project | null> {
  let source: string
  try {
    source = await readFile(projectFile(id), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
  let parsed: { version?: number; project?: Project }
  try {
    parsed = JSON.parse(source)
  } catch {
    throw new Error(`${projectFile(id)} is not valid JSON; fix or remove it`)
  }
  if (parsed.version !== 1 || !parsed.project) throw new Error(`${projectFile(id)} is not a project this version can read`)
  // Fields added since a project was written.
  return { ...{ maxRunning: RUNNING_DEFAULT, alerts: 'attention' as const, pullRequests: 'asked' as const, setup: [], outputs: [] }, ...parsed.project }
}

async function write(project: Project): Promise<void> {
  const file = projectFile(project.id)
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, JSON.stringify({ version: 1, project }, null, 2), { mode: 0o600 })
  await chmod(temporary, 0o600)
  await rename(temporary, file)
}

export async function insertProject(project: Project): Promise<void> {
  await mkdir(projectDirectory(project.id), { recursive: true, mode: 0o700 })
  await withFileLock(projectFile(project.id), async () => {
    if (await readProject(project.id)) throw new Error(`Project ${project.id} already exists`)
    await write(project)
  })
}

/** `change` returning false leaves the file as it was. */
export async function updateProject(id: string, change: (project: Project) => void | false, now = Date.now()): Promise<Project> {
  if (!(await readProject(id))) throw new Error(`No project "${id}"`)
  return withFileLock(projectFile(id), async () => {
    const project = await readProject(id)
    if (!project) throw new Error(`No project "${id}"`)
    if (change(project) === false) return project
    project.updatedAt = now
    await write(project)
    return project
  })
}

/** Every project, newest first: a list ordered by change would move under the reader
 * whenever a thread worked. Ones that cannot be read are named rather than dropped. */
export async function listProjects(): Promise<{ projects: Project[]; problems: string[] }> {
  const names = await readdir(/* turbopackIgnore: true */ projectsDirectory()).catch(() => [] as string[])
  const projects: Project[] = [],
    problems: string[] = []
  for (const name of names.filter((entry) => PROJECT_ID.test(entry))) {
    try {
      const project = await readProject(name)
      if (project) projects.push(project)
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error))
    }
  }
  return { projects: projects.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id)), problems }
}

/** Which project a session belongs to, and as what. Null for every ordinary session. */
export async function projectForSession(sessionId: string): Promise<{ project: Project; thread: ProjectThread | null } | null> {
  for (const project of (await listProjects()).projects) {
    if (project.coordinator.session?.sessionId === sessionId) return { project, thread: null }
    const thread = project.threads.find((item) => item.session?.sessionId === sessionId)
    if (thread) return { project, thread }
  }
  return null
}

export async function deleteProjectDirectory(id: string): Promise<void> {
  await rm(projectDirectory(id), { recursive: true, force: true })
}
