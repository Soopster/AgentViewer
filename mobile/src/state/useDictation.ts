import { useCallback, useEffect, useRef, useState } from 'react'
import type { Client } from '../api/client'
import { phone } from './phone'
import { settings } from './settings'

export type Dictation = 'idle' | 'listening' | 'transcribing'

/** `onText` gets everything heard so far. `onDone` is told a problem, or null when there was none. */
export function useDictation(client: Client, onText: (text: string) => void, onDone: (problem: string | null) => void) {
  const [state, setState] = useState<Dictation>('idle')
  const latest = useRef({ onText, onDone })
  latest.current = { onText, onDone }
  // Tells an answer for a dictation that was left from one for the dictation going on now.
  const run = useRef(0)
  const onComputer = useRef(false)

  const finish = useCallback((mine: number, problem: unknown = null) => {
    if (mine !== run.current) return
    run.current += 1
    setState('idle')
    latest.current.onDone(problem === null ? null : problem instanceof Error ? problem.message : String(problem))
  }, [])

  const start = useCallback(() => {
    if (!phone) return
    const mine = ++run.current
    const { transcribeOn, dictationLanguage } = settings.get()
    onComputer.current = transcribeOn === 'computer'
    setState('listening')
    if (!onComputer.current) {
      phone.startDictation(
        dictationLanguage,
        (text) => {
          if (mine === run.current) latest.current.onText(text)
        },
        (problem) => finish(mine, problem || null),
      )
      return
    }
    const services = phone
    services
      .requestMicrophonePermission()
      .then(async (permission) => {
        if (permission !== 'granted') throw new Error('Brumby is not allowed to use the microphone. Turn it on for Brumby in Settings.')
        if (mine !== run.current) return
        await services.startRecording()
        if (mine !== run.current) services.cancelRecording()
      })
      .catch((reason: unknown) => finish(mine, reason))
  }, [finish])

  const stop = useCallback(() => {
    if (!phone) return
    if (!onComputer.current) {
      phone.stopDictation()
      return
    }
    const mine = run.current
    setState('transcribing')
    phone
      .finishRecording()
      .then((audio) => client.json<{ text: string }>('/api/voice/transcribe', { method: 'POST', body: audio, timeoutMs: 200_000 }))
      .then(({ text }) => {
        if (mine === run.current) {
          latest.current.onText(text)
          finish(mine)
        }
      })
      .catch((reason: unknown) => finish(mine, reason))
  }, [client, finish])

  useEffect(
    () => () => {
      run.current += 1
      phone?.stopDictation()
      phone?.cancelRecording()
    },
    [],
  )
  return { state, start, stop }
}
