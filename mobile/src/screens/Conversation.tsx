import { useNavigation, useRoute, useSplitView, type SplitNavigationProp } from 'nitro-ui-navigation'
import { Appearance, List, useKeyboardInset, useSafeAreaInsets, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useEffect, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PendingPermission, PendingQuestionAnswers, PermissionResponse } from '../../../lib/permissions'
import type { Session } from '../../../lib/types'
import { ApiError } from '../api/client'
import { arrange, type ViewChoice } from '../api/look'
import type { Machine } from '../api/pairing'
import { buildRows, contextTokens, latestModel, type Row } from '../api/rows'
import { answerPermission, sessionKey } from '../api/session'
import type { Routes } from '../routes'
import { activity, sessionList } from '../state/activity'
import { quietWhileOpen } from '../state/alerts'
import { clientFor, machines } from '../state/machines'
import { useDisplay } from '../state/display'
import { panelWidth, showingSession } from '../state/openSession'
import { phone } from '../state/phone'
import { changeSettings, useSettings } from '../state/settings'
import { createStore, useStore } from '../state/store'
import { useConversation } from '../state/useConversation'
import { useChosenView, useViews } from '../state/views'
import { Button } from '../ui/Button'
import { GlassButton, GlassGroup } from '../ui/Glass'
import { Header } from '../ui/Header'
import { sessionPlace, sessionTitle } from '../ui/labels'
import { connectionText, Notice } from '../ui/Notice'
import { ChoiceSheet } from '../ui/Sheet'
import { Screen, useSideBars } from '../ui/Screen'
import { Text } from '../ui/Text'
import { useStableEvent } from '../ui/useStableEvent'
import { useSwipe } from '../ui/useSwipe'
import { useTheme, viewPalette, ViewTheme } from '../ui/theme'
import { estimated, rowKey, useRows } from '../ui/useRows'
import { Composer, MIN_KEYBOARD } from './Composer'
import { EntryView, SCALE, shape, unfinished, type Entry } from './Entries'
import { Panel, type PanelState } from './Panel'
import { PermissionCard } from './PermissionCard'
import { SessionMenu } from './SessionMenu'
import { doing, LiveStatus, type Live } from './LiveStatus'
import { Switcher, useOthers, useSwitcherHeight } from './Switcher'

/** How much of the screen a header takes below the clock. */
const HEADER_HEIGHT = 62
/** The conversation runs under the header and fades out there, so the header needs no edge. */
const FADE = 22
const fade = (screen: string) => {
  const color = Number.parseInt(screen.slice(1, 7), 16) * 256
  return [color + 0xfc, color + 0xf2, color]
}

/** What the agent wrote since the person last did, without code or calls: what is worth hearing. */
function lastAnswer(rows: readonly Row[]): string {
  const said = rows.slice(rows.findLastIndex((row) => row.kind === 'user') + 1)
  return said.flatMap((row) => (row.kind === 'text' || row.kind === 'heading' ? [row.text] : [])).join('\n')
}

type Rows = { entry: Entry; earlier: { label: string; load: () => void }; live: Live }
const renderers: ListRenderers<Rows> = {
  entry: ({ item }) => <EntryView entry={item.data} />,
  live: ({ item }) => <LiveStatus live={item.data} />,
  earlier: ({ item }) => (
    <View layout={{ padding: 12 }}>
      <Button label={item.data.label} onPress={item.data.load} />
    </View>
  ),
}

/** The message box while it is one row. */
const ROW_HEIGHT = 66

export function Conversation() {
  const { params } = useRoute() as { params: Routes['Conversation'] }
  const machine = useStore(machines).list.find((held) => held.id === params.machine)
  if (!machine) return <Notice text="This computer is no longer paired with this phone." tone="bad" />
  return <Viewed machine={machine} first={params.session} />
}

/** The conversation in the chosen view, and in that view's colours when it has some. */
function Viewed({ machine, first }: { machine: Machine; first: Session }) {
  const { viewColors, scheme } = useSettings()
  const choices = useViews(machine)
  const view = useChosenView(choices)
  const palette = useMemo(() => (viewColors ? viewPalette(view.look.theme) : null), [viewColors, view.look.theme])
  const wanted = palette?.scheme
  useEffect(() => {
    if (!wanted) return
    // The text box and the glass only follow the system's light or dark.
    Appearance.setColorScheme(wanted)
    return () => Appearance.setColorScheme(scheme)
  }, [wanted, scheme])
  return (
    <ViewTheme.Provider value={palette?.theme ?? null}>
      <Open machine={machine} first={first} views={choices} view={view} />
    </ViewTheme.Provider>
  )
}

