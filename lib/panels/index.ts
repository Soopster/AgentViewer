// Each panel's module loads when first used.
import { translatePanel } from '../i18n/languages'
import { readLanguage } from '../i18n/setting'
import { PANEL_IDS, type PanelId, type PanelModule, type PanelService } from './types'

const LOADERS: Record<PanelId, () => Promise<PanelModule>> = {
  'chat-import': async () => (await import('./chatImport')).chatImport,
  'friction-issues': async () => (await import('./frictionIssues')).frictionIssues,
  'semantic-search': async () => (await import('./semanticSearch')).semanticSearchPanel,
  'session-trash': async () => (await import('./sessionTrash')).sessionTrash,
  'session-recall': async () => (await import('./recall')).recall,
  'image-search': async () => (await import('./imageSearch')).imageSearch,
  'archive-sync': async () => (await import('./archiveSync')).archiveSync,
  'session-filter': async () => (await import('./sessionFilter')).sessionFilter,
  language: async () => (await import('./language')).language,
  about: async () => (await import('./about')).about,
  'project-map': async () => (await import('./projectMap')).projectMap,
}

export const isPanelId = (value: unknown): value is PanelId => PANEL_IDS.includes(value as PanelId)

export const panelService: PanelService = {
  read: async (request) => translatePanel(await (await LOADERS[request.panel]()).read(request), await readLanguage()),
  act: async (request) => (await LOADERS[request.panel]()).act(request),
}
