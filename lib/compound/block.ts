// The card a transcript draws in place of the context block, for the TUI transcript worker, which
// holds no catalog. A copy of the manifest's declaration: a manifest may import only plugin types.
import type { PluginBlockSpec } from '../plugins/types'

export const COMPOUND_BLOCK: PluginBlockSpec = {
  kind: 'context',
  pattern: '<compound_context skill="([a-z0-9-]{1,40})"[^>]{0,100}>[\\s\\S]{0,6000}?</compound_context>',
  title: 'Compound Engineering · {1}',
  tone: 'info',
}
