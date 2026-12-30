import { useEffect, useState } from 'react'
import type { Recovery } from '../../../lib/turnRecovery'
import type { Session } from '../../../lib/types'

export async function readRemote(base: string, dismiss?: string): Promise<Recovery[]> {
  const response = await fetch(base + '/api/turn-recovery', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ dismiss }),
  })
  if (!response.ok) throw new Error('Could not load interrupted turns')
  return response.json()
}

export function useRecovery(load: (dismiss?: string) => Promise<Recovery[]>, selected?: Session | null) {
  const [rows, setRows] = useState<Recovery[]>([])
  const [index, setIndex] = useState(0)
  const [error, setError] = useState('Loading…')
  const [confirm, setConfirm] = useState('')
  function refresh(id?: string) {
    setConfirm('')
    load(id)
      .then((items) => {
        setRows(items)
        setIndex(0)
        setError(items.length ? '' : 'No interrupted turns')
      })
      .catch((e) => setError(String(e)))
  }
  useEffect(() => {
    refresh()
  }, [])
  const row = rows[index]
  const same =
    row &&
    selected &&
    row.sessionId === selected.sessionId &&
    row.provider === selected.provider &&
    (row.providerInstanceId || row.provider) === (selected.providerInstanceId || selected.provider)
  return {
    row,
    rows,
    index,
    same,
    error,
    refresh,
    select: (i: number) => {
      setIndex(i)
      setConfirm('')
    },
    dismiss: () => (confirm === row.id ? refresh(row.id) : setConfirm(row.id)),
    label: confirm ? 'Confirm dismissal' : 'Dismiss',
    title: row && [row.providerInstanceId || row.provider, row.sessionId, new Date(row.startedAt).toLocaleString()].join(' · '),
    warning:
      row &&
      [
        row.accepted ? 'Accepted by provider.' : 'Acceptance unknown.',
        'Check for completed work before sending.',
        row.truncated ? 'Prompt truncated.' : '',
        row.attachments ? 'Reattach files and images.' : '',
      ]
        .filter(Boolean)
        .join(' '),
  }
}
