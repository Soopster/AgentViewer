import { useRoute } from 'nitro-ui-navigation'
import { List, Text, TextInput, useKeyboardInset, useSafeAreaInsets, View, type ListItem, type ListRenderers, type TextInputRef } from 'nitro-ui-renderer'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PendingPermission, PendingQuestionAnswers, PermissionResponse } from '../../../lib/permissions'
import type { Session } from '../../../lib/types'
import { ApiError } from '../api/client'
import type { Machine } from '../api/pairing'
import { buildRows, type Row } from '../api/rows'
import { answerPermission, sendTurn, sessionKey, steerTurn, stopTurn } from '../api/session'
import type { Routes } from '../routes'
import { activity } from '../state/activity'
import { clientFor, machines } from '../state/machines'
import { useStore } from '../state/store'
import { useConversation } from '../state/useConversation'
import { Button, Pressable } from '../ui/Button'
import { connectionText, Notice } from '../ui/Notice'
import { useTheme } from '../ui/theme'
import { useRows } from '../ui/useRows'
import { PermissionCard } from './PermissionCard'

type Entry = { row: Row; open: boolean; running: boolean; toggle: () => void }
type Rows = { entry: Entry; earlier: { label: string; load: () => void } }

function EntryView({ entry }: { entry: Entry }) {
  const theme = useTheme()
  const { row } = entry
  switch (row.kind) {
    case 'user':
      return (
        <View layout={{ paddingLeft: 48, paddingRight: 12, paddingVertical: 8, alignItems: 'flex-end' }}>
          <View layout={{ paddingHorizontal: 14, paddingVertical: 10 }} style={{ background: theme.user, cornerRadius: 16 }}>
            <Text fontSize={16} color={theme.text}>{row.text}</Text>
          </View>
        </View>
      )
    case 'text': return <Text fontSize={16} color={theme.text} layout={{ paddingHorizontal: 16, paddingVertical: 6 }}>{row.text}</Text>
    case 'code':
      return (
        <View layout={{ marginHorizontal: 12, marginVertical: 6, padding: 12, gap: 6 }} style={{ background: theme.card, cornerRadius: 10 }}>
          {row.language ? <Text fontSize={12} color={theme.muted}>{row.language}</Text> : null}
          <Text fontSize={13} color={theme.text}>{row.text}</Text>
        </View>
      )
    case 'note': return <Text fontSize={13} color={theme.muted} layout={{ paddingHorizontal: 16, paddingVertical: 6 }}>{row.text}</Text>
    case 'tool': {
      // A call with no result is only running while the turn is; after that it was cut off.
      const mark = row.state === 'failed' ? { text: 'Failed', color: theme.bad } : row.state === 'done' ? null : entry.running ? { text: 'Running', color: theme.good } : { text: 'No result', color: theme.muted }
      return (
        <Pressable onPress={entry.toggle} layout={{ marginHorizontal: 12, marginVertical: 4, padding: 12, gap: 4 }} style={{ background: theme.card, cornerRadius: 10 }}>
          <View layout={{ flexDirection: 'row', gap: 8 }}>
            <Text fontSize={14} fontWeight="semibold" color={theme.text} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{row.name}</Text>
            {mark ? <Text fontSize={13} color={mark.color} numberOfLines={1} iosRenderer="core-text">{mark.text}</Text> : null}
          </View>
          {row.summary ? <Text fontSize={13} color={theme.muted} numberOfLines={entry.open ? 0 : 2}>{row.summary}</Text> : null}
          {entry.open ? <Text fontSize={12} color={theme.text} layout={{ marginTop: 6 }}>{row.input}</Text> : null}
          {entry.open && row.output ? <Text fontSize={12} color={row.state === 'failed' ? theme.bad : theme.muted} layout={{ marginTop: 6 }}>{row.output}</Text> : null}
        </Pressable>
      )
    }
  }
}

const renderers: ListRenderers<Rows> = {
  entry: ({ item }) => <EntryView entry={item.data} />,
  earlier: ({ item }) => <View layout={{ padding: 12 }}><Button label={item.data.label} onPress={item.data.load} /></View>,
}

/** Everything that can change a row's height, so it can go in the row's key. See useRows. */
function shape(row: Row, open: boolean): string {
  return row.kind === 'tool' ? `${row.summary.length}:${open ? `${row.input.length}:${row.output.length}` : ''}` : String(row.text.length)
}

export function Conversation() {
  const { params } = useRoute() as { params: Routes['Conversation'] }
  const machine = useStore(machines).list.find(held => held.id === params.machine)
  if (!machine) return <Notice text="This computer is no longer paired with this phone." tone="bad" />
  return <Open machine={machine} first={params.session} />
}

