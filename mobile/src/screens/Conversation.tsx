import { useNavigation, useRoute, type StackNavigationProp } from 'nitro-ui-navigation'
import { Appearance, List, PanGestureRecognizer, Text, useKeyboardInset, useSafeAreaInsets, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { PendingPermission, PendingQuestionAnswers, PermissionResponse } from '../../../lib/permissions'
import type { Session } from '../../../lib/types'
import { ApiError } from '../api/client'
import { arrange, isShell, type Drawn, type Look, type ViewChoice } from '../api/look'
import type { Machine } from '../api/pairing'
import { buildRows } from '../api/rows'
import { answerPermission, sessionKey } from '../api/session'
import type { Settings } from '../api/settings'
import type { Routes } from '../routes'
import { activity, sessionList } from '../state/activity'
import { quietWhileOpen } from '../state/alerts'
import { clientFor, machines } from '../state/machines'
import { phone } from '../state/phone'
import { changeSettings, useSettings } from '../state/settings'
import { useStore } from '../state/store'
import { useConversation } from '../state/useConversation'
import { useChosenView, useViews } from '../state/views'
import { Button, Pressable } from '../ui/Button'
import { GlassButton } from '../ui/Glass'
import { Header } from '../ui/Header'
import { Icon } from '../ui/Icon'
import { sessionPlace, sessionTitle } from '../ui/labels'
import { connectionText, Notice } from '../ui/Notice'
import { ChoiceSheet } from '../ui/Sheet'
import { useTheme, viewPalette, ViewTheme } from '../ui/theme'
import { useRows } from '../ui/useRows'
import { Composer } from './Composer'
import { PermissionCard } from './PermissionCard'
import { SessionMenu } from './SessionMenu'

const SCALE: Record<Settings['textSize'], number> = { small: 0.88, normal: 1, large: 1.18 }

type Entry = { drawn: Drawn; look: Look; scale: number; running: boolean; toggle: () => void }
type Rows = { entry: Entry; earlier: { label: string; load: () => void } }

/** A row with a marker in its margin. A view without markers keeps its text at the edge. */
function Marked({ mark, color, inset, children, pad }: { mark: string; color: string; inset: boolean; children: ReactNode; pad: number }) {
  return (
    <View layout={{ flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: inset ? 18 : 22, paddingVertical: pad }}>
      {inset ? <Text fontSize={14} color={color} numberOfLines={1} iosRenderer="core-text" layout={{ width: 20, paddingTop: 2 }}>{mark || ' '}</Text> : null}
      <View layout={{ flex: 1 }}>{children}</View>
    </View>
  )
}

const clock = (at: number) => { const date = new Date(at); return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` }

function EntryView({ entry }: { entry: Entry }) {
  const theme = useTheme()
  const { drawn, look, scale, running, toggle } = entry
  const pad = look.dense ? 3 : 6
  const inset = look.promptMarker !== '' || look.replyMarker !== ''
  const markColor = (role: string) => look.markerColor === 'plain' ? theme.muted : look.markerColor === 'cyan' ? theme.accent : role
  // A call with no result is only running while the turn is; after that it was cut off.
  const status = (state: 'running' | 'done' | 'failed') => state === 'failed' ? { text: 'Failed', color: theme.bad } : state === 'done' ? null : running ? { text: 'Running', color: theme.good } : { text: 'No result', color: theme.muted }

  if (drawn.type === 'turn') {
    return (
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 22, paddingVertical: look.dense ? 6 : 12 }}>
        {drawn.text ? <Text fontSize={13} color={theme.muted} numberOfLines={1} iosRenderer="core-text">{drawn.text}</Text> : null}
        <View layout={{ flex: 1, height: 1 }} style={{ background: theme.border }} />
      </View>
    )
  }
  if (drawn.type === 'calls') {
    const mark = status(drawn.state)
    return (
      <Pressable onPress={toggle}>
        <Marked mark="●" color={mark?.color ?? theme.faint} inset={inset} pad={pad + 2}>
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text fontSize={15 * scale} color={theme.muted} layout={{ flexShrink: 1 }}>{drawn.text}</Text>
            {mark ? <Text fontSize={13} color={mark.color} numberOfLines={1} iosRenderer="core-text">{mark.text}</Text> : null}
            <Icon name={drawn.open ? 'down' : 'right'} size={13} color={theme.muted} />
          </View>
        </Marked>
      </Pressable>
    )
  }
  const { row, lead, open } = drawn
  const reply = lead ? look.replyMarker : ''
  switch (row.kind) {
    case 'user': {
      const time = look.times && row.at ? <Text fontSize={12} color={theme.muted} layout={{ paddingTop: 2 }}>{clock(row.at)}</Text> : null
      const text = <Text fontSize={17 * scale} fontWeight={look.boldPrompts ? 'semibold' : 'regular'} color={theme.text}>{row.text}</Text>
      if (look.prompt === 'bubble') {
        return (
          <View layout={{ paddingLeft: 56, paddingRight: 18, paddingVertical: 10, alignItems: 'flex-end' }}>
            <View layout={{ paddingHorizontal: 18, paddingVertical: 12 }} style={{ background: theme.user, cornerRadius: 24 }}>{text}</View>
            {time}
          </View>
        )
      }
      if (look.prompt === 'card') {
        return (
          <View layout={{ marginHorizontal: 14, marginVertical: pad + 2, paddingVertical: 8, borderWidth: 1 }} style={{ background: theme.card, borderColor: theme.border, cornerRadius: 14 }}>
            <Marked mark={look.promptMarker} color={markColor(theme.accent)} inset={look.promptMarker !== ''} pad={0}>{text}{time}</Marked>
          </View>
        )
      }
      return (
        <View layout={{ marginTop: look.dense ? 8 : 14, marginBottom: pad, paddingVertical: look.prompt === 'plain' ? 0 : 7 }} style={{ background: look.prompt === 'band' ? theme.user : '#00000000' }}>
          {look.prompt === 'ruled' ? <View layout={{ height: 1, marginHorizontal: 18, marginBottom: 8 }} style={{ background: theme.border }} /> : null}
          <Marked mark={look.promptMarker} color={markColor(theme.accent)} inset={inset} pad={0}>{text}{time}</Marked>
        </View>
      )
    }
    case 'heading': return <Marked mark={reply} color={markColor(theme.good)} inset={inset} pad={pad}><Text fontSize={18 * scale} fontWeight="bold" color={theme.text} layout={{ paddingTop: look.dense ? 2 : 6 }}>{row.text}</Text></Marked>
    case 'text': return <Marked mark={reply} color={markColor(theme.good)} inset={inset} pad={pad}><Text fontSize={17 * scale} lineHeight={Math.round((look.dense ? 23 : 25) * scale)} color={theme.text}>{row.text}</Text></Marked>
    case 'code':
      return (
        <View layout={{ marginLeft: inset ? 38 : 18, marginRight: 18, marginVertical: 6, padding: look.dense ? 12 : 16, gap: 6 }} style={{ background: theme.card, cornerRadius: look.prompt === 'bubble' ? 18 : 10 }}>
          {row.language ? <Text fontSize={12} color={theme.muted}>{row.language}</Text> : null}
          <Text fontSize={13 * scale} color={theme.text}>{row.text}</Text>
        </View>
      )
    case 'note': return <Marked mark="" color={theme.muted} inset={inset} pad={pad}><Text fontSize={13} color={theme.muted}>{row.text}</Text></Marked>
    case 'thinking':
      return (
        <Pressable onPress={toggle}>
          <Marked mark="" color={theme.muted} inset={inset} pad={pad}>
            <Text fontSize={14 * scale} color={look.thinking === 'amber' ? theme.warn : theme.muted} numberOfLines={open ? 0 : 1}>{open ? row.text : `Thought · ${row.text.replace(/\s+/g, ' ')}`}</Text>
          </Marked>
        </Pressable>
      )
    case 'tool': {
      const mark = status(row.state)
      const details = open ? (
        <>
          <Text fontSize={12} color={theme.text} layout={{ marginTop: 6 }}>{row.input}</Text>
          {row.output ? <Text fontSize={12} color={row.state === 'failed' ? theme.bad : theme.muted} layout={{ marginTop: 6 }}>{row.output}</Text> : null}
        </>
      ) : null
      if (look.tools === 'cards') {
        return (
          <Pressable onPress={toggle} layout={{ marginHorizontal: 18, marginVertical: 3, paddingHorizontal: 16, paddingVertical: 11, gap: 3 }} style={{ background: theme.card, cornerRadius: look.prompt === 'bubble' ? 18 : 12 }}>
            <View layout={{ flexDirection: 'row', gap: 8 }}>
              <Text fontSize={14} fontWeight="semibold" color={theme.text} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>{row.name}</Text>
              {mark ? <Text fontSize={13} color={mark.color} numberOfLines={1} iosRenderer="core-text">{mark.text}</Text> : null}
            </View>
            {row.summary ? <Text fontSize={13} color={theme.muted} numberOfLines={open ? 0 : 1}>{row.summary}</Text> : null}
            {details}
          </Pressable>
        )
      }
      const line = look.tools === 'shell' && isShell(row.name) ? `$ ${row.command ?? row.summary}` : look.tools === 'log' && row.summary ? `${row.name}(${row.summary})` : [row.name, row.summary].filter(Boolean).join('  ')
      const preview = look.tools === 'previews' && !open ? row.output.split('\n').find(text => text.trim())?.trim() : undefined
      return (
        <Pressable onPress={toggle}>
          <Marked mark="●" color={mark?.color ?? theme.good} inset={inset} pad={look.dense ? 3 : 5}>
            <View layout={{ flexDirection: 'row', gap: 8 }}>
              <Text fontSize={14 * scale} color={theme.muted} {...(open ? { numberOfLines: 0 } : { numberOfLines: 1, iosRenderer: 'core-text' })} layout={{ flex: 1 }}>{line}</Text>
              {mark ? <Text fontSize={13} color={mark.color} numberOfLines={1} iosRenderer="core-text">{mark.text}</Text> : null}
            </View>
            {preview ? <Text fontSize={13 * scale} color={theme.faint} numberOfLines={1} iosRenderer="core-text">{`└ ${preview}`}</Text> : null}
            {details}
          </Marked>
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
function shape(drawn: Drawn): string {
  if (drawn.type !== 'row') return drawn.text
  const { row, open, lead } = drawn
  return `${lead}:${open}:${row.kind === 'tool' ? `${row.summary.length}:${row.input.length}:${row.output.length}` : row.text.length}`
}

export function Conversation() {
  const { params } = useRoute() as { params: Routes['Conversation'] }
  const machine = useStore(machines).list.find(held => held.id === params.machine)
  if (!machine) return <Notice text="This computer is no longer paired with this phone." tone="bad" />
  return <Viewed machine={machine} first={params.session} />
}

/** The conversation in the chosen view, and in that view's colours when it has some. */
function Viewed({ machine, first }: { machine: Machine; first: Session }) {
  const { viewColors, scheme } = useSettings()
  const choices = useViews(machine)
  const view = useChosenView(choices)
  const palette = useMemo(() => viewColors ? viewPalette(view.look.theme) : null, [viewColors, view.look.theme])
  const wanted = palette?.scheme
  useEffect(() => {
    if (!wanted) return
    // The text box and the glass only follow the system's light or dark.
    Appearance.setColorScheme(wanted)
    return () => Appearance.setColorScheme(scheme)
  }, [wanted, scheme])
  return <ViewTheme.Provider value={palette?.theme ?? null}><Open machine={machine} first={first} views={choices} view={view} /></ViewTheme.Provider>
}

function Open({ machine, first, views, view }: { machine: Machine; first: Session; views: readonly ViewChoice[]; view: ViewChoice }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const client = clientFor(machine)
  const [session, setSession] = useState(first)
  const { transcript, connection, error, loadEarlier, loadingEarlier } = useConversation(client, session)
  const live = useStore(activity)
  const asks = live.running?.get(sessionKey(session))
  const settings = useSettings()
  const [menu, setMenu] = useState<'session' | 'view' | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set())
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(() => new Set())
  /** What the list is held to until a finger moves it: its end, or the person's last message. */
  const [following, setFollowing] = useState<'end' | 'prompt' | null>(settings.openAtLastMessage ? 'prompt' : 'end')
  // Row heights settling also move the list, so only a finger pulling it down stops following. The
  // gesture never begins: it watches, and leaves the scrolling to the list.
  const watchDrag = useMemo(() => {
    const pan = new PanGestureRecognizer()
    pan.gestureRecognizerShouldBegin = (recognizer, view) => {
      if (recognizer.velocity(view).y > 0) setFollowing(null)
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
  const machineId = machine.id
  const key = sessionKey(session)
  useEffect(() => quietWhileOpen(machineId, key), [machineId, key])
  useEffect(() => {
    if (!running || !settings.keepAwake) return
    phone?.setKeepAwake(true)
    return () => phone?.setKeepAwake(false)
  }, [running, settings.keepAwake])
  const canAct = machine.scope === 'full'
  const waiting = (asks ?? []).filter(ask => !answered.has(ask.id))
  const parsed = useMemo(() => transcript ? buildRows(transcript.messages) : [], [transcript])
  const earlier = transcript?.offset ?? 0
  const items = useMemo(() => {
    const scale = SCALE[settings.textSize]
    const wanted = parsed.filter(row => row.kind !== 'tool' || settings.toolCalls === 'all' || (settings.toolCalls === 'failed' && row.state === 'failed'))
    const entries = arrange(wanted, view.look, flipped, running).map((drawn): ListItem<Rows> => ({
      type: 'entry', key: `${drawn.key}:${view.id}:${scale}:${shape(drawn)}`,
      data: {
        drawn, look: view.look, scale, running,
        toggle: () => setFlipped(held => { const next = new Set(held); if (!next.delete(drawn.key)) next.add(drawn.key); return next }),
      },
    }))
    if (earlier > 0) entries.unshift({ type: 'earlier', key: `earlier:${loadingEarlier}`, data: { label: loadingEarlier ? 'Loading…' : 'Load earlier messages', load: loadEarlier } })
    return entries
  }, [parsed, view, flipped, running, earlier, loadingEarlier, loadEarlier, settings.textSize, settings.toolCalls])
  const rows = useRows<Rows>(items, ['entry', 'earlier'])
  const last = items.at(-1)
  const lastPrompt = following === 'prompt' ? items.findLast(item => item.type === 'entry' && item.data.drawn.type === 'row' && item.data.drawn.row.kind === 'user') : undefined

  const lastRow = parsed.at(-1)
  const written = lastRow?.kind === 'text' ? `${lastRow.key}:${lastRow.text.length}` : ''
  const felt = useRef('')
  useEffect(() => {
    // The first text seen is what was there when the conversation opened.
    if (running && settings.streamHaptics && felt.current && written && written !== felt.current) phone?.haptic('light')
    felt.current = written
  }, [written, running, settings.streamHaptics])

  const fail = (reason: unknown) => { if (!leaving.current.signal.aborted) setNotice(reason instanceof Error ? reason.message : String(reason)) }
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
    <View layout={{ flex: 1, paddingBottom: keyboard ? keyboard + 8 : Math.max(10, insets.bottom - 6) }} style={{ background: theme.screen }}>
      <Header
        title={sessionTitle(session)} onBack={() => navigation.goBack()}
        detail={connection === 'offline' ? 'Reconnecting…' : waiting.length ? 'Needs you' : running ? 'Working' : sessionPlace(session)}
      >
        {session.isPending ? null : <GlassButton icon="more" onPress={() => setMenu('session')} />}
      </Header>
      {problem ? <Notice text={problem} tone="warn" /> : null}
      {!transcript && !problem && !session.isPending ? <Notice text="Loading…" /> : null}
      <View layout={{ flex: 1 }}>
        <List
          dataSource={rows} renderers={renderers} estimatedItemSize={90} layout={{ flex: 1 }} gestureRecognizers={watchDrag}
          contentPadding={{ top: 8, bottom: 12 }}
          {...(lastPrompt ? { anchorItem: { type: lastPrompt.type, key: lastPrompt.key, alignment: 0 } } : following && last ? { anchorItem: { type: last.type, key: last.key, alignment: 1 } } : {})}
        />
        {following !== 'end' ? <View layout={{ position: 'absolute', bottom: 10, left: 0, right: 0, alignItems: 'center' }}><GlassButton icon="down" size={42} iconSize={19} onPress={() => setFollowing('end')} /></View> : null}
      </View>
      {notice ? <Notice text={notice} tone="bad" /> : null}
      {waiting[0] && canAct ? <PermissionCard key={waiting[0].id} permission={waiting[0]} more={waiting.length - 1} busy={false} onAnswer={value => answer(waiting[0]!, value)} /> : null}
      {canAct ? (
        <Composer
          machine={machine} client={client} session={session} running={running} onNotice={setNotice} onSend={() => setFollowing('end')}
          onSession={sessionId => setSession(held => held.isPending ? { ...held, ...(sessionId ? { sessionId } : {}), isPending: false } : held)}
        />
      ) : <Notice text={waiting.length ? 'This agent is waiting for an answer. This phone is paired read-only, so answer on your computer.' : 'Paired read-only.'} />}
      {menu === 'session' ? (
        <SessionMenu
          // The list knows of a pin or snooze made since this was opened.
          machine={machine.id} client={client} canAct={canAct} session={{ ...session, inbox: sessionList.get().sessions?.find(held => sessionKey(held) === key)?.inbox }}
          onRenamed={customTitle => setSession(held => ({ ...held, customTitle }))} onClose={() => setMenu(null)}
          view={view.label} onView={() => setMenu('view')}
        />
      ) : null}
      {menu === 'view' ? <ChoiceSheet title="View" choices={views.map(({ id, label, yours }) => ({ id, label, ...(yours ? { detail: 'Yours' } : {}) }))} chosen={view.id} onChoose={id => changeSettings({ view: id })} onClose={() => setMenu(null)} /> : null}
    </View>
  )
}
