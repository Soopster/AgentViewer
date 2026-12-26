// Choosing the language of the report and panel screens.
import { LANGUAGES } from '../i18n/languages'
import { readLanguage, setLanguage } from '../i18n/setting'
import type { PanelModule } from './types'

export const language: PanelModule = {
  async read() {
    const current = await readLanguage()
    return {
      title: 'Language',
      note: 'Reports and list panels are translated. The rest of the app stays in English.',
      rows: LANGUAGES.map(([id, name]) => ({ id, label: name, right: id === current ? '✓' : '' })),
      actions: [{ id: 'use', key: 'u', label: 'use', row: true }],
    }
  },
  async act({ action, id = '' }) {
    if (action !== 'use') throw new Error('Unknown action.')
    await setLanguage(id)
    return `Language set to ${LANGUAGES.find(([entry]) => entry === id)?.[1]}`
  },
}
