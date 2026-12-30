import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ruleHealth, type CorrectionOperation, type CorrectionRule, type CorrectionsService, type CorrectionsSnapshot } from '../../lib/corrections/types'
type ScopedState = <T>(name: string, initial: T) => [T, (value: T | ((previous: T) => T)) => void]

/** Actions that cannot be taken back go through two presses: the first arms, the second runs. */
export type ArmedAction = 'delete' | 'promote' | 'mine'

export function useCorrectionsView(service: CorrectionsService, cwd: string, scoped: ScopedState) {
  const owner = useMemo(() => ({ alive: true }), [service, cwd])
  const [captured, setCaptured] = useState<{ owner: object; value: CorrectionsSnapshot } | null>(null)
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('')
  const [armed, setArmed] = useState<{ action: ArmedAction; id: string } | null>(null)
  const [selected, setSelected] = scoped<string | null>('selected', null)
  const lock = useRef(false)
  const snapshot = captured?.owner === owner ? captured.value : null
  const rules = snapshot?.rules ?? []
  const rule = rules.find((item) => item.id === selected) ?? rules[0] ?? null
  useEffect(() => {
    owner.alive = true
    return () => {
      owner.alive = false
    }
  }, [owner])
  useEffect(() => {
    if (rule && selected !== rule.id) setSelected(rule.id)
  }, [rule, selected, setSelected])
  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const value = await service.read(cwd, signal)
        if (owner.alive && !signal?.aborted) setCaptured({ owner, value })
      } catch (error) {
        if (owner.alive && !signal?.aborted) setNotice(error instanceof Error ? error.message : String(error))
      }
    },
    [service, cwd, owner],
  )
  useEffect(() => {
    const controller = new AbortController()
    void refresh(controller.signal)
    return () => controller.abort()
  }, [refresh])
  const run = async (work: () => Promise<CorrectionsSnapshot>, done: string) => {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    setNotice('')
    setArmed(null)
    try {
      const value = await work()
      if (owner.alive) {
        setCaptured({ owner, value })
        setNotice(done)
      }
      return true
    } catch (error) {
      if (owner.alive) setNotice(error instanceof Error ? error.message : String(error))
      return false
    } finally {
      lock.current = false
      if (owner.alive) setBusy(false)
    }
  }
  // The list re-sorts by health after a change, so the rule acted on is pinned as the selection: the next key must act on it, not on whatever moved into the first row.
  const mutate = (operation: CorrectionOperation, done: string) => {
    if (operation.type !== 'delete') setSelected(operation.id)
    return run(() => service.mutate(cwd, operation), done)
  }
  /** First press arms and says what the second will do; the second runs it. Any other action disarms. */
  const twoPress = (action: ArmedAction, target: CorrectionRule | null, go: () => Promise<boolean>) => {
    const id = target?.id ?? '*'
    if (armed?.action === action && armed.id === id) return go()
    setArmed({ action, id })
    setNotice(
      action === 'delete'
        ? 'Press again to delete this rule.'
        : action === 'promote'
          ? "Press again to write this rule into the project's CLAUDE.md / AGENTS.md."
          : `Press again to examine ${snapshot?.pending ?? 0} waiting corrections with a model (this spends usage).`,
    )
    return Promise.resolve(false)
  }
  const select = (id: string) => {
    setSelected(id)
    setArmed(null)
  }
  return {
    snapshot,
    rules,
    rule,
    busy,
    notice,
    armed,
    refresh,
    select,
    health: (item: CorrectionRule) => ruleHealth(item),
    accept: () =>
      rule ? mutate({ type: 'accept', id: rule.id, expectedVersion: rule.version }, 'Rule is active: agents will be shown it.') : Promise.resolve(false),
    mute: () =>
      rule
        ? mutate(
            { type: 'mute', id: rule.id, expectedVersion: rule.version, muted: rule.status !== 'muted' },
            rule.status === 'muted' ? 'Rule unmuted.' : 'Rule muted: no agent will be shown it.',
          )
        : Promise.resolve(false),
    edit: (text: string) =>
      rule ? mutate({ type: 'edit', id: rule.id, expectedVersion: rule.version, text }, 'Rule saved as yours.') : Promise.resolve(false),
    toggleScope: () =>
      rule
        ? mutate(
            { type: 'edit', id: rule.id, expectedVersion: rule.version, text: rule.text, scope: rule.scope === 'global' ? 'repo' : 'global' },
            'Scope changed.',
          )
        : Promise.resolve(false),
    remove: () =>
      twoPress('delete', rule, () => (rule ? mutate({ type: 'delete', id: rule.id, expectedVersion: rule.version }, 'Rule deleted.') : Promise.resolve(false))),
    promote: () =>
      twoPress('promote', rule, () =>
        rule ? mutate({ type: 'promote', id: rule.id, expectedVersion: rule.version }, 'Rule written into the project instructions.') : Promise.resolve(false),
      ),
    mine: () => twoPress('mine', null, () => run(() => service.mine(cwd), 'Corrections examined.')),
    disarm: () => {
      if (armed) {
        setArmed(null)
        setNotice('')
      }
    },
  }
}
export type CorrectionsViewState = ReturnType<typeof useCorrectionsView>

export const HEALTH_HINT: Record<string, string> = {
  proposed: 'Seen in one session. Accept it to show it to agents, or wait for a second session to say the same thing.',
  active: 'Shown to agents when a request touches what it is about.',
  holding: 'Active, and no one has had to make this correction again for 30 days.',
  'not-working': 'Agents were shown this rule and still had to be corrected. Promote it into the project instructions, or reword it.',
  muted: 'Muted: no agent is shown it.',
  promoted: 'Written into the project instructions; no longer injected.',
}
