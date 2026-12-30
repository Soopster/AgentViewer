import { manifest as pstack } from '../../plugins/pstack/manifest'
import { manifest as mattSkills } from '../../plugins/matt-skills/manifest'
import { manifest as specKit } from '../../plugins/spec-kit/manifest'
import { manifest as compoundEngineering } from '../../plugins/compound-engineering/manifest'
import { manifest as tips } from '../../plugins/tips/manifest'
import { manifest as composerStrip } from '../../plugins/composer-strip/manifest'
import { manifest as worktreeTasks } from '../../plugins/worktree-tasks/manifest'
import { manifest as viewStudio } from '../../plugins/view-studio/manifest'
import { manifest as themePicker } from '../../plugins/theme-picker/manifest'
import { manifest as themesClassic } from '../../plugins/themes-classic/manifest'
import { manifest as themesBrand } from '../../plugins/themes-brand/manifest'
import { manifest as themesMaterial } from '../../plugins/themes-material/manifest'
import { manifest as themesTerminal } from '../../plugins/themes-terminal/manifest'
import { manifest as themesWesAnderson } from '../../plugins/themes-wes-anderson/manifest'
import { manifest as instructionsManager } from '../../plugins/instructions-manager/manifest'
import { manifest as projectMemory } from '../../plugins/project-memory/manifest'
import { manifest as codeGraph } from '../../plugins/code-graph/manifest'
import { manifest as beads } from '../../plugins/beads/manifest'
import { manifest as projects } from '../../plugins/projects/manifest'
import { manifest as corrections } from '../../plugins/corrections/manifest'
import { manifest as workflowPacks } from '../../plugins/workflow-packs/manifest'
import { manifest as skillsManager } from '../../plugins/skills-manager/manifest'
import { manifest as adaptiveUi } from '../../plugins/adaptive-ui/manifest'
import { manifest as planReview } from '../../plugins/plan-review/manifest'
import { manifest as proof } from '../../plugins/proof/manifest'
import { manifest as modelRuns } from '../../plugins/model-runs/manifest'
import { manifest as secondOpinion } from '../../plugins/second-opinion/manifest'
import { manifest as advisor } from '../../plugins/advisor/manifest'
import { manifest as chestertonsFence } from '../../plugins/chestertons-fence/manifest'
import { manifest as focusMode } from '../../plugins/focus-mode/manifest'
import { manifest as openInIde } from '../../plugins/open-in-ide/manifest'
import { manifest as loadingScreen } from '../../plugins/loading-screen/manifest'
// The bundled feature plugins' manifests: metadata only, safe in Web clients,
// the TUI root and workers. Adding a plugin adds one line here and one line in
// each renderer's loader list (components/shell/pluginViews.ts,
// tui/opentui/shell/pluginViews.ts); no root, palette or window-kind union
// changes.
import { manifest as subagents } from '../../plugins/subagents/manifest'
import { manifest as better } from '../../plugins/better/manifest'
import { manifest as goals } from '../../plugins/goals/manifest'
import { manifest as composerTools } from '../../plugins/composer-tools/manifest'
import { manifest as analytics } from '../../plugins/analytics/manifest'
import { manifest as git } from '../../plugins/git/manifest'
import { manifest as files } from '../../plugins/files/manifest'
import { manifest as editor } from '../../plugins/editor/manifest'
import { manifest as messaging } from '../../plugins/messaging/manifest'
import { manifest as tasks } from '../../plugins/tasks/manifest'
import { manifest as bridges } from '../../plugins/bridges/manifest'
import { manifest as diagnostics } from '../../plugins/diagnostics/manifest'
import { manifest as terminal } from '../../plugins/terminal/manifest'
import { manifest as browser } from '../../plugins/browser/manifest'
import { manifest as pullRequests } from '../../plugins/pull-requests/manifest'
import { manifest as timeMachine } from '../../plugins/time-machine/manifest'
import { manifest as checkpoints } from '../../plugins/checkpoints/manifest'
import { manifest as fileHistory } from '../../plugins/file-history/manifest'
import { manifest as herdr } from '../../plugins/herdr/manifest'
import { manifest as coordination } from '../../plugins/coordination/manifest'
import { manifest as desk } from '../../plugins/desk/manifest'
import { manifest as sessionInsights } from '../../plugins/session-insights/manifest'
import { manifest as didYouKnow } from '../../plugins/did-you-know/manifest'
import { manifest as tabManager } from '../../plugins/tab-manager/manifest'
import { manifest as tamagotchi } from '../../plugins/tamagotchi/manifest'
import { manifest as sessionAlerts } from '../../plugins/session-alerts/manifest'
import { manifest as promptLibrary } from '../../plugins/prompt-library/manifest'
import { manifest as composerContext } from '../../plugins/composer-context/manifest'
import { manifest as recaps } from '../../plugins/recaps/manifest'
import { manifest as github } from '../../plugins/github/manifest'
import { manifest as dailySummary } from '../../plugins/daily-summary/manifest'
import { manifest as lineCost } from '../../plugins/line-cost/manifest'
import { manifest as sessionExport } from '../../plugins/session-export/manifest'
import { manifest as chatImport } from '../../plugins/chat-import/manifest'
import { manifest as sessionRecall } from '../../plugins/session-recall/manifest'
import { manifest as imageSearch } from '../../plugins/image-search/manifest'
import { manifest as archiveSync } from '../../plugins/archive-sync/manifest'
import { manifest as frictionIssues } from '../../plugins/friction-issues/manifest'
import { manifest as semanticSearch } from '../../plugins/semantic-search/manifest'
import { manifest as language } from '../../plugins/language/manifest'
import { manifest as about } from '../../plugins/about/manifest'
import { manifest as projectMap } from '../../plugins/project-map/manifest'
import { manifest as sessionFilter } from '../../plugins/session-filter/manifest'
import { manifest as sessionTrash } from '../../plugins/session-trash/manifest'
import { manifest as comprehension } from '../../plugins/comprehension/manifest'
import { manifest as agentBlame } from '../../plugins/agent-blame/manifest'
import { manifest as multiplayer } from '../../plugins/multiplayer/manifest'
import { manifest as whatsNew } from '../../plugins/whats-new/manifest'
import { manifest as featureGuide } from '../../plugins/feature-guide/manifest'
import { manifest as handoff } from '../../plugins/handoff/manifest'
import { manifest as bookmarks } from '../../plugins/bookmarks/manifest'
import { manifest as schedules } from '../../plugins/schedules/manifest'
import { manifest as chiefOfStaff } from '../../plugins/chief-of-staff/manifest'
import { manifest as skillPicker } from '../../plugins/skill-picker/manifest'
import { manifest as provenance } from '../../plugins/provenance/manifest'
import { manifest as remoteAccess } from '../../plugins/remote-access/manifest'
import { manifest as piActivity } from '../../plugins/pi-activity/manifest'
import { manifest as toasts } from '../../plugins/toasts/manifest'
import { manifest as dynamicIsland } from '../../plugins/dynamic-island/manifest'
import { manifest as omniBar } from '../../plugins/omni-bar/manifest'
import { manifest as runDashboard } from '../../plugins/run-dashboard/manifest'
import { manifest as modViews } from '../../plugins/mod-views/manifest'
import type { PluginCommandSpec, PluginManifest, PluginRenderer, PluginSurfaceSpec } from './types'
import { manifest as piInterview } from '../../plugins/pi-interview/manifest'
import { manifest as webResults } from '../../plugins/web-results/manifest'
import type { LocalPluginManifest } from './localManifest'

