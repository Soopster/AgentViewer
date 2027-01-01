import { TRANSCRIPT_VIEWS, TRANSCRIPT_VIEW_DISPLAY_NAMES, builtinViewSpec, customViewSpec, type ViewSpec } from '../viewSpec'
import type { TuiCustomViewState } from '../../lib/tuiState'
import { clean } from './nativeChatTranscript'

export type ChatView = { id: string; name: string; spec?: ViewSpec }
export function chatViews(state?: TuiCustomViewState): ChatView[] {
  return [
    { id: 'native', name: 'Native' },
    ...TRANSCRIPT_VIEWS.map((id) => ({ id, name: TRANSCRIPT_VIEW_DISPLAY_NAMES[id], spec: builtinViewSpec(id, state?.builtins) })),
    ...(state?.views ?? []).map((view) => ({ id: view.id, name: clean(view.name).replace(/\s+/g, ' '), spec: customViewSpec(view) })),
  ]
}
