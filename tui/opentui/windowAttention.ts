export type WindowAttention = {
  versions: Partial<Record<'metadata' | 'transcript', string>>
  errorVersion: string | null
  unread: boolean
  error: boolean
}

export function observeWindowAttention(
  previous: WindowAttention | undefined,
  source: 'metadata' | 'transcript',
  version: string,
  errorVersion: string | null,
  focused: boolean,
): WindowAttention {
  const changed = previous?.versions[source] !== undefined && previous.versions[source] !== version
  const unread = !focused && Boolean(previous?.unread || changed)
  const nextErrorVersion = source === 'transcript' ? errorVersion : (previous?.errorVersion ?? null)
  const error = !focused && Boolean(previous?.error || (nextErrorVersion && nextErrorVersion !== previous?.errorVersion))
  if (previous && previous.versions[source] === version && previous.errorVersion === nextErrorVersion && previous.unread === unread && previous.error === error)
    return previous
  return { versions: { ...previous?.versions, [source]: version }, errorVersion: nextErrorVersion, unread, error }
}

export function readWindowAttention(previous: WindowAttention): WindowAttention {
  return previous.unread || previous.error ? { ...previous, unread: false, error: false } : previous
}

export function windowAttentionBadge(input: { unread?: boolean; error?: boolean; needsInput?: boolean }, compact = false): string | null {
  const badges = [
    input.needsInput ? (compact ? '?' : '? input') : null,
    input.error ? (compact ? '!' : '! error') : null,
    input.unread ? (compact ? '●' : '● unread') : null,
  ].filter(Boolean)
  return badges.length ? badges.join(' · ') : null
}

/** Walk layout order, wrapping once and preferring a different window. */
export function nextWindowNeedingAttention(order: string[], current: string | null, needsAttention: (key: string) => boolean): string | null {
  const start = order.indexOf(current ?? '')
  for (let step = 1; step <= order.length; step += 1) {
    const key = order[(start + step) % order.length]!
    if (needsAttention(key)) return key
  }
  return null
}

// A revision is needed to detect the next unread change, but only unread
// and error flags affect the window list, switcher and keyboard navigation.
export type WindowBadges = ReadonlyMap<string, Pick<WindowAttention, 'unread' | 'error'>>
export function windowBadgeSnapshot(attention: ReadonlyMap<string, WindowAttention>, previous: WindowBadges): WindowBadges {
  let count = 0
  for (const [key, mark] of attention) {
    if (!mark.unread && !mark.error) continue
    const old = previous.get(key)
    if (!old || old.unread !== mark.unread || old.error !== mark.error) return collectBadges(attention)
    count++
  }
  return count === previous.size ? previous : collectBadges(attention)
}

function collectBadges(attention: ReadonlyMap<string, WindowAttention>): WindowBadges {
  const next = new Map<string, Pick<WindowAttention, 'unread' | 'error'>>()
  for (const [key, { unread, error }] of attention) {
    if (unread || error) next.set(key, { unread, error })
  }
  return next
}