function Open({ machine, first, views, view }: { machine: Machine; first: Session; views: readonly ViewChoice[]; view: ViewChoice }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const switcherHeight = useSwitcherHeight()
  const keyboard = useKeyboardInset()
  const { scale: textScale } = useDisplay()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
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
  const [following, setFollowing] = useState<'end' | 'prompt' | { row: string } | null>(settings.openAtLastMessage ? 'prompt' : 'end')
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
  useEffect(() => showingSession(machineId, session), [machineId, key, session.customTitle])
  useEffect(() => {
    if (!running || !settings.keepAwake) return
    phone?.setKeepAwake(true)
    return () => phone?.setKeepAwake(false)
  }, [running, settings.keepAwake])
  const canAct = machine.scope === 'full'
  const insert = useRef<((text: string) => void) | null>(null)
  const quote = useStableEvent((text: string) =>
    insert.current?.(
      `${text
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n')}\n\n`,
    ),
  )
  const openAgent = useStableEvent((id: string) => {
    setAgent(id)
    openPanel()
  })
  const waiting = (asks ?? []).filter((ask) => !answered.has(ask.id))
  const parsed = useMemo(() => (transcript ? buildRows(transcript.messages) : []), [transcript])
  const earlier = transcript?.offset ?? 0
  const asking = waiting.length > 0
  const started = parsed.findLast((row) => row.kind === 'user')?.at ?? null
  const watch = useStableEvent(() => openPanel())
  const items = useMemo(() => {
    const scale = SCALE[settings.textSize]
    const wanted = parsed.filter((row) => row.kind !== 'tool' || settings.toolCalls === 'all' || (settings.toolCalls === 'failed' && row.state === 'failed'))
    const entries = arrange(wanted, view.look, flipped, running).map((drawn): ListItem<Rows> => ({
      type: 'entry',
      key: `${drawn.key}:${view.id}:${scale}:${shape(drawn)}`,
      data: {
        drawn,
        look: view.look,
        scale,
        running: running && unfinished(drawn),
        client,
        onUse: canAct ? quote : undefined,
        toggle: () => {
          if (drawn.type === 'row' && drawn.row.kind === 'tool' && drawn.row.agent) {
            openAgent(drawn.row.agent)
            return
          }
          setFlipped((held) => {
            const next = new Set(held)
            if (!next.delete(drawn.key)) next.add(drawn.key)
            return next
          })
        },
      },
    }))
    if (earlier > 0)
      entries.unshift({
        type: 'earlier',
        key: `earlier:${loadingEarlier}`,
        data: { label: loadingEarlier ? 'Loading…' : 'Load earlier messages', load: loadEarlier },
      })
    if (running) entries.push({ type: 'live', key: 'live', data: { text: doing(parsed.at(-1)), since: started, waiting: asking, open: watch } })
    return entries
  }, [
    client,
    started,
    asking,
    watch,
    parsed,
    view,
    flipped,
    running,
    earlier,
    loadingEarlier,
    loadEarlier,
    settings.textSize,
    settings.toolCalls,
    canAct,
    quote,
    openAgent,
  ])
  const rows = useRows<Rows>(items, ['entry', 'earlier', 'live'], true)
  const last = items.at(-1)
  const recent = useOthers(machine, key)
  // While someone types, the little room left is for what they are answering.
  const others = keyboard > MIN_KEYBOARD ? [] : recent
  const headerHeight = insets.top + HEADER_HEIGHT + (others.length ? switcherHeight : 0)
  const lastPrompt =
    following === 'prompt'
      ? items.findLast((item) => item.type === 'entry' && item.data.drawn.type === 'row' && item.data.drawn.row.kind === 'user')
      : typeof following === 'object' && following
        ? items.find((item) => item.type === 'entry' && item.data.drawn.type === 'row' && item.data.drawn.row.key === following.row)
        : undefined

  const { isCollapsed, displayMode, isInspectorVisible, showInspector, hideInspector, hideSidebar, showSidebar } = useSplitView()
  const [panel] = useState(() => createStore<PanelState>({ rows: parsed, session, view, running, agent: null, context: null, top: insets.top }))
  const [agent, setAgent] = useState<string | null>(null)
  // Only written while it is open: a streaming turn changes the rows many times a second.
  useEffect(() => {
    if (isInspectorVisible) panel.set({ rows: parsed, session, view, running, agent, context: contextTokens(transcript?.messages ?? []), top: insets.top })
  }, [transcript, panel, isInspectorVisible, parsed, session, view, running, agent, insets.top])
  const latest = useMemo(() => latestModel(transcript?.messages ?? []), [transcript])
  /** An iPhone Duo upright, open or half open, has room for the conversation alone. The list is a button away. */
  const isAlone = useDisplay().narrow && !isCollapsed
  const listShown = displayMode !== 'detailOnly'
  const toggleList = useStableEvent((shown: boolean) => {
    if (shown) showSidebar()
    else hideSidebar()
  })
  const isPanelOpen = useRef(false)
  useLayoutEffect(() => {
    isPanelOpen.current = isInspectorVisible
  })
  useEffect(() => {
    if (!isAlone) return
    toggleList(false)
    return () => {
      if (!isPanelOpen.current) toggleList(true)
    }
  }, [isAlone, toggleList])
  const closePanel = useStableEvent(() => {
    hideInspector()
    if (!isAlone) showSidebar()
    setAgent(null)
  })
  const jump = useStableEvent((row: string) => {
    setFollowing({ row })
    if (isCollapsed) hideInspector()
  })
  const viewTheme = useContext(ViewTheme)
  useLayoutEffect(() => {
    navigation.setOptions({
      inspector: (
        <ViewTheme.Provider value={viewTheme}>
          <Panel state={panel} client={client} onJump={jump} onClose={closePanel} />
        </ViewTheme.Provider>
      ),
    })
  }, [navigation, panel, client, jump, closePanel, viewTheme])
  /** The list makes room, so on an iPhone Duo the conversation and the panel each get a side of the fold. */
  const openPanel = () => {
    panelWidth.set(phone?.widthAfterFold() || undefined)
    hideSidebar()
    showInspector()
  }
  const swipe = useSwipe({
    // Row heights settling also move the list, so only a finger pulling it down stops following.
    onPull: () => setFollowing(null),
    onLeft: () => {
      if (!isInspectorVisible && !session.isPending) openPanel()
    },
    onRight: () => {
      if (isInspectorVisible) closePanel()
    },
  })

  const lastRow = parsed.at(-1)
  const written = lastRow?.kind === 'text' ? `${lastRow.key}:${lastRow.text.length}` : ''
  const felt = useRef('')
  useEffect(() => {
    // The first text seen is what was there when the conversation opened.
    if (running && settings.streamHaptics && felt.current && written && written !== felt.current) phone?.haptic('light')
    felt.current = written
  }, [written, running, settings.streamHaptics])

  const fail = (reason: unknown) => {
    if (!leaving.current.signal.aborted) setNotice(reason instanceof Error ? reason.message : String(reason))
  }
  const answer = (permission: PendingPermission, value: PermissionResponse | PendingQuestionAnswers) => {
    setNotice(null)
    setAnswered((held) => new Set(held).add(permission.id))
    answerPermission(client, session, permission, value).catch((reason: unknown) => {
      // Answered on another screen first: nothing is left to do here.
      if (reason instanceof ApiError && reason.status === 410) {
        setNotice('That was already answered.')
        return
      }
      setAnswered((held) => {
        const next = new Set(held)
        next.delete(permission.id)
        return next
      })
      fail(reason)
    })
  }

  const aside = useSideBars() !== null
  const { keys, fold } = useDisplay()
  const above = keyboard ? insets.bottom + keyboard + 8 : Math.max(10, insets.bottom - 6)
  // A keyboard on the lower half can leave no room there for the message, which then goes above the fold, not across it.
  const bottom = keyboard && keys && keys - above < ROW_HEIGHT ? Math.max(above, fold + 8) : above
  const actions = [
    ...(isAlone ? [{ icon: 'threads' as const, label: listShown ? 'Hide sessions' : 'Show sessions', onPress: () => toggleList(!listShown) }] : []),
    { icon: 'panel', label: isInspectorVisible ? 'Hide details' : 'Show details', onPress: isInspectorVisible ? closePanel : openPanel },
    { icon: 'more', label: 'Session actions', onPress: () => setMenu('session') },
  ] as const
  const problem = connectionText({ connection, ...(error ? { error } : {}) }, machine.name) ?? error
  return (
    <Screen bottom={bottom}>
      <View layout={{ flex: 1 }}>
        <List
          dataSource={rows}
          renderers={renderers}
          estimatedItemSize={estimated(90)}
          layout={{ flex: 1 }}
          gestureRecognizers={swipe}
          contentPadding={{ top: headerHeight + 8, bottom: 12 }}
          {...(lastPrompt
            ? { anchorItem: { type: lastPrompt.type, key: rowKey(lastPrompt.key, textScale), alignment: 0 } }
            : following && last
              ? { anchorItem: { type: last.type, key: rowKey(last.key, textScale), alignment: 1 } }
              : {})}
        />
        <View
          layout={{ position: 'absolute', top: 0, left: 0, right: 0, paddingBottom: FADE }}
          style={{
            background: {
              type: 'linear-gradient',
              colors: fade(theme.screen),
              locations: [0, 1 - FADE / (headerHeight + FADE), 1],
              start: { x: 0, y: 0 },
              end: { x: 0, y: 1 },
            },
          }}
        >
          <Header
            leading
            title={sessionTitle(session)}
            onBack={() => navigation.goBack()}
            detail={connection === 'offline' ? 'Reconnecting…' : waiting.length ? 'Needs you' : running ? 'Working' : sessionPlace(session)}
          >
            {session.isPending ? null : aside ? (
              <>
                {actions.map((action) => (
                  <GlassButton key={action.icon} {...action} />
                ))}
              </>
            ) : (
              <GlassGroup buttons={actions} />
            )}
          </Header>
          {others.length ? <Switcher machine={machine} others={others} /> : null}
          {problem ? <Notice text={problem} tone="warn" /> : null}
          {!transcript && !problem && !session.isPending ? <Notice text="Loading…" /> : null}
        </View>
        {following !== 'end' ? (
          <View layout={{ position: 'absolute', bottom: 10, left: 0, right: 0, alignItems: 'center' }}>
            <GlassButton icon="down" label="Go to the newest message" size={44} iconSize={20} onPress={() => setFollowing('end')} />
          </View>
        ) : null}
      </View>
      {notice ? <Notice text={notice} tone="bad" /> : null}
      {waiting[0] && canAct ? (
        <PermissionCard
          key={waiting[0].id}
          client={client}
          permission={waiting[0]}
          more={waiting.length - 1}
          busy={false}
          onAnswer={(value) => answer(waiting[0]!, value)}
        />
      ) : null}
      {canAct ? (
        <Composer
          machine={machine}
          client={client}
          session={session}
          running={running}
          model={latest}
          insert={insert}
          onNotice={setNotice}
          onSend={() => setFollowing('end')}
          onSession={(sessionId) => setSession((held) => (held.isPending ? { ...held, ...(sessionId ? { sessionId } : {}), isPending: false } : held))}
        />
      ) : (
        <Notice
          text={waiting.length ? 'This agent is waiting for an answer. This phone is paired read-only, so answer on your computer.' : 'Paired read-only.'}
        />
      )}
      {menu === 'session' ? (
        <SessionMenu
          // The list knows of a pin or snooze made since this was opened.
          machine={machine.id}
          client={client}
          canAct={canAct}
          session={{ ...session, inbox: sessionList.get().sessions?.find((held) => sessionKey(held) === key)?.inbox }}
          onRenamed={(customTitle) => setSession((held) => ({ ...held, customTitle }))}
          onClose={() => setMenu(null)}
          view={view.label}
          onView={() => setMenu('view')}
          answer={lastAnswer(parsed)}
        />
      ) : null}
      {menu === 'view' ? (
        <ChoiceSheet
          title="View"
          choices={views.map(({ id, label, yours }) => ({ id, label, ...(yours ? { detail: 'Yours' } : {}) }))}
          chosen={view.id}
          onChoose={(id) => changeSettings({ view: id })}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </Screen>
  )
}
