// Fails when a page's startup JavaScript or CSS outgrows its budget. Run after `next build`.
// Startup files are the ones named in a page's HTML, fetched before it can respond; anything behind
// a dynamic import is not counted. Next prints no sizes of its own under Turbopack.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { gzipSync } from 'node:zlib'

// Gzipped KB, about 5% over the sizes on 2026-12-28. Raise one only for growth you meant.
const BUDGETS = {
  '/': { js: 650, files: 30 },
  '/agents': { js: 195, files: 12 },
  '/analytics': { js: 310, files: 13 },
  '/pair': { js: 147, files: 10 },
  '/terminal': { js: 235, files: 15 },
}
const CSS_BUDGET = 57

const dist = resolve(process.argv[2] ?? '.next')
const app = join(dist, 'server/app')
if (!existsSync(join(dist, 'BUILD_ID')) || !existsSync(app)) {
  console.error(`No production build in ${dist}. Run \`npx next build\` first.`)
  process.exit(1)
}

const SUFFIX = 'page_client-reference-manifest.js'
const { rootMainFiles } = JSON.parse(readFileSync(join(dist, 'build-manifest.json'), 'utf8'))
const kb = (bytes) => bytes / 1024
const sizes = new Map()
const gzipSize = (file) => {
  if (!sizes.has(file)) sizes.set(file, gzipSync(readFileSync(join(dist, file))).length)
  return sizes.get(file)
}
const total = (files) => kb(files.reduce((sum, file) => sum + gzipSize(file), 0))

function startupFiles(manifestPath) {
  const context = {}
  context.globalThis = context
  runInNewContext(readFileSync(manifestPath, 'utf8'), context)
  const [manifest] = Object.values(context.__RSC_MANIFEST ?? {})
  const js = Object.values(manifest?.entryJSFiles ?? {}).flat()
  const css = Object.values(manifest?.entryCSSFiles ?? {})
    .flat()
    .map((entry) => entry.path)
  // An unreadable manifest must not pass as a small page.
  if (!js.length || !css.length || !rootMainFiles?.length) throw new Error(`No startup files listed in ${manifestPath}; has Next changed its manifest?`)
  return { js: [...new Set([...rootMainFiles, ...js])], css: [...new Set(css)] }
}

const failures = []
const pages = new Set()
for (const path of readdirSync(app, { recursive: true })
  .filter((path) => path.endsWith(SUFFIX))
  .sort()) {
  const route = '/' + relative(app, join(app, path, '..')).replaceAll('\\', '/')
  if (route.startsWith('/_')) continue // Next's own error pages
  pages.add(route)
  const { js, css } = startupFiles(join(app, path))
  const size = total(js),
    cssSize = total(css),
    budget = BUDGETS[route]
  console.log(
    `${route.padEnd(12)} JS ${size.toFixed(0)} / ${budget?.js ?? '?'} KB in ${js.length} / ${budget?.files ?? '?'} files, CSS ${cssSize.toFixed(0)} / ${CSS_BUDGET} KB`,
  )
  if (!budget) {
    failures.push(`${route} has no budget; add one to scripts/startupBudget.mjs`)
    continue
  }
  const largest = () =>
    js
      .toSorted((a, b) => gzipSize(b) - gzipSize(a))
      .slice(0, 5)
      .map((file) => `\n    ${kb(gzipSize(file)).toFixed(0)} KB ${file}`)
      .join('')
  if (size > budget.js) failures.push(`${route} loads ${size.toFixed(0)} KB of JavaScript at startup, over ${budget.js} KB. Largest:${largest()}`)
  if (js.length > budget.files) failures.push(`${route} loads ${js.length} scripts at startup, over ${budget.files}`)
  if (cssSize > CSS_BUDGET) failures.push(`${route} loads ${cssSize.toFixed(0)} KB of CSS at startup, over ${CSS_BUDGET} KB`)
}
for (const route of Object.keys(BUDGETS)) if (!pages.has(route)) failures.push(`${route} is budgeted but not in the build`)

if (failures.length) {
  console.error(`\n${failures.join('\n')}\n\nThe usual cause is a static import of something only one view needs: load it with dynamic() or import().`)
  process.exit(1)
}
