// Import boundaries for feature plugins, checked on source rather than at
// runtime so a violation fails before anyone loads the code:
//   - a manifest imports only the plugin contract (it is evaluated at boot by
//     both roots and the Web client bundle);
//   - a plugin never imports an app root, another plugin's internals, a
//     provider runtime/SDK, or the session backend;
//   - a TUI view reaches the host only through tui/opentui/shell/sdk.ts, and a
//     Web view only through components/shell/;
//   - the roots never import a plugin's view module directly (only the
//     renderer's lazy loader list may), so a plugin cannot become eager again.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx|mjs)$/.test(name) ? [full] : []
  })
const importsOf = (file: string): string[] => {
  const source = readFileSync(file, 'utf8')
  // `import x from 'y'`, `export … from 'y'`, a bare `import 'y'`, and `import('y')`.
  return [
    ...source.matchAll(
      /(?:^|\n)\s*(?:import|export)\s(?:[\w$*,\s]|\{[^}]*\})*?from\s+['"]([^'"]+)['"]|(?:^|\n)\s*import\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g,
    ),
  ].map((match) => match[1] ?? match[2] ?? match[3]!)
}
const resolve = (from: string, specifier: string): string =>
  specifier.startsWith('@/') ? path.join(root, specifier.slice(2)) : specifier.startsWith('.') ? path.resolve(path.dirname(from), specifier) : specifier
const rel = (file: string) => path.relative(root, file)
const violations: string[] = []
const deny = (file: string, specifier: string, why: string) => violations.push(`${rel(file)} imports ${specifier}: ${why}`)

const pluginsDir = path.join(root, 'plugins')
for (const file of walk(pluginsDir)) {
  const plugin = rel(file).split(path.sep)[1]!
  const isManifest = path.basename(file) === 'manifest.ts'
  const layer = rel(file).split(path.sep)[2]
  for (const specifier of importsOf(file)) {
    const target = resolve(file, specifier)
    const targetRel = path.isAbsolute(target) ? rel(target) : target
    if (isManifest) {
      if (!targetRel.startsWith('lib/plugins/types')) deny(file, specifier, 'a manifest imports only lib/plugins/types')
      continue
    }
    if (/^(app|tui\/opentui\/App|components\/MessageView|components\/CommandPalette|tui\/App)/.test(targetRel))
      deny(file, specifier, 'plugins never import an app root')
    if (targetRel.startsWith('plugins/') && targetRel.split('/')[1] !== plugin && !targetRel.endsWith('/manifest'))
      deny(file, specifier, "another plugin's internals")
    if (
      /^lib\/(sessionBackend|extensions\/providers\/[^/]+\/(runtime|server))|^@anthropic-ai|^@openai|^@(github|microsoft)\/copilot-sdk|^@opencode|^@earendil-works|^@agentclientprotocol/.test(
        targetRel,
      )
    )
      deny(file, specifier, 'plugins use host services, never provider runtimes or SDKs')
    if (layer === 'tui' && targetRel.startsWith('tui/opentui/') && !targetRel.startsWith('tui/opentui/shell/sdk'))
      deny(file, specifier, 'TUI views reach the host through tui/opentui/shell/sdk')
    if (layer === 'web' && targetRel.startsWith('components/') && !targetRel.startsWith('components/shell/') && !targetRel.startsWith('components/ui/'))
      deny(file, specifier, 'Web views reach the host through components/shell or components/ui')
    if (layer === 'web' && targetRel.startsWith('tui/')) deny(file, specifier, 'a Web view imports TUI code')
    if (layer === 'tui' && targetRel.startsWith('components/')) deny(file, specifier, 'a TUI view imports Web components')
  }
}

