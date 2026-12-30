// Your own first-prompt patterns for automated sessions, on top of the built-in classifier.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { archiveDirectory } from './store'
import type { ArchiveRecord } from './types'

export type AutomatedPatterns = { prefixes: string[]; substrings: string[]; exactMatches: string[] }

export const automatedFile = () => path.join(archiveDirectory(), 'automated.json')

export async function readAutomatedPatterns(): Promise<AutomatedPatterns> {
  let parsed: Partial<AutomatedPatterns> = {}
  try {
    parsed = JSON.parse(await readFile(automatedFile(), 'utf8')) as Partial<AutomatedPatterns>
  } catch {
    /* none configured */
  }
  const clean = (list: unknown) =>
    Array.isArray(list)
      ? [
          ...new Set(
            list
              .filter((entry): entry is string => typeof entry === 'string')
              .map((entry) => entry.trim())
              .filter((entry) => entry && entry.length <= 1024),
          ),
        ]
      : []
  return { prefixes: clean(parsed.prefixes), substrings: clean(parsed.substrings), exactMatches: clean(parsed.exactMatches) }
}

/** Marks one-prompt sessions whose opening matches; the stored records are untouched. */
export function applyAutomatedPatterns(records: ArchiveRecord[], { prefixes, substrings, exactMatches }: AutomatedPatterns): ArchiveRecord[] {
  if (!prefixes.length && !substrings.length && !exactMatches.length) return records
  return records.map((record) => {
    const opening = record.opening
    if (
      !opening ||
      record.prompts > 1 ||
      !(prefixes.some((entry) => opening.startsWith(entry)) || substrings.some((entry) => opening.includes(entry)) || exactMatches.includes(opening.trim()))
    )
      return record
    return { ...record, health: { ...record.health, archetype: 'automation' as const } }
  })
}
