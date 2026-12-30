// Tolerant readers for Spec Kit artifacts. A model writes these files, so every marker is optional. Pure.
import type {
  ChecklistItem,
  ConstitutionDocument,
  PlanDocument,
  SpecClarification,
  SpecDocument,
  SpecItem,
  SpecStory,
  SpecTask,
  SpecTaskPhase,
  TasksDocument,
} from './types'

const CLARIFICATION = /\[NEEDS CLARIFICATION(?::\s*([^\]]*))?\]/g
const BOX = /^(\s*[-*]\s+\[)([ xX])(\]\s+)(.*)$/

/** Lines with HTML comments blanked (line numbers kept): template guidance must not read as content. */
export function visibleLines(content: string): string[] {
  return content.replace(/<!--[\s\S]*?(?:-->|$)/g, (comment) => comment.replace(/[^\n]/g, ' ')).split(/\r?\n/)
}

export function findClarifications(content: string): SpecClarification[] {
  const found: SpecClarification[] = []
  visibleLines(content).forEach((line, index) => {
    for (const match of line.matchAll(CLARIFICATION)) found.push({ index: found.length, question: match[1]?.trim() || 'Needs clarification', line: index + 1 })
  })
  return found
}

export function parseSpec(content: string): SpecDocument {
  const lines = visibleLines(content)
  const stories: SpecStory[] = [],
    requirements: SpecItem[] = [],
    criteria: SpecItem[] = []
  let title = '',
    status = '',
    story: SpecStory | null = null
  lines.forEach((line, index) => {
    const heading = line.match(/^#\s+(?:Feature Specification:\s*)?(.+)$/)
    if (heading && !title) title = heading[1]!.trim()
    const state = line.match(/^\*\*Status\*\*:\s*(.+)$/)
    if (state) status = state[1]!.trim()
    const next = line.match(/^###\s+User Story\s+(\d+)\s*[-–—:]\s*(.*?)(?:\s*\(Priority:\s*(P\d+)\))?[^)]*$/i)
    if (next) {
      story = { id: `US${next[1]}`, title: next[2]!.trim(), priority: next[3] ?? '', line: index + 1, scenarios: 0 }
      stories.push(story)
    } else if (/^##\s/.test(line)) story = null
    if (story && /^\s*\d+\.\s+\*\*Given\*\*/.test(line)) story.scenarios++
    const item = line.match(/^\s*[-*]\s+\*\*((?:FR|SC)-\d+[a-z]?)\*\*:?\s*(.*)$/)
    if (item) (item[1]!.startsWith('FR') ? requirements : criteria).push({ id: item[1]!, text: item[2]!.trim(), line: index + 1 })
  })
  const template = /\[FEATURE NAME\]/.test(title) || (!!requirements.length && requirements.every((item) => /\[specific capability/.test(item.text)))
  return { title, status, template, stories, requirements, criteria, clarifications: findClarifications(content) }
}

export function parsePlan(content: string): PlanDocument {
  const lines = visibleLines(content)
  const title =
    lines
      .find((line) => /^#\s/.test(line))
      ?.replace(/^#\s+(?:Implementation Plan:\s*)?/, '')
      .trim() ?? ''
  const context: PlanDocument['context'] = [],
    sections: string[] = []
  let inContext = false
  for (const line of lines) {
    const section = line.match(/^##\s+(.+)$/)
    if (section) {
      sections.push(section[1]!.trim())
      inContext = /^Technical Context/i.test(section[1]!)
      continue
    }
    const field = inContext && line.match(/^\*\*([^*]+)\*\*:\s*(.*)$/)
    if (field) context.push({ key: field[1]!.trim(), value: field[2]!.trim() })
  }
  const unknowns = lines.reduce((count, line) => count + (line.match(/NEEDS CLARIFICATION/g)?.length ?? 0), 0)
  return { title, template: /\[FEATURE\]/.test(title), context, unknowns, sections }
}

/** File paths a task names: a slash or a known extension, never a bare word. */
export function taskPaths(text: string): string[] {
  const found = new Set<string>()
  for (const match of text.matchAll(
    /(?<![\w/.:-])((?:[\w.@-]+\/)+[\w.@\[\]-]*|[\w@-]+\.(?:[cm]?[jt]sx?|py|go|rs|rb|java|kt|swift|cs|php|sql|md|json|ya?ml|toml|css|html|sh))(?![\w/])/g,
  )) {
    const value = match[1]!.replace(/\.$/, '')
    if (!/^(?:and|or|n|w|i)\/(?:or|a|o|e)$/i.test(value) && !value.includes('[')) found.add(value)
  }
  return [...found]
}

/** FR ids named anywhere in a task list; generated lists put ranges ("FR-001 to FR-005") on phase goals. */
export function citedRequirements(text: string): string[] {
  const found = new Set<string>()
  for (const match of text.matchAll(/\bFR-(\d+)([a-z]?)(?:\s*(?:to|through|[-–—]|\.\.\.?)\s*FR-(\d+))?/g)) {
    const width = match[1]!.length,
      from = Number(match[1]),
      to = match[3] ? Number(match[3]) : from
    found.add(`FR-${match[1]}${match[2]}`)
    for (let n = from + 1; n <= to && n - from <= 200; n++) found.add(`FR-${String(n).padStart(width, '0')}`)
  }
  return [...found]
}

export function parseTasks(content: string): TasksDocument {
  const phases: SpecTaskPhase[] = []
  let current: SpecTaskPhase | null = null
  visibleLines(content).forEach((line, index) => {
    const heading = line.match(/^##\s+(Phase\s+.+)$/i)
    if (heading) {
      const story = heading[1]!.match(/User Story\s+(\d+)/i)
      current = { title: heading[1]!.trim(), line: index + 1, story: story ? `US${story[1]}` : null, tasks: [] }
      phases.push(current)
      return
    }
    if (/^##\s/.test(line)) {
      current = null
      return
    }
    const box = line.match(BOX)
    const task = box && box[4]!.match(/^(T\d{3,})\b\s*(.*)$/)
    if (!box || !task) return
    if (!current) {
      current = { title: 'Tasks', line: index + 1, story: null, tasks: [] }
      phases.push(current)
    }
    let text = task[2]!.trim(),
      parallel = false,
      story: string | null = null
    for (let tag = text.match(/^\[(P|US\d+)\]\s*/); tag; tag = text.match(/^\[(P|US\d+)\]\s*/)) {
      if (tag[1] === 'P') parallel = true
      else story = tag[1]!
      text = text.slice(tag[0].length)
    }
    current.tasks.push({ id: task[1]!, done: box[2] !== ' ', parallel, story, text, line: index + 1, phase: phases.indexOf(current), paths: taskPaths(text) })
  })
  const kept = phases.filter((phase) => phase.tasks.length)
  kept.forEach((phase, index) => {
    for (const task of phase.tasks) task.phase = index
  })
  const all = kept.flatMap((phase) => phase.tasks)
  return {
    template: all.some((task) => /\[(?:Entity1?|language|framework)\]/.test(task.text)),
    phases: kept,
    cites: citedRequirements(visibleLines(content).join('\n')),
    total: all.length,
    done: all.filter((task) => task.done).length,
  }
}

export const allTasks = (document: TasksDocument | null): SpecTask[] => document?.phases.flatMap((phase) => phase.tasks) ?? []

export function parseChecklist(content: string): ChecklistItem[] {
  const items: ChecklistItem[] = []
  let section = ''
  visibleLines(content).forEach((line, index) => {
    const heading = line.match(/^##+\s+(.+)$/)
    if (heading) {
      section = heading[1]!.trim()
      return
    }
    const box = line.match(BOX)
    if (!box) return
    const id = box[4]!.match(/^(CHK\d+)\s*[-–—]?\s*(.*)$/)
    items.push({ id: id?.[1] ?? null, text: (id?.[2] ?? box[4]!).trim(), done: box[2] !== ' ', line: index + 1, section })
  })
  return items
}

export function parseConstitution(path: string, content: string | null): ConstitutionDocument {
  if (content === null) return { path, exists: false, title: '', version: null, placeholders: [], principles: [] }
  const lines = visibleLines(content)
  const text = lines.join('\n')
  return {
    path,
    exists: true,
    title:
      lines
        .find((line) => /^#\s/.test(line))
        ?.slice(2)
        .trim() ?? 'Constitution',
    version: text.match(/\*\*Version\*\*:\s*([0-9][\w.-]*)/)?.[1] ?? null,
    placeholders: [...new Set(text.match(/\[[A-Z][A-Z0-9_]{2,}\]/g) ?? [])],
    principles: lines.filter((line) => /^###\s+(?!\[)/.test(line)).map((line) => line.slice(4).trim()),
  }
}

/** Sets one checkbox. Throws when that line is not a checkbox, so a moved file never ticks the wrong thing. */
export function setCheckbox(content: string, line: number, done: boolean): string {
  const lines = content.split('\n')
  const current = lines[line - 1]
  const carriage = current?.endsWith('\r') ? '\r' : ''
  const box = current?.replace(/\r$/, '').match(BOX)
  if (!box) throw new Error(`Line ${line} is not a checkbox`)
  lines[line - 1] = `${box[1]}${done ? 'X' : ' '}${box[3]}${box[4]}${carriage}`
  return lines.join('\n')
}

/** Replaces the n-th visible clarification marker with the answer. */
export function answerClarification(content: string, index: number, answer: string): string {
  const masked = content.replace(/<!--[\s\S]*?(?:-->|$)/g, (comment) => comment.replace(/[^\n]/g, ' '))
  const match = [...masked.matchAll(CLARIFICATION)][index]
  const text = answer.replace(/\s+/g, ' ').trim()
  if (!match) throw new Error('That clarification is no longer in the file')
  if (!text) throw new Error('An answer is required')
  return `${content.slice(0, match.index)}${text}${content.slice(match.index! + match[0].length)}`
}