export const PLUGIN_MANIFESTS = [
  pstack,
  mattSkills,
  specKit,
  compoundEngineering,
  instructionsManager,
  beads,
  projects,
  projectMemory,
  codeGraph,
  corrections,
  workflowPacks,
  webResults,
  piInterview,
  skillsManager,
  adaptiveUi,
  planReview,
  proof,
  modelRuns,
  secondOpinion,
  advisor,
  chestertonsFence,
  focusMode,
  openInIde,
  loadingScreen,
  toasts,
  dynamicIsland,
  omniBar,
  analytics,
  git,
  files,
  editor,
  messaging,
  tasks,
  bridges,
  diagnostics,
  terminal,
  browser,
  subagents,
  pullRequests,
  timeMachine,
  checkpoints,
  fileHistory,
  coordination,
  herdr,
  desk,
  recaps,
  github,
  dailySummary,
  whatsNew,
  featureGuide,
  handoff,
  bookmarks,
  schedules,
  chiefOfStaff,
  skillPicker,
  provenance,
  lineCost,
  sessionExport,
  chatImport,
  sessionRecall,
  imageSearch,
  archiveSync,
  frictionIssues,
  semanticSearch,
  sessionTrash,
  projectMap,
  sessionFilter,
  language,
  about,
  comprehension,
  agentBlame,
  multiplayer,
  remoteAccess,
  piActivity,
  runDashboard,
  modViews,
  sessionInsights,
  didYouKnow,
  tabManager,
  sessionAlerts,
  tamagotchi,
  composerContext,
  promptLibrary,
  composerTools,
  better,
  goals,
  tips,
  composerStrip,
  themePicker,
  viewStudio,
  worktreeTasks,
  themesClassic,
  themesBrand,
  themesMaterial,
  themesTerminal,
  themesWesAnderson,
] as const satisfies readonly PluginManifest[]

