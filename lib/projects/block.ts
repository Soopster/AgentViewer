// The card a transcript draws in place of a project briefing, for the TUI transcript worker, which
// holds no catalog. A copy of the manifest's declaration: a manifest may import only plugin types.
import type { PluginBlockSpec } from '../plugins/types'

export const PROJECT_BLOCK: PluginBlockSpec = {
  kind: 'context',
  pattern: '<[a-z_]{4,14}_project role="([a-z]{1,20})" project="([^"]{0,80})">[\\s\\S]{0,60000}?</[a-z_]{4,14}_project>',
  title: 'Project {2} · {1} briefing',
  tone: 'info',
}
