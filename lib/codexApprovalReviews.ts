import type { GuardianApprovalReviewAction, ItemGuardianApprovalReviewCompletedNotification, ModelReroutedNotification } from './codex-schema/v2'
import type { CodexNotification } from './codexProtocol'
import { revealRuleText } from './claudeSessionPolicy'
import { postBrumbyAttention } from './brumbyAttention'

// Codex can answer approvals itself ("auto review"): a second model allows or refuses the action and the
// person is never asked. A refusal reaches the turn only as a failed step, so it is said here.

function reviewedAction(action: GuardianApprovalReviewAction): string {
  switch (action.type) {
    case 'command':
      return action.command
    case 'execve':
      return action.argv.length ? action.argv.join(' ') : action.program
    case 'writeStdin':
      return `input to a running command: ${action.stdin}`
    case 'applyPatch':
      return `edit ${action.files.join(', ')}`
    case 'networkAccess':
      return `network access to ${action.target || action.host}`
    case 'mcpToolCall':
      return `${action.server}: ${action.toolTitle ?? action.toolName}`
    case 'requestPermissions':
      return `more permissions${action.reason ? ` (${action.reason})` : ''}`
    default:
      return 'an action' // The schema is marked unstable, and a newer Codex may add a kind.
  }
}

/** What to tell the person about a finished review, or null when nothing was stopped. */
export function codexReviewNotice(params: ItemGuardianApprovalReviewCompletedNotification): { title: string; detail: string } | null {
  const { status, rationale, riskLevel } = params.review
  if (status !== 'denied' && status !== 'timedOut') return null
  // The action is the agent's own text: hidden characters are shown, not obeyed.
  const action = revealRuleText(reviewedAction(params.action)).slice(0, 400)
  return {
    title: status === 'denied' ? 'Codex’s reviewer refused an action' : 'Codex’s reviewer ran out of time on an action',
    detail: [action, riskLevel ? `Risk: ${riskLevel}` : '', rationale ? revealRuleText(rationale) : ''].filter(Boolean).join('\n'),
  }
}

/** Posts a note for a refused action or a turn moved to another model. Returns whether it did. */
export function reportCodexDecision(sessionId: string, notification: CodexNotification): boolean {
  if (notification.method === 'item/autoApprovalReview/completed') {
    const notice = codexReviewNotice(notification.params as ItemGuardianApprovalReviewCompletedNotification)
    if (!notice) return false
    postBrumbyAttention({ sessionId, provider: 'codex', ...notice })
    return true
  }
  if (notification.method === 'model/rerouted') {
    const { fromModel, toModel } = notification.params as ModelReroutedNotification
    postBrumbyAttention({
      sessionId,
      provider: 'codex',
      title: `Codex answered with ${toModel}`,
      detail: `This turn asked for ${fromModel}, and Codex moved it to ${toModel}.`,
    })
    return true
  }
  return false
}
