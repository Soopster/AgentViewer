// The card a transcript draws in place of the context block, for the TUI transcript worker, which
// holds no catalog. A copy of the manifest's declaration: a manifest may import only plugin types.
import type { PluginBlockSpec } from '../plugins/types'

export const SPEC_KIT_BLOCK: PluginBlockSpec = {
  kind: 'context',
  pattern: '<spec_kit_context stage="([a-z]{1,20})" feature="([^"]{0,100})"[^>]{0,100}>[\\s\\S]{0,6000}?</spec_kit_context>',
  title: 'Spec Kit · {1} {2}',
  tone: 'info',
}
