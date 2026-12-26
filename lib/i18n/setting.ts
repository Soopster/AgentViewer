// The chosen language, shared by the terminal, the web app and the CLI.
import { panelPath, readJson, updateJson } from '../panels/jsonFile'
import { isLanguage, type Language } from './languages'

const file = () => panelPath('language.json')

export async function readLanguage(): Promise<Language> {
  const asked = process.env.AGENT_VIEWER_LANG
  if (isLanguage(asked)) return asked
  const saved = (await readJson<{ language?: string }>(file(), {})).language
  return isLanguage(saved) ? saved : 'en'
}

export async function setLanguage(language: string): Promise<void> {
  if (!isLanguage(language)) throw new Error('Unknown language.')
  await updateJson<{ language?: string }>(file(), {}, () => ({ language }))
}