// Roots and everything else outside the plugin and its loader lists must not
// import a plugin's view module: that is what keeps every plugin lazy.
const loaderLists = new Set([
  'tui/opentui/shell/pluginViews.ts',
  'components/shell/pluginViews.ts',
  'lib/plugins/serverBehaviors.ts',
  'lib/plugins/barItemLoaders.ts',
  'lib/plugins/stripItemLoaders.ts',
  'components/shell/applicationPlugins.ts',
  'tui/opentui/shell/applicationPlugins.ts',
  'components/shell/pluginCommands.ts',
  'tui/opentui/shell/pluginCommands.ts',
  'components/shell/composerPlugins.ts',
  'tui/opentui/shell/composerPlugins.ts',
  'components/shell/widgetPlugins.ts',
  'tui/opentui/shell/widgetPlugins.ts',
  'tui/opentui/shell/startupPlugins.ts',
])
for (const dir of ['app', 'components', 'tui', 'lib', 'bin']) {
  for (const file of walk(path.join(root, dir))) {
    // Test harnesses (smokes, perf runs, `_` scratch harnesses) may load a view directly.
    if (loaderLists.has(rel(file)) || /(Smoke|Perf)\.tsx?$/.test(file) || path.basename(file).startsWith('_')) continue
    for (const specifier of importsOf(file)) {
      const target = resolve(file, specifier)
      if (!path.isAbsolute(target)) continue
      const targetRel = rel(target)
      // The bundled mod registry loads its metadata at boot and its server module on demand.
      if (rel(file) === 'lib/plugins/localPlugins.ts' && /^plugins\/compact-memory-transcript\/(plugin\.json|server\.mjs)$/.test(targetRel)) continue
      // The Web editor's route loads its own plugin's server code, on the first request.
      if (rel(file) === 'app/api/editor/lsp/route.ts' && targetRel === 'plugins/editor/server/lspHost') continue
      if (targetRel.startsWith('plugins/') && !/\/manifest(\.ts)?$/.test(targetRel))
        deny(file, specifier, 'only a renderer loader list may import a plugin view; import its manifest via lib/plugins/catalog')
    }
  }
}