type BundledManifest = (typeof PLUGIN_MANIFESTS)[number]
export type PluginId = BundledManifest['id']
export type PluginSurfaceId = BundledManifest['surfaces'][number]['id']
export type PluginCommandId = BundledManifest['commands'][number]['id']
type BundledSurface = BundledManifest['surfaces'][number]
/** Surfaces that may sit in the side panel: hosts treat these ids as side-panel kinds. */
export type PluginPanelSurfaceId = BundledSurface extends infer S
  ? S extends { readonly id: infer I; readonly placements: readonly (infer P)[] }
    ? 'panel' extends P
      ? I
      : never
    : never
  : never
/** Surfaces that are popover kinds only (overlay and window). */
export type PluginPopoverSurfaceId = Exclude<PluginSurfaceId, PluginPanelSurfaceId>
export type CheckedPanelSurfaceIds = PluginPanelSurfaceId

export type ResolvedPluginSurface = PluginSurfaceSpec & { readonly pluginId: PluginId; readonly stateVersion: number }
export type ResolvedPluginCommand = PluginCommandSpec & { readonly pluginId: PluginId }

const surfaces = new Map<string, ResolvedPluginSurface>()
const commands = new Map<string, ResolvedPluginCommand>()
const composerSlashNames = new Map<string, string>()
for (const manifest of PLUGIN_MANIFESTS as readonly PluginManifest[]) {
  for (const surface of manifest.surfaces) {
    if (surfaces.has(surface.id)) throw new Error(`Duplicate plugin surface id: ${surface.id}`)
    surfaces.set(surface.id, { ...surface, pluginId: manifest.id as PluginId, stateVersion: manifest.stateVersion })
  }
  for (const command of manifest.commands) {
    if (
      command.viewStudio &&
      (command.scope !== 'application' ||
        command.requires !== null ||
        !command.opens ||
        (command.placement ?? 'overlay') !== 'overlay' ||
        command.webReader ||
        command.webDashboard)
    ) {
      throw new Error(`View Studio command ${command.id} must open an application settings overlay`)
    }
    if (command.composerSlash) {
      const { name, description } = command.composerSlash
      if (!/^[a-z][a-z0-9-]*$/.test(name) || !description.trim() || !command.handler || command.requires !== 'session' || command.scope !== 'session')
        throw new Error(`Invalid plugin composer slash command: ${command.id}`)
      for (const renderer of command.renderers) {
        const key = `${renderer}:${name}`
        if (composerSlashNames.has(key)) throw new Error(`Duplicate plugin composer slash command: /${name} (${renderer})`)
        composerSlashNames.set(key, command.id)
      }
    }
    if (commands.has(command.id)) throw new Error(`Duplicate plugin command id: ${command.id}`)
    if (command.handler) {
      if (command.opens !== undefined || command.placement !== undefined || !command.handler.trim()) throw new Error(`Invalid plugin action: ${command.id}`)
    } else {
      if (!manifest.surfaces.some((surface) => surface.id === command.opens))
        throw new Error(`Plugin command ${command.id} opens an undeclared surface: ${command.opens}`)
      if (
        !manifest.surfaces
          .find((surface) => surface.id === command.opens)!
          .placements.includes(command.webDashboard ? 'window' : command.webReader ? 'panel' : (command.placement ?? 'overlay'))
      )
        throw new Error(`Plugin command ${command.id} opens ${command.opens} where it cannot be placed`)
    }
    if (
      command.webDashboard &&
      (!command.renderers.includes('web') ||
        command.scope !== 'application' ||
        command.requires !== null ||
        !manifest.dashboards?.some(
          (dashboard) => dashboard.id === command.webDashboard && dashboard.command === command.id && dashboard.surface === command.opens,
        ))
    )
      throw new Error(`Invalid plugin dashboard command: ${command.id}`)
    if (
      command.webReader &&
      (!command.renderers.includes('web') ||
        command.scope !== 'session' ||
        command.requires !== 'session' ||
        !manifest.reader?.some((spec) => spec.id === command.webReader && spec.surface === command.opens))
    )
      throw new Error(`Invalid reader command: ${command.id}`)
    commands.set(command.id, { ...command, pluginId: manifest.id as PluginId })
  }
}

