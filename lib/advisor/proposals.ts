// Settings the agent may SUGGEST. A suggestion is a note for the person, never a change: it is applied only when they
// accept it in the Advisor panel. What an agent can suggest is deliberately narrow: nothing that widens what is sent
// to another model (conversation, changes, rules, redaction, whitelist), because the agent that asks for more
// disclosure is exactly the one a prompt injection would be steering.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { withFileLock } from '../fileLock'
import type { AdvisorConfig } from './config'

export const PROPOSAL_TTL_MS = 24 * 3_600_000
export const PROPOSAL_LIMIT = 5
export const PROPOSABLE_SETTINGS = ['advisor', 'maxCallsPerSession', 'planGate', 'failureGate', 'completionGate', 'loopGate'] as const
export type ProposableSetting = (typeof PROPOSABLE_SETTINGS)[number]
const PROVIDERS = ['claude', 'codex', 'pi', 'copilot'] as const

export type AdvisorProposal = { id: string; at: number; setting: ProposableSetting; value: string; reason: string; session?: string }

/** The config change a value means, or why it is not acceptable. */
export function proposalChange(setting: string, value: string): { change: Record<string, unknown> } | { error: string } {
  const v = value.trim().toLowerCase()
  if (setting === 'advisor')
    return v === 'auto'
      ? { change: { advisor: null } }
      : (PROVIDERS as readonly string[]).includes(v)
        ? { change: { advisor: { provider: v } } }
        : { error: `advisor must be auto, ${PROVIDERS.join(', ')}.` }
  if (setting === 'maxCallsPerSession') {
    if (v === 'unlimited') return { change: { maxCallsPerSession: null } }
    const n = Number(v)
    return Number.isInteger(n) && n >= 1 && n <= 50
      ? { change: { maxCallsPerSession: n } }
      : { error: 'maxCallsPerSession must be a whole number from 1 to 50, or unlimited.' }
  }
  if ((['planGate', 'failureGate', 'completionGate', 'loopGate'] as string[]).includes(setting))
    return v === 'on' || v === 'off' ? { change: { [setting]: v === 'on' } } : { error: `${setting} must be on or off.` }
  return { error: `${setting} cannot be proposed: ${PROPOSABLE_SETTINGS.join(', ')} can.` }
}

/** What the person is shown for a proposal: untrusted text, single line, clipped. */
export const cleanReason = (text: string): string =>
  text
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240)

const file = (directory: string) => path.join(directory, 'proposals.json')
async function read(directory: string): Promise<AdvisorProposal[]> {
  try {
    const raw = JSON.parse(await readFile(file(directory), 'utf8'))
    return Array.isArray(raw)
      ? raw.filter(
          (p): p is AdvisorProposal =>
            !!p &&
            typeof p.id === 'string' &&
            (PROPOSABLE_SETTINGS as readonly string[]).includes(p.setting) &&
            typeof p.value === 'string' &&
            typeof p.at === 'number',
        )
      : []
  } catch {
    return []
  }
}
async function write(directory: string, proposals: AdvisorProposal[]): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temp = `${file(directory)}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temp, JSON.stringify(proposals), { mode: 0o600 })
  await rename(temp, file(directory))
}

export async function listProposals(directory: string, now = Date.now()): Promise<AdvisorProposal[]> {
  return (await read(directory)).filter((p) => now - p.at <= PROPOSAL_TTL_MS)
}

/** Records a suggestion (the newest of each setting replaces the earlier). Returns what to tell the agent. */
export async function addProposal(
  directory: string,
  input: { setting: string; value: string; reason: string; session?: string },
  current: AdvisorConfig,
  now = Date.now(),
): Promise<string> {
  const parsed = proposalChange(input.setting, input.value)
  if ('error' in parsed) throw new Error(parsed.error)
  const reason = cleanReason(input.reason)
  if (!reason) throw new Error('Say why the setting should change.')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  return withFileLock(file(directory), async () => {
    const kept = (await listProposals(directory, now)).filter((p) => p.setting !== input.setting)
    const unchanged =
      JSON.stringify(Object.fromEntries(Object.keys(parsed.change).map((key) => [key, (current as Record<string, unknown>)[key]]))) ===
      JSON.stringify(parsed.change)
    if (unchanged) return `${input.setting} is already ${input.value}; nothing to suggest.`
    await write(
      directory,
      [
        {
          id: randomUUID().slice(0, 8),
          at: now,
          setting: input.setting as ProposableSetting,
          value: input.value.trim(),
          reason,
          ...(input.session ? { session: input.session } : {}),
        },
        ...kept,
      ].slice(0, PROPOSAL_LIMIT),
    )
    return 'Suggestion recorded. It changes nothing until the person accepts it in the Advisor panel; carry on without it.'
  })
}

/** Removes a proposal and returns it, so the caller can apply it on acceptance. Null when it is gone or expired. */
export async function takeProposal(directory: string, id: string, now = Date.now()): Promise<AdvisorProposal | null> {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  return withFileLock(file(directory), async () => {
    const all = await listProposals(directory, now)
    const found = all.find((p) => p.id === id) ?? null
    if (found)
      await write(
        directory,
        all.filter((p) => p.id !== id),
      )
    return found
  })
}