// Rendering, which no screen shows. A host that mounts a plugin's component does it through `steady`, or the view is
// rendered whole every time anything else in the app changes. A plugin reads on a timer with `usePolledRead`, which
// stops while the view is hidden and renders only a different answer, and takes one part of the app with `useAppValue`.
const PLUGIN_COMPONENT_SOURCES = /\b(usePluginWidgets|tuiPluginViews|webPluginViews|ComposerAccessoryBoundary)\b/
const MOUNTS_PLUGIN_COMPONENT = /<(View|Widget|Component)\b|createElement\((View|Widget)\b/
let hosts = 0
for (const dir of ['components/shell', 'tui/opentui/shell', 'lib/plugins']) {
  for (const file of walk(path.join(root, dir))) {
    const source = readFileSync(file, 'utf8')
    if (!file.endsWith('.tsx') || /Smoke\.tsx$/.test(file) || !PLUGIN_COMPONENT_SOURCES.test(source)) continue
    if (/\bsteady\w*\(/.test(source)) hosts++
    else if (MOUNTS_PLUGIN_COMPONENT.test(source)) violations.push(`${rel(file)} mounts a plugin component without steady(): lib/plugins/steady.ts`)
  }
}
assert(hosts >= 6, `only ${hosts} plugin hosts were recognised; did one move?`)
// Written before the hook existed. Take a file off when it moves to `usePolledRead`; never add one for a read.
// A timeout that starts a read again is the same thing: two composer strips had one, and kept the plugin process alive.
const RESCHEDULES = /setTimeout\((?:async )?(?:\(\) => \{?\s*(?:timer = undefined;?\s*)?(?:void |await )?)?(?:read|refresh|reload|load|poll|tick)\b/
const OWN_TIMERS = new Set([
  'tasks/web/TaskRail.tsx',
  'browser/tui/BrowserSurfaceView.tsx',
  'browser/web/InteractivePreview.tsx',
  'coordination/web/CoordinatorConversation.tsx',
  'diagnostics/tui/DiagnosticsView.tsx',
  'diagnostics/web/useDiagnostics.ts',
  'model-runs/useRuns.ts',
  'adaptive-ui/useAdaptiveView.ts',
  'beads/useBeadsView.ts',
  'better/useBetterPrompt.ts',
  'chief-of-staff/tui/index.tsx',
  'coordination/tui/CoordinationPopover.tsx',
  'desk/tui/DeskView.tsx',
  'editor/tui/EditorPopover.tsx',
  'files/tui/FileViewerPopover.tsx',
  'focus-mode/store.ts',
  'focus-mode/tui/index.tsx',
  'git/tui/GitPopover.tsx',
  'github/tui/GitHubPopover.tsx',
  'goals/tui/useGoalState.ts',
  'herdr/useHerdr.ts',
  'projects/useProjects.ts',
  'remote-access/web/RemoteAccessPopover.tsx',
  'second-opinion/useSecondOpinionView.ts',
  'tamagotchi/sprite.ts',
  'tasks/tui/TaskPanelPopover.tsx',
  'toasts/web/index.tsx',
])
for (const file of walk(pluginsDir)) {
  const name = path.relative(pluginsDir, file),
    source = readFileSync(file, 'utf8')
  if (/\/vendor\//.test(name) || /Smoke\.tsx?$/.test(name)) continue
  // A module without React has no render to waste: a bar item, a store.
  if (/from ['"]react['"]/.test(source)) {
    const own = /\bsetInterval\(/.test(source) || RESCHEDULES.test(source)
    if (own && !OWN_TIMERS.has(name))
      violations.push(
        `plugins/${name} polls with a timer of its own: use usePolledRead (a view the person opened) or useBackgroundRead (one that is always there)`,
      )
    if (!own && OWN_TIMERS.has(name)) violations.push(`plugins/${name} has no timer of its own any more: take it off OWN_TIMERS`)
  }
  if (/modAppStore\.subscribe,\s*modAppStore\.getSnapshot/.test(source))
    violations.push(`plugins/${name} subscribes to the whole app snapshot: use useAppValue (lib/plugins/useAppValue.ts)`)
}

// The workspace root renders the whole app, so what it holds as React state is what every part of the screen pays for.
// A value one component draws is a cell (tui/opentui/cell.ts). Lower this as state moves out; raise it only for
// something the root itself lays out from.
const ROOT_STATE_LIMIT = 130
// Without white space, so that how the code is wrapped does not count.
const SECTION_CHARACTER_LIMIT = 72_000
{
  const app = path.join(root, 'tui/opentui/app')
  const sources = ['state', 'slices', 'effects', 'workspace'].flatMap((folder) => [...walk(path.join(app, folder))]).map((file) => readFileSync(file, 'utf8'))
  const file = readFileSync(path.join(root, 'tui/opentui/App.tsx'), 'utf8')
  const workspace = file.slice(file.indexOf('function OpenTuiWorkspace('))
  sources.push(workspace)
  const held = sources.reduce((count, source) => count + (source.match(/const \[\w+(?:, *\w+)?\] = use\w+/g)?.length ?? 0), 0)
  if (held > ROOT_STATE_LIMIT)
    violations.push(
      `the workspace root holds ${held} state values, over its ${ROOT_STATE_LIMIT}: keep what one component draws in a cell (useCell, tui/opentui/cell.ts)`,
    )
  // The root is a list of sections (tui/opentui/app/workspace/); anything it declares itself belongs in one of them.
  for (const line of workspace.slice(workspace.indexOf('{\n') + 2, workspace.indexOf('\n}\n')).split(/\n(?=  \S)(?!  \})/)) {
    if (!/^  (const later = \{\} as Later|const \w+ = use\w+\(\{[\w,\s]+\}\)|return useWorkspaceLayout\(\{[\w,\s]+\}\))$/.test(line))
      violations.push(`OpenTuiWorkspace does more than call its sections: ${line.trim().slice(0, 80)}`)
  }
  for (const section of walk(path.join(app, 'workspace'))) {
    const characters = readFileSync(section, 'utf8').replace(/\s/g, '').length
    if (characters > SECTION_CHARACTER_LIMIT)
      violations.push(`${rel(section)} holds ${characters} characters, over ${SECTION_CHARACTER_LIMIT}: split it by what it owns`)
  }
}

// A <span> in a <text> mounts two fibers and a text node to say what colour a run is; <SpanText> mounts none.
for (const file of [...walk(path.join(root, 'tui/opentui')), ...walk(pluginsDir)]) {
  if (/Smoke\.tsx?$/.test(file) || /\/(web|vendor)\//.test(file) || path.basename(file) === 'SpanText.tsx') continue
  const source = readFileSync(file, 'utf8')
  // A transition starts over whenever another update lands while it renders: during a busy turn it showed 6s late.
  if (/\bstartTransition\(|\buseTransition\(/.test(source)) violations.push(`${rel(file)} uses a transition: updates made together already commit together`)
  for (const [text] of source.matchAll(/<text(?=[\s>])[^]*?(?:<\/text>|\/>)/g)) {
    if (/<span[\s>]|renderInlineTextSegments\(/.test(text))
      violations.push(`${rel(file)} puts spans in <text>: use <SpanText> (tui/opentui/SpanText.tsx): ${text.slice(0, 60)}`)
  }
}

// Memory. What a plugin loads, parses and caches is not the app's (docs/notes/plugin-architecture.md): its data comes from
// `pluginService`, and its workers from `startWorker`. Take a file off a list when it moves; add one only for the reason given.
const STARTS_THREADS = new Set([
  'tui/opentui/workerProcess.ts',
  'tui/opentui/transcriptWorkerProcess.ts',
  'tui/opentui/selfTest.ts',
  'lib/plugins/services/web.ts',
  'lib/sqliteWorkerClient.ts',
])
for (const dir of ['app', 'lib', 'tui', 'plugins']) {
  for (const file of walk(path.join(root, dir))) {
    // Browser code: a Web Worker there is not the server's.
    if (/(Smoke|Perf|Probe)\.tsx?$|\/(web|vendor)\//.test(file) || STARTS_THREADS.has(rel(file))) continue
    if (/\bnew Worker\(/.test(readFileSync(file, 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '')))
      violations.push(`${rel(file)} starts a thread, whose heap counts as the app's: use startWorker (tui/opentui/workerProcess.ts)`)
  }
}
/** The services that stay with the app, because each shares live state with a turn, a run or a timer in it. */
const LIVE_SERVICES: Record<string, string> = {
  'adaptiveUi/runtime': 'shapes seen by the behaviour host',
  'advisor/panel': 'gates and answers under way',
  'beads/service': 'starts turns and runs',
  'chiefOfStaff/service': 'starts a coordinator run',
  'conversations/service': 'hands a live conversation over',
  'focus/service': 'holds notifications back',
  'ide/service': 'opens an editor on this screen',
  'modelRuns/service': 'runs under way',
  'plan-review/service': 'sends turns',
  'projects/native': 'follows its turns',
  'proof/service': 'checks under way',
  'schedules/service': 'the lease that fires them',
  'schedules/engine': 'the lease that fires them',
  'secondOpinion/service': 'reviews under way',
}
const HOSTED = [...readFileSync(path.join(root, 'lib/plugins/services/table.ts'), 'utf8').matchAll(/import\('\.\.\/\.\.\/([^']+)'\)/g)].map(
  (match) => `lib/${match[1]}`,
)
assert(HOSTED.length >= 14, 'the table of plugin services was not read')
const usedLive = new Set<string>()
for (const file of [...walk(path.join(root, 'tui/opentui/shell')), ...walk(path.join(root, 'app/api'))]) {
  if (/(Smoke|Perf)\.tsx?$/.test(file)) continue
  const source = readFileSync(file, 'utf8')
  for (const specifier of importsOf(file)) {
    const target = resolve(file, specifier)
    const targetRel = path.isAbsolute(target) ? rel(target) : target
    if (HOSTED.includes(targetRel) && !new RegExp(`import type [^'"]*['"]${specifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(source))
      deny(file, specifier, "ask pluginService for it, or its data and imports become the app's")
    const live = /^lib\/(.+\/(?:service|native|runtime|engine|panel))$/.exec(targetRel)?.[1]
    if (live && live in LIVE_SERVICES) usedLive.add(live)
    // lib/tui/service is the app's own.
    else if (live && live !== 'tui/service' && !HOSTED.includes(targetRel) && file.includes('/shell/'))
      deny(file, specifier, 'a plugin service belongs in lib/plugins/services/table.ts, or in LIVE_SERVICES with its reason')
  }
}
for (const name of Object.keys(LIVE_SERVICES))
  if (!usedLive.has(name)) violations.push(`lib/${name} is not used by a shell any more: take it off LIVE_SERVICES`)

assert.deepEqual(violations, [], `plugin boundaries:\n${violations.join('\n')}`)
console.log(`plugin boundaries: PASS (${walk(pluginsDir).length} plugin files)`)
