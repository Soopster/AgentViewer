// The plugin services that only read and write files and databases. They run out of the app, with
// whatever they parse, cache and import: see docs/notes/plugin-architecture.md. A service that shares
// live state with a running turn stays in the app, and pluginBoundarySmoke lists it with its reason.
import type { ArchiveExportRequest } from '../../archive/exportTypes'
import type { ArchiveRequest } from '../../archive/types'
import type { PanelService } from '../../panels/types'

export const services = {
  archive: async () => {
    const [{ generateArchiveInsight, readArchiveReport }, { exportSession }, { scanArchive }] = await Promise.all([
      import('../../archive/service'),
      import('../../archive/export'),
      import('../../archive/scanner'),
    ])
    return {
      /** `stale`: the caller should start a scan. */
      async report(request: ArchiveRequest) {
        let stale = false
        return {
          document: await readArchiveReport(request, {
            scan: () => {
              stale = true
            },
          }),
          stale,
        }
      },
      insight: (request: ArchiveRequest) => generateArchiveInsight(request),
      exportSession: (request: ArchiveExportRequest) => exportSession(request),
      scan: async (full: boolean) => {
        await scanArchive({ full })
      },
    }
  },
  codeGraph: async () => ({
    ...(await import('../../codeGraph/service')).nativeCodeGraph,
    codeGraphStatus: (await import('../../codeGraph/index')).codeGraphStatus,
  }),
  compound: () => import('../../compound/service'),
  comprehension: () => import('../../comprehension/service'),
  corrections: async () => (await import('../../corrections/service')).nativeCorrections.service,
  instructionsManager: async () => (await import('../../instructions-manager/service')).nativeInstructionsManager,
  lineCost: () => import('../../lineCost/service'),
  mattSkills: () => import('../../mattSkills/service'),
  messaging: () => import('../../recentSessions'),
  panels: async () => {
    const [{ panelService }, semantic] = await Promise.all([import('../../panels'), import('../../panels/semanticSearch')])
    let asked = false
    semantic.setBuildStarter(() => {
      asked = true
    })
    return {
      read: (request: Parameters<PanelService['read']>[0]) => panelService.read(request),
      /** `build`: the caller should have the index built. */
      async act(request: Parameters<PanelService['act']>[0]) {
        const result = await panelService.act(request),
          build = asked
        asked = false
        return { result, build }
      },
      buildIndex: async () => {
        await semantic.buildIndex()
      },
    }
  },
  projectMemory: async () => (await import('../../project-memory/service')).nativeProjectMemory,
  provenance: () => import('../../provenance'),
  pstack: () => import('../../pstack/service'),
  review: () => import('../../review/service'),
  skillsManager: async () => (await import('../../skills-manager/service')).nativeSkillsManager,
  specKit: () => import('../../specKit/service'),
  timeMachine: () => import('../../timeMachine'),
}
export type PluginServices = { [K in keyof typeof services]: Awaited<ReturnType<(typeof services)[K]>> }
