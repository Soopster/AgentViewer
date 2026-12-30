// The language of the report and panel screens. Browser-safe: the tables are data.
import agentsview from './agentsview.json'
import extra from './extra.json'
import type { ArchiveDocument } from '../archive/types'
import type { PanelDocument } from '../panels/types'

export const LANGUAGES = [
  ['en', 'English'],
  ['es', 'Español'],
  ['fr', 'Français'],
  ['ja', '日本語'],
  ['ko', '한국어'],
  ['zh-CN', '简体中文'],
  ['zh-TW', '繁體中文'],
  ['az', 'Azərbaycanca'],
] as const
export type Language = (typeof LANGUAGES)[number][0]
export const isLanguage = (value: unknown): value is Language => LANGUAGES.some(([id]) => id === value)

/** The text in that language, or as it is when there is no translation. */
export function translate(text: string, language: Language): string {
  if (language === 'en') return text
  const tables = [extra, agentsview] as unknown as Record<string, Record<string, string>>[]
  for (const table of tables) if (Object.hasOwn(table[language], text)) return table[language][text]
  return text
}

// Titles and labels only. Rows, cells and names belong to the user's own work.
const KEYS = new Set(['title', 'label', 'empty', 'caption', 'detail', 'text', 'name'])
const OWN = new Set(['rows', 'items', 'days', 'refs'])
function walk(value: unknown, language: Language): unknown {
  if (Array.isArray(value)) return value.map((entry) => walk(entry, language))
  if (!value || typeof value !== 'object') return value
  const record = value as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(record).map(([key, entry]) => [
      key,
      OWN.has(key) ? entry : KEYS.has(key) && typeof entry === 'string' && record.kind !== 'prose' ? translate(entry, language) : walk(entry, language),
    ]),
  )
}

export function translateReport(document: ArchiveDocument, language: Language): ArchiveDocument {
  if (language === 'en') return document
  return {
    ...document,
    title: translate(document.title, language),
    views: walk(document.views, language) as ArchiveDocument['views'],
    // Project, agent and model choices are names; only their "All" is a word.
    controls: document.controls.map((control) => ({
      ...control,
      label: translate(control.label, language),
      options: control.options.map((option) =>
        ['project', 'provider', 'model'].includes(control.id) && option.id ? option : { ...option, label: translate(option.label, language) },
      ),
    })),
    blocks: walk(document.blocks, language) as ArchiveDocument['blocks'],
  }
}

export const translatePanel = (document: PanelDocument, language: Language): PanelDocument =>
  language === 'en'
    ? document
    : {
        ...document,
        title: translate(document.title, language),
        actions: document.actions.map((action) => ({ ...action, label: translate(action.label, language) })),
      }
