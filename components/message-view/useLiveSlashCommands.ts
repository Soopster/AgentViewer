import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react'
import { readWebReaderSection } from '@/lib/web/readerBootstrap'
import { sessionIdentityKey } from '@/lib/sessionIdentity'
import type { SlashCommandSuggestion } from '@/lib/slashCommands'
import type { Session } from '@/lib/types'

type Answer = { commands?: SlashCommandSuggestion[]; known?: boolean }

/**
 * The provider's own commands for the `/` menu. Asking Claude for them can start its CLI, so a
 * session that is only looked at gets the list its project already has. The returned function
 * brings that up to date, for someone who is about to use it, once `ready` has settled.
 */
export function useLiveSlashCommands(session: Session | null, setCommands: Dispatch<SetStateAction<SlashCommandSuggestion[]>>) {
  const key = session ? sessionIdentityKey(session) : null
  const sessionRef = useRef(session)
  sessionRef.current = session
  const keyRef = useRef(key)
  keyRef.current = key
  // The session whose whole list was asked for, and the one it has arrived for.
  const askedRef = useRef<string | null>(null)
  const wholeRef = useRef<string | null>(null)

  const read = useCallback(
    async (section: 'commands' | 'known-commands') => {
      const target = sessionRef.current
      const owner = keyRef.current
      if (!target) return false
      const response = await readWebReaderSection(target, section)
      const data = response.body as Answer | null
      if (keyRef.current !== owner || !response.ok || !Array.isArray(data?.commands)) return false
      if (data.known && wholeRef.current === owner) return false
      setCommands(
        data.commands.map((entry) => ({
          command: entry.command,
          description: entry.description ?? '',
          argumentHint: entry.argumentHint && entry.argumentHint.trim() ? entry.argumentHint.trim() : undefined,
          ...(entry.builtin ? { builtin: true } : {}),
        })),
      )
      if (!data.known) askedRef.current = wholeRef.current = owner
      return true
    },
    [setCommands],
  )

  useEffect(() => {
    askedRef.current = wholeRef.current = null
    if (!key) {
      setCommands([])
      return
    }
    void read('known-commands').catch(() => {
      /* asked again when the composer is used */
    })
  }, [key, session?.isPending, read, setCommands])

  return useCallback(
    (ready?: Promise<unknown>) => {
      const owner = keyRef.current
      if (!owner || askedRef.current === owner) return
      askedRef.current = owner
      void Promise.resolve(ready)
        .catch(() => {})
        .then(() => keyRef.current === owner && read('commands'))
        .catch(() => false)
        .then((done) => {
          if (!done && askedRef.current === owner) askedRef.current = null
        })
    },
    [read],
  )
}
