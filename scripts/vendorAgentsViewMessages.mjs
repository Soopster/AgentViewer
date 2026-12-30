// node scripts/vendorAgentsViewMessages.mjs <agentsview clone>
// Takes AgentsView's translations (MIT) of the strings our report and panel
// screens show. Strings it does not have are in lib/i18n/extra.json.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const clone = process.argv[2]
if (!clone) throw new Error('Give the AgentsView checkout.')
export const LANGUAGES = ['es', 'fr', 'ja', 'ko', 'zh-CN', 'zh-TW', 'az']
export function ourStrings(root = '.') {
  const found = new Set()
  for (const dir of ['lib/archive/reports', 'lib/panels'])
    for (const file of readdirSync(join(root, dir))) {
      const source = readFileSync(join(root, dir, file), 'utf8')
      for (const match of source.matchAll(/(?:title|label|empty|caption|name|detail|text): '([^'\n]{2,})'/g)) found.add(match[1])
      for (const match of source.matchAll(/option\('\w+', '([^']+)', \[(.*?)\]\)/g)) {
        found.add(match[1])
        for (const entry of match[2].matchAll(/\['[\w-]+', '([^']+)'\]/g)) found.add(entry[1])
      }
    }
  return [...found].sort()
}

const messages = (language) => JSON.parse(readFileSync(join(clone, 'frontend/messages', `${language}.json`), 'utf8'))
const english = messages('en')
const keys = new Map()
for (const [key, value] of Object.entries(english)) if (typeof value === 'string' && !keys.has(value.toLowerCase())) keys.set(value.toLowerCase(), key)
const out = {}
for (const language of LANGUAGES) {
  const translated = messages(language)
  out[language] = Object.fromEntries(
    ourStrings().flatMap((text) => {
      const value = translated[keys.get(text.toLowerCase())]
      return typeof value === 'string' && !value.includes('{') ? [[text, value]] : []
    }),
  )
}
const commit = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD']).toString().trim()
writeFileSync('lib/i18n/agentsview.json', `${JSON.stringify(out, null, 1)}\n`)
writeFileSync(
  'lib/i18n/AGENTSVIEW_LICENSE',
  `Translations in agentsview.json are from AgentsView at ${commit}.\n\n${readFileSync(join(clone, 'LICENSE'), 'utf8')}`,
)
console.log(
  Object.entries(out)
    .map(([language, table]) => `${language} ${Object.keys(table).length}`)
    .join(', '),
)