export function isPluginSurfaceId(id: unknown): id is PluginSurfaceId {
  return typeof id === 'string' && surfaces.has(id)
}

export function isPluginPanelSurfaceId(id: string): id is PluginPanelSurfaceId {
  return surfaces.get(id)?.placements.includes('panel') ?? false
}

export function getPluginSurface(id: PluginSurfaceId): ResolvedPluginSurface {
  return surfaces.get(id)!
}

export function listPluginSurfaces(renderer: PluginRenderer): ResolvedPluginSurface[] {
  return [...surfaces.values()].filter((surface) =>
    allPluginManifests()
      .find((m) => m.id === surface.pluginId)
      ?.renderers.includes(renderer as never),
  )
}

export function getPluginCommand(id: string): ResolvedPluginCommand | undefined {
  return commands.get(id)
}

export function listPluginCommands(renderer: PluginRenderer): ResolvedPluginCommand[] {
  return [...commands.values()].filter((command) => command.renderers.includes(renderer))
}

// ── Local plugins ─────────────────────────────────────────────────────────
// Mods from the user's config directory join the catalog at runtime: the TUI
// registers them before its root loads, the Web after asking its daemon. A mod
// contributes commands, behavior and surfaces (its views, each opened by its
// own command), resolved by the same lookups as a built-in's. The typed
// bundled unions above stay bundled-only; a local id is a plain string.
let localManifests: readonly LocalPluginManifest[] = []
let localVersion = 0
const localListeners = new Set<() => void>()

/** Replace the registered local plugins. A manifest naming a bundled id, a taken command or surface id, or a command that opens another plugin's surface is skipped. */
export function registerLocalPluginManifests(manifests: readonly LocalPluginManifest[]): void {
  for (const manifest of localManifests) {
    for (const command of manifest.commands) {
      commands.delete(command.id)
      for (const [key, id] of composerSlashNames) if (id === command.id) composerSlashNames.delete(key)
    }
    for (const surface of manifest.surfaces) surfaces.delete(surface.id)
  }
  const accepted: LocalPluginManifest[] = []
  const ids = new Set(PLUGIN_MANIFESTS.map((manifest) => manifest.id as string))
  for (const manifest of manifests) {
    const own = new Set(manifest.surfaces.map((surface) => surface.id))
    const slashKeys = new Set<string>()
    const validSlash = manifest.commands.every((command) => {
      if (!command.composerSlash) return true
      const { name, description } = command.composerSlash
      if (!/^[a-z][a-z0-9-]*$/.test(name) || !description.trim() || !command.handler || command.scope !== 'session' || command.requires !== 'session')
        return false
      for (const renderer of command.renderers) {
        const key = `${renderer}:${name}`
        if (composerSlashNames.has(key) || slashKeys.has(key)) return false
        slashKeys.add(key)
      }
      return true
    })
    if (
      !validSlash ||
      ids.has(manifest.id) ||
      manifest.surfaces.some((surface) => surfaces.has(surface.id)) ||
      manifest.commands.some((command) => commands.has(command.id) || (command.handler ? command.opens !== undefined : !own.has(command.opens as string)))
    )
      continue
    ids.add(manifest.id)
    for (const command of manifest.commands)
      if (command.composerSlash) for (const renderer of command.renderers) composerSlashNames.set(`${renderer}:${command.composerSlash.name}`, command.id)
    accepted.push(manifest)
    for (const surface of manifest.surfaces)
      surfaces.set(surface.id, { ...surface, pluginId: manifest.id as PluginId, stateVersion: manifest.stateVersion } as ResolvedPluginSurface)
    for (const command of manifest.commands) commands.set(command.id, { ...command, pluginId: manifest.id as PluginId })
  }
  localManifests = accepted
  localVersion += 1
  for (const listener of [...localListeners]) listener()
}

export function listLocalPluginManifests(): readonly LocalPluginManifest[] {
  return localManifests
}
/** Bundled and local manifests: what plugin managers list and command hosts load. */
export function allPluginManifests(): readonly PluginManifest[] {
  return [...(PLUGIN_MANIFESTS as readonly PluginManifest[]), ...localManifests]
}
export function localPluginsVersion(): number {
  return localVersion
}
export function subscribeLocalPlugins(listener: () => void): () => void {
  localListeners.add(listener)
  return () => {
    localListeners.delete(listener)
  }
}
