/** Browser-safe Advisor contract. The service runs behind renderer adapters (lib/advisor/panel.ts). */
import type { AdvisorConfig } from '../advisor/config'
import type { AgentProvider } from '../types'

export type { AdvisorConfig } from '../advisor/config'
export { advisorSettingRows, type AdvisorSettingRow } from '../advisor/settingsModel'

/** `provider` is absent for a legacy session, which the host reads as Claude's. */
export type AdvisorSessionRef = { provider?: AgentProvider; sessionId: string }
export type AdvisorHistoryItem = {
  adviceId: string
  at: number
  advisor: string
  asking?: string
  trigger: string
  followUp: boolean
  ms: number
  sound: boolean
  outcome?: { adopted: boolean; validationPassed?: boolean }
}
export type AdvisorStats = {
  consultations: number
  sound: number
  adopted: number
  rejected: number
  /** Of the outcomes that recorded a validation result, how many passed, split by whether the advice was followed. */
  validated: { adopted: { passed: number; total: number }; rejected: { passed: number; total: number } }
}
export type AdvisorProposalItem = { id: string; at: number; setting: string; value: string; reason: string }
export type AdvisorSnapshot = {
  config: AdvisorConfig
  history: AdvisorHistoryItem[]
  stats: AdvisorStats
  remaining: number | null | undefined
  proposals: AdvisorProposalItem[]
}
export type AdvisorAskInput = { cwd: string; session: AdvisorSessionRef | null; question?: string }
export type AdvisorAnswer = { text: string; adviceId?: string; skipped?: boolean }

export type AdvisorService = {
  read(session: AdvisorSessionRef | null, signal?: AbortSignal): Promise<AdvisorSnapshot>
  configure(change: Record<string, unknown>): Promise<AdvisorConfig>
  ask(input: AdvisorAskInput, signal?: AbortSignal): Promise<AdvisorAnswer>
  /** Accepting applies the agent's suggested setting; dismissing discards it. Returns the settings after. */
  resolve(id: string, accept: boolean): Promise<AdvisorConfig>
}

export const advisorAge = (at: number, now = Date.now()): string => {
  const minutes = Math.max(0, Math.round((now - at) / 60_000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`
}