function Open({ machine, first }: { machine: Machine; first: Session }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()
  const client = clientFor(machine)
  const [session, setSession] = useState(first)
  const { transcript, connection, error, loadEarlier, loadingEarlier } = useConversation(client, session)
  const live = useStore(activity)
  const asks = live.running?.get(sessionKey(session))
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set())
  const [openTools, setOpenTools] = useState<ReadonlySet<string>>(() => new Set())
  const [hasDraft, setHasDraft] = useState(false)
  const [following, setFollowing] = useState(true)
  const furthest = useRef(0)
  const draft = useRef('')
  const input = useRef<TextInputRef>(null)
  const leaving = useRef(new AbortController())
  useEffect(() => {
    const abort = new AbortController()
    leaving.current = abort
    return () => abort.abort()
  }, [])

  const running = asks !== undefined
  const canAct = machine.scope === 'full'
  const waiting = (asks ?? []).filter(ask => !answered.has(ask.id))
  const parsed = useMemo(() => transcript ? buildRows(transcript.messages) : [], [transcript])
  const earlier = transcript?.offset ?? 0
  const items = useMemo(() => {
    const entries = parsed.map((row): ListItem<Rows> => {
      const open = openTools.has(row.key)
      return {
        type: 'entry', key: `${row.key}:${shape(row, open)}`,
        data: {
          row, open, running,
          toggle: () => setOpenTools(held => { const next = new Set(held); if (!next.delete(row.key)) next.add(row.key); return next }),
        },
      }
    })
    if (earlier > 0) entries.unshift({ type: 'earlier', key: `earlier:${loadingEarlier}`, data: { label: loadingEarlier ? 'Loading…' : 'Load earlier messages', load: loadEarlier } })
    return entries
  }, [parsed, openTools, running, earlier, loadingEarlier, loadEarlier])
  const rows = useRows<Rows>(items, ['entry', 'earlier'])
  const last = items.at(-1)

  const fail = (reason: unknown) => { if (!leaving.current.signal.aborted) setNotice(reason instanceof Error ? reason.message : String(reason)) }
  const clearDraft = (sent: string) => {
    // Whatever was typed while the message was on its way is kept.
    if (draft.current.trim() !== sent) return
    draft.current = ''
    setHasDraft(false)
    input.current?.setText('')
  }
  const send = () => {
    const message = draft.current.trim()
    if (!message || sending) return
    setNotice(null)
    setSending(true)
    setFollowing(true)
    const request = running
      ? steerTurn(client, session, message).then(delivered => {
        if (!delivered) throw new Error('This agent cannot take a message while it works. Wait for it to finish, or stop it.')
        clearDraft(message)
      })
      : sendTurn(client, session, message, {
        signal: leaving.current.signal,
        onAccepted: () => {
          clearDraft(message)
          setSending(false)
          if (session.isPending) setSession(held => ({ ...held, isPending: false }))
        },
        onSession: sessionId => { if (session.isPending) setSession(held => ({ ...held, sessionId, isPending: false })) },
      })
    request.catch(fail).finally(() => setSending(false))
  }
  const answer = (permission: PendingPermission, value: PermissionResponse | PendingQuestionAnswers) => {
    setNotice(null)
    setAnswered(held => new Set(held).add(permission.id))
    answerPermission(client, session, permission, value).catch((reason: unknown) => {
      // Answered on another screen first: nothing is left to do here.
      if (reason instanceof ApiError && reason.status === 410) { setNotice('That was already answered.'); return }
      setAnswered(held => { const next = new Set(held); next.delete(permission.id); return next })
      fail(reason)
    })
  }

  const problem = connectionText({ connection, ...(error ? { error } : {}) }, machine.name) ?? error
  return (
    <View layout={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom + keyboard }} style={{ background: theme.screen }}>
      {problem ? <Notice text={problem} tone="warn" /> : null}
      {!transcript && !problem && !session.isPending ? <Notice text="Loading…" /> : null}
      <List
        dataSource={rows} renderers={renderers} estimatedItemSize={90} layout={{ flex: 1 }}
        contentPadding={{ top: 8, bottom: 12 }}
        {...(following && last ? { anchorItem: { type: last.type, key: last.key, alignment: 1 } } : {})}
        onScroll={({ contentOffset }) => {
          if (contentOffset.y > furthest.current) furthest.current = contentOffset.y
          else if (following && furthest.current - contentOffset.y > 120) setFollowing(false)
        }}
      />
      {!following ? <Button label="Go to latest" onPress={() => { furthest.current = 0; setFollowing(true) }} /> : null}
      {notice ? <Notice text={notice} tone="bad" /> : null}
      {waiting[0] && canAct ? <PermissionCard key={waiting[0].id} permission={waiting[0]} more={waiting.length - 1} busy={false} onAnswer={value => answer(waiting[0]!, value)} /> : null}
      {canAct ? (
        <View layout={{ flexDirection: 'row', gap: 8, padding: 10, alignItems: 'flex-end' }} style={{ background: theme.card }}>
          <TextInput
            ref={input} multiline placeholder={running ? 'Add to this turn' : 'Message'}
            onTextChanged={change => { draft.current = change.text; setHasDraft(change.text.trim() !== '') }}
            layout={{ flex: 1, minHeight: 44, maxHeight: 140, padding: 10 }} style={{ background: theme.raised, cornerRadius: 12 }}
          />
          {running && !hasDraft
            ? <Button label="Stop" tone="danger" onPress={() => { setNotice(null); stopTurn(client, session).catch(fail) }} />
            : <Button label={sending ? '…' : 'Send'} tone="primary" disabled={sending || !hasDraft} onPress={send} />}
        </View>
      ) : <Notice text={waiting.length ? 'This agent is waiting for an answer. This phone is paired read-only, so answer on your computer.' : 'Paired read-only.'} />}
    </View>
  )
}
