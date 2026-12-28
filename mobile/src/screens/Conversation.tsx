import { useNavigation, useRoute, type StackNavigationProp } from 'nitro-ui-navigation'
import { List, PanGestureRecognizer, Text, TextInput, useKeyboardInset, useSafeAreaInsets, View, type ListItem, type ListRenderers, type TextInputRef } from 'nitro-ui-renderer'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PendingPermission, PendingQuestionAnswers, PermissionResponse } from '../../../lib/permissions'
import type { Session } from '../../../lib/types'
import { ApiError } from '../api/client'
import type { Machine } from '../api/pairing'
import { buildRows, type Row } from '../api/rows'
import { answerPermission, createSession, sendTurn, sessionKey, steerTurn, stopTurn } from '../api/session'
import type { Routes } from '../routes'
import { activity } from '../state/activity'
import { clientFor, machines } from '../state/machines'
import { useStore } from '../state/store'
import { useConversation } from '../state/useConversation'
import { Button, Pressable } from '../ui/Button'
import { GlassButton, Glass } from '../ui/Glass'
import { Header } from '../ui/Header'
import { Icon, providerIcon } from '../ui/Icon'
import { sessionPlace, sessionTitle } from '../ui/labels'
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
        <View layout={{ paddingLeft: 56, paddingRight: 18, paddingVertical: 10, alignItems: 'flex-end' }}>
          <View layout={{ paddingHorizontal: 18, paddingVertical: 12 }} style={{ background: theme.user, cornerRadius: 24 }}>
            <Text fontSize={17} color={theme.text}>{row.text}</Text>
          </View>
        </View>
      )
    case 'heading': return <Text fontSize={18} fontWeight="bold" color={theme.text} layout={{ paddingHorizontal: 22, paddingTop: 12, paddingBottom: 4 }}>{row.text}</Text>
    case 'text': return <Text fontSize={17} lineHeight={25} color={theme.text} layout={{ paddingHorizontal: 22, paddingVertical: 6 }}>{row.text}</Text>
    case 'code':
      return (
        <View layout={{ marginHorizontal: 18, marginVertical: 6, padding: 16, gap: 6 }} style={{ background: theme.card, cornerRadius: 18 }}>
          {row.language ? <Text fontSize={12} color={theme.muted}>{row.language}</Text> : null}
          <Text fontSize={13} color={theme.text}>{row.text}</Text>
        </View>
      )
    case 'note': return <Text fontSize={13} color={theme.muted} layout={{ paddingHorizontal: 22, paddingVertical: 6 }}>{row.text}</Text>
    case 'tool': {
      // A call with no result is only running while the turn is; after that it was cut off.
      const mark = row.state === 'failed' ? { text: 'Failed', color: theme.bad } : row.state === 'done' ? null : entry.running ? { text: 'Running', color: theme.good } : { text: 'No result', color: theme.muted }
      return (
        <Pressable onPress={entry.toggle} layout={{ marginHorizontal: 18, marginVertical: 3, paddingHorizontal: 16, paddingVertical: 11, gap: 3 }} style={{ background: theme.card, cornerRadius: 18 }}>
          <View layout={{ flexDirection: 'row', gap: 8 }}>
            <Text fontSize={14} fontWeight="semibold" color={theme.text} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{row.name}</Text>
            {mark ? <Text fontSize={13} color={mark.color} numberOfLines={1} iosRenderer="core-text">{mark.text}</Text> : null}
          </View>
          {row.summary ? <Text fontSize={13} color={theme.muted} numberOfLines={entry.open ? 0 : 1}>{row.summary}</Text> : null}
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

function RoundButton({ icon, color, disabled = false, onPress }: { icon: 'up' | 'stop'; color: string; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} disabled={disabled} layout={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center' }} style={{ background: disabled ? theme.raised : color, cornerRadius: 21 }}>
      <Icon name={icon} size={20} color={disabled ? theme.muted : theme.onPrimary} />
    </Pressable>
  )
}

/** Everything that can change a row's height, so it can go in the row's key. See useRows. */
function shape(row: Row, open: boolean): string {
  return row.kind === 'tool' ? `${row.summary.length}:${open ? `${row.input.length}:${row.output.length}` : ''}` : String(row.text.length)
}

/** The text box does not grow by itself, so its lines are estimated from its length. */
function lineCount(text: string): number {
  return text.trim() ? text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 30)), 0) : 0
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
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const client = clientFor(machine)
  const [session, setSession] = useState(first)
  const { transcript, connection, error, loadEarlier, loadingEarlier } = useConversation(client, session)
  const live = useStore(activity)
  const asks = live.running?.get(sessionKey(session))
  const [sending, setSending] = useState(false)
  const [starting, setStarting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set())
  const [openTools, setOpenTools] = useState<ReadonlySet<string>>(() => new Set())
  const [draftLines, setDraftLines] = useState(0)
  const hasDraft = draftLines > 0
  const [following, setFollowing] = useState(true)
  const draft = useRef('')
  const input = useRef<TextInputRef>(null)
  // Row heights settling also move the list, so only a finger pulling it down stops following. The
  // gesture never begins: it watches, and leaves the scrolling to the list.
  const watchDrag = useMemo(() => {
    const pan = new PanGestureRecognizer()
    pan.gestureRecognizerShouldBegin = (recognizer, view) => {
      if (recognizer.velocity(view).y > 0) setFollowing(false)
      return false
    }
    return [pan]
  }, [])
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
    setDraftLines(0)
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

  const startAnother = () => {
    if (starting) return
    setNotice(null)
    setStarting(true)
    createSession(client, session)
      .then(next => { if (!leaving.current.signal.aborted) navigation.replace('Conversation', { machine: machine.id, session: next }) })
      .catch(fail)
      .finally(() => setStarting(false))
  }

  const problem = connectionText({ connection, ...(error ? { error } : {}) }, machine.name) ?? error
  return (
    <View layout={{ flex: 1, paddingBottom: keyboard ? keyboard + 8 : Math.max(10, insets.bottom - 6) }} style={{ background: theme.screen }}>
      <Header
        title={sessionTitle(session)} onBack={() => navigation.goBack()}
        detail={connection === 'offline' ? 'Reconnecting…' : waiting.length ? 'Needs you' : running ? 'Working' : sessionPlace(session)}
      >
        {canAct && !session.isPending ? <GlassButton icon="compose" onPress={startAnother} /> : null}
      </Header>
      {problem ? <Notice text={problem} tone="warn" /> : null}
      {!transcript && !problem && !session.isPending ? <Notice text="Loading…" /> : null}
      <View layout={{ flex: 1 }}>
        <List
          dataSource={rows} renderers={renderers} estimatedItemSize={90} layout={{ flex: 1 }} gestureRecognizers={watchDrag}
          contentPadding={{ top: 8, bottom: 12 }}
          {...(following && last ? { anchorItem: { type: last.type, key: last.key, alignment: 1 } } : {})}
        />
        {!following ? <View layout={{ position: 'absolute', bottom: 10, left: 0, right: 0, alignItems: 'center' }}><GlassButton icon="down" size={42} iconSize={19} onPress={() => setFollowing(true)} /></View> : null}
      </View>
      {notice ? <Notice text={notice} tone="bad" /> : null}
      {waiting[0] && canAct ? <PermissionCard key={waiting[0].id} permission={waiting[0]} more={waiting.length - 1} busy={false} onAnswer={value => answer(waiting[0]!, value)} /> : null}
      {canAct ? (
        <Glass cornerRadius={28} layout={{ marginHorizontal: 14, marginTop: 6, padding: 7, paddingLeft: 18, flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
          <View layout={{ height: 42, justifyContent: 'center' }}><Icon name={providerIcon(session.provider)} size={20} color={theme.muted} /></View>
          <TextInput
            ref={input} multiline placeholder={running ? 'Add to this turn' : 'Ask anything'}
            onTextChanged={change => { draft.current = change.text; setDraftLines(lineCount(change.text)) }}
            layout={{ flex: 1, height: 22 + 20 * Math.min(6, Math.max(1, draftLines)), paddingVertical: 10 }}
          />
          {running && !hasDraft
            ? <RoundButton icon="stop" color={theme.bad} onPress={() => { setNotice(null); stopTurn(client, session).catch(fail) }} />
            : <RoundButton icon="up" color={theme.primary} disabled={sending || !hasDraft} onPress={send} />}
        </Glass>
      ) : <Notice text={waiting.length ? 'This agent is waiting for an answer. This phone is paired read-only, so answer on your computer.' : 'Paired read-only.'} />}
    </View>
  )
}
