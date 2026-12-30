// Project mapping rules (AgentsView's Data page): sessions under a folder are
// reported as one named project. Records are relabelled as reports read them,
// so removing a rule puts everything back.
import { homedir } from 'node:os'
import { projectName, projectRoot } from '../archive/reports/shared'
import { readArchive } from '../archive/store'
import type { ArchiveRecord } from '../archive/types'
import { panelPath, readJson, updateJson } from './jsonFile'
import type { PanelDocument, PanelModule } from './types'

export type ProjectRule = { prefix: string; project: string }

const file = () => panelPath('projects.json')
export const readProjectRules = () => readJson<ProjectRule[]>(file(), [])

const folder = (value: string) =>
  value
    .trim()
    .replace(/^~(?=$|[\\/])/, homedir())
    .replace(/(.)[\\/]+$/, '$1')

export async function mapProject(prefix: string, project: string): Promise<void> {
  const rule = { prefix: folder(prefix), project: project.trim() }
  if (!/^([\\/]|[A-Za-z]:)/.test(rule.prefix)) throw new Error('The folder must be a full path (~ is allowed).')
  if (!rule.project) throw new Error('Give the project a name.')
  await updateJson<ProjectRule[]>(file(), [], (rules) => [...rules.filter((entry) => entry.prefix !== rule.prefix), rule])
}

export async function unmapProject(prefix: string): Promise<boolean> {
  const wanted = folder(prefix)
  let found = false
  await updateJson<ProjectRule[]>(file(), [], (rules) => rules.filter((entry) => !(entry.prefix === wanted && (found = true))))
  return found
}

/** The name a folder is mapped to by its longest matching rule, else the folder. */
export function mappedFolder(cwd: string | null, rules: readonly ProjectRule[]): string | null {
  if (!cwd) return cwd
  let best: ProjectRule | undefined
  for (const rule of rules) {
    const under = cwd === rule.prefix || cwd.startsWith(`${rule.prefix}/`) || cwd.startsWith(`${rule.prefix}\\`)
    if (under && rule.prefix.length > (best?.prefix.length ?? 0)) best = rule
  }
  return best ? best.project : cwd
}

export const applyProjectRules = (records: ArchiveRecord[], rules: readonly ProjectRule[]) =>
  rules.length ? records.map((record) => ({ ...record, cwd: mappedFolder(record.cwd, rules) })) : records

/** Every project on record, after mapping, with the folders behind it. */
export async function projectInventory() {
  const rules = await readProjectRules()
  const projects = new Map<string, { project: string; sessions: number; last: number; folders: Set<string> }>()
  for (const record of Object.values((await readArchive()).records)) {
    const root = projectRoot(record.cwd)
    const project = projectRoot(mappedFolder(record.cwd, rules))
    const entry = projects.get(project) ?? { project, sessions: 0, last: 0, folders: new Set<string>() }
    entry.sessions += 1
    entry.last = Math.max(entry.last, record.endedAt ?? record.modified)
    if (root) entry.folders.add(root)
    projects.set(project, entry)
  }
  return [...projects.values()]
    .sort((a, b) => b.sessions - a.sessions)
    .map((entry) => ({ ...entry, name: projectName(entry.project), folders: [...entry.folders].sort() }))
}

export const projectMap: PanelModule = {
  async read({ query }): Promise<PanelDocument> {
    const rules = await readProjectRules()
    const matches = (text: string) => !query || text.toLowerCase().includes(query.toLowerCase())
    const projects = (await projectInventory()).filter((entry) => matches(`${entry.name} ${entry.folders.join(' ')}`))
    return {
      title: 'Project mapping',
      note: `${projects.length} projects · ${rules.length} rules. Rules change how reports group sessions; nothing is moved.`,
      rows: [
        ...rules
          .filter((rule) => matches(`${rule.prefix} ${rule.project}`))
          .map((rule) => ({ id: `rule:${rule.prefix}`, label: `⇢ ${rule.project}`, detail: rule.prefix, right: 'rule' })),
        ...projects.map((entry) => ({
          id: `project:${entry.project}`,
          label: entry.name,
          detail: entry.folders.join(' · '),
          right: `${entry.sessions} · ${new Date(entry.last).toISOString().slice(0, 10)}`,
          body: entry.folders.join('\n') || 'No folder recorded.',
        })),
      ],
      actions: [
        { id: 'rename', key: 'r', label: 'rename or merge', row: true, input: 'Project name' },
        { id: 'map', key: 'a', label: 'add rule', input: 'Folder = name' },
        { id: 'unmap', key: 'x', label: 'remove rule', row: true, confirm: 'Remove this rule?' },
      ],
    }
  },
  async act({ action, id = '', value = '' }) {
    if (action === 'map') {
      const [prefix, ...name] = value.split('=')
      await mapProject(prefix, name.join('='))
      return 'Rule added'
    }
    if (action === 'unmap') {
      if (!id.startsWith('rule:') || !(await unmapProject(id.slice(5)))) throw new Error('Select a rule.')
      return 'Rule removed'
    }
    if (action === 'rename') {
      if (id.startsWith('rule:')) {
        await mapProject(id.slice(5), value)
        return 'Rule renamed'
      }
      const entry = (await projectInventory()).find((found) => `project:${found.project}` === id)
      if (!entry?.folders.length) throw new Error('This project has no folder to map.')
      for (const path of entry.folders) await mapProject(path, value)
      return `${entry.folders.length} folder${entry.folders.length === 1 ? '' : 's'} now report as ${value.trim()}`
    }
    throw new Error('Unknown action.')
  },
}
