import assert from 'node:assert/strict'
import { testRender, act } from './testRender'
import { ComposerStatusStack } from './app/overlays/ComposerStatusStack'
import { DARK_THEME } from '../theme'

const acts = [
  { key: 'a', label: 'Bash', status: 'done' as const },
  { key: 'b', label: 'Read', status: 'done' as const },
  { key: 'c', label: 'Grep', status: 'done' as const },
  { key: 'd', label: 'Edit', status: 'running' as const },
]
async function frame(extra: Record<string, unknown>, list = acts) {
  const base: any = {
    presentationHidesComposer: false, liveStatus: null, visibleComposerSending: true, theme: DARK_THEME, width: 80,
    composerLiveReasoning: '', hideLiveReasoning: true, composerProvider: 'claude', tuiEffort: 'off', composerThinkingTokens: 0, codexThinking: false,
    liveReasoningPreviewLines: [], embeddedComposer: false, composerTurnStatusInBorder: false, dotStatus: true, hideLiveText: true,
    densityState: { bodyIndent: 2 }, composerSendStartedAt: null, composerWaitingStatusSeed: 0, composerWaitingSuffix: '',
    workingAnimation: 'static', composerWaitingOnUser: false, reattachedRunning: false, visibleAwaitingPersistedTurn: false,
    composerTargetSession: null, externalWriter: false, visibleLiveToolActivities: list, visibleRunningToolCount: list.filter(a => a.status === 'running').length,
    composerActivityVisible: true, liveSubagentText: {}, livePromptSuggestion: '', composerSendState: 'idle', composerStatusMessage: null,
    visibleComposerLiveText: '', visibleComposerError: null, liveAssistantTextCardVisible: false, liveAssistantPreviewLines: [], composerAccentColor: '#fff',
    ...extra,
  }
  const t = await testRender(<ComposerStatusStack {...base} />, { width: 80, height: 6 })
  await act(async () => { await t.renderOnce() })
  const out = t.captureCharFrame(); t.renderer.destroy(); return out
}
const row = (s: string) => s.split('\n').find(l => /Edit|running|Grep/.test(l)) ?? ''
assert.match(row(await frame({})), /tools +Bash ✓ +Read ✓ +Grep ✓ +Edit ●/)
assert.match(row(await frame({ toolsMarks: 'ascii', toolsSeparator: 'dots' })), /Bash \+ · Read \+ · Grep \+ · Edit \*/)
assert.match(row(await frame({ toolsMarks: 'none', toolsLabel: 'none' })), /^\s*●\s+Bash\s+Read\s+Grep\s+Edit\s*$/)
assert.match(row(await frame({ toolsCount: true })), /tools +1 running · 3 done/)
assert.match(row(await frame({ toolsLabel: 'running', runningToolsOnly: true })), /Running +Edit/)
console.log('live tools row ok')
