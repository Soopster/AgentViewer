import type { PhonePermission } from 'app-appplatform'
import { Linking } from 'nitro-links'
import { useNavigation, useRoute, type SplitNavigationProp } from 'nitro-ui-navigation'
import { List, ScrollView, ScrollViewContent, useColorScheme, useSafeAreaInsets, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useEffect, useMemo, useState } from 'react'
import type { ProviderInstanceSummary, Session } from '../../../lib/types'
import type { Machine } from '../api/pairing'
import { DEFAULT_SETTINGS } from '../api/settings'
import type { Routes } from '../routes'
import { CHROME_SCALE, useScaled } from '../state/display'
import { activity, sessionList } from '../state/activity'
import { activeMachine, clientFor, machines } from '../state/machines'
import { phone } from '../state/phone'
import { changeSettings, useSettings } from '../state/settings'
import { useStore } from '../state/store'
import { useRemote } from '../state/useRemote'
import { useChosenView, useViews } from '../state/views'
import { Button, Pressable } from '../ui/Button'
import { ChoiceRows, Group, GroupRow, Page, ToggleRow } from '../ui/Group'
import { Header } from '../ui/Header'
import { Icon, providerIcon } from '../ui/Icon'
import { agentId } from '../ui/labels'
import { Notice } from '../ui/Notice'
import { Screen } from '../ui/Screen'
import { ChoiceSheet, Sheet } from '../ui/Sheet'
import { Text, TextInput } from '../ui/Text'
import { chosenTheme, themesFor, useTheme, type Scheme, type Theme, type ThemeChoice } from '../ui/theme'
import { estimated, useRows } from '../ui/useRows'
import { Schedules } from './Schedules'
import { SessionItem } from './Sessions'

const openPhoneSettings = () => {
  void Linking.openURL('app-settings:').catch(() => {})
}

function Notifications() {
  const { alerts } = useSettings()
  const [permission, setPermission] = useState<PhonePermission | null>(null)
  useEffect(() => {
    void phone?.notificationPermission().then(setPermission)
  }, [])
  const choose = (next: typeof alerts) => {
    if (next === 'off' || !phone) {
      changeSettings({ alerts: 'off' })
      return
    }
    phone.requestNotificationPermission().then(
      (answer) => {
        setPermission(answer)
        if (answer === 'granted') changeSettings({ alerts: next })
      },
      () => setPermission('denied'),
    )
  }
  return (
    <Page title="Notifications">
      <Group
        title="Alert me"
        footer="Alerts arrive while Brumby is open, for the computer you are connected to. The phone pauses Brumby soon after you leave it, and alerts stop until you return."
      >
        <ChoiceRows
          chosen={alerts}
          onChoose={choose}
          choices={[
            { id: 'off', label: 'Never' },
            { id: 'needs', label: 'When a session needs me', text: 'Approvals and questions.' },
            { id: 'all', label: 'When it needs me or finishes', text: 'Approvals, questions and finished turns.' },
          ]}
        />
      </Group>
      {permission === 'denied' ? (
        <Group footer="Notifications are turned off for Brumby on this phone.">
          <GroupRow icon="bell" label="Open Settings" onPress={openPhoneSettings} />
        </Group>
      ) : null}
    </Page>
  )
}

function General() {
  const settings = useSettings()
  const [asking, setAsking] = useState(false)
  return (
    <View layout={{ flex: 1 }}>
      <Page title="General">
        <Group title="New sessions">
          <ToggleRow
            label="Use the last agent and folder"
            text="The compose button starts a session where your latest one is, without asking."
            on={settings.reuseLastFolder}
            onChange={(reuseLastFolder) => changeSettings({ reuseLastFolder })}
          />
        </Group>
        {phone ? (
          <Group title="Screen">
            <ToggleRow
              label="Stay awake while an agent works"
              text="Keeps the screen on in a conversation until the turn ends."
              on={settings.keepAwake}
              onChange={(keepAwake) => changeSettings({ keepAwake })}
            />
          </Group>
        ) : null}
        <Group footer="Paired computers are kept.">
          <GroupRow acts label="Reset all settings" onPress={() => setAsking(true)} />
        </Group>
      </Page>
      {asking ? (
        <Sheet
          title="Reset all settings?"
          text="Every setting on this phone goes back to how it was. Paired computers are kept."
          onClose={() => setAsking(false)}
        >
          <Button
            label="Reset"
            tone="danger"
            onPress={() => {
              changeSettings(DEFAULT_SETTINGS)
              setAsking(false)
            }}
          />
          <Button label="Cancel" onPress={() => setAsking(false)} />
        </Sheet>
      ) : null}
    </View>
  )
}

function MiniScreen({ theme }: { theme: Theme }) {
  const bar = (width: number, background: string, right = false) => (
    <View layout={{ width, height: 5, alignSelf: right ? 'flex-end' : 'flex-start' }} style={{ background, cornerRadius: 3 }} />
  )
  return (
    <View layout={{ flex: 1, padding: 7, gap: 7, overflow: 'hidden' }} style={{ background: theme.screen }}>
      <View layout={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
        <View layout={{ width: 7, height: 7 }} style={{ background: theme.accent, cornerRadius: 4 }} />
        {bar(16, theme.muted)}
      </View>
      {bar(22, theme.raised)}
      {bar(15, theme.raised)}
      <View layout={{ height: 13, width: 24, alignSelf: 'flex-end' }} style={{ background: theme.user, cornerRadius: 7 }} />
      {bar(14, theme.muted, true)}
    </View>
  )
}

/** A theme drawn in its own colours. */
function ThemeCard({ choice }: { choice: ThemeChoice }) {
  const theme = useTheme()
  const settings = useSettings()
  const { id, label, scheme, theme: own, swatches } = choice
  const chosen = chosenTheme(scheme === 'dark' ? settings.darkTheme : settings.lightTheme, scheme) === choice
  // Every name in a list of one scheme would end in it.
  const [film, scene] = label.replace(/ (Light|Dark)$/, '').split(': ')
  return (
    <Pressable
      label={label}
      selected={chosen}
      onPress={() => changeSettings(scheme === 'dark' ? { darkTheme: id } : { lightTheme: id })}
      layout={{ flex: 1, padding: 14, gap: 4, borderWidth: chosen ? 3 : 1 }}
      style={{ background: own.screen, borderColor: chosen ? theme.accent : theme.border, cornerRadius: 24 }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text fontSize={16} fontWeight="semibold" color={own.text} numberOfLines={1} iosRenderer="core-text" layout={{ flex: 1 }}>
          {scene ?? film!}
        </Text>
        {chosen ? <Icon name="check" size={18} color={own.accent} /> : null}
      </View>
      {scene ? (
        <Text fontSize={13} color={own.muted} numberOfLines={1} iosRenderer="core-text">
          {film!}
        </Text>
      ) : null}
      <View layout={{ flexDirection: 'row', gap: 5, marginTop: 'auto', paddingTop: 10 }}>
        {swatches.map((color, at) => (
          <View key={at} layout={{ width: 18, height: 18, borderWidth: 1 }} style={{ background: color, borderColor: own.raised, cornerRadius: 9 }} />
        ))}
      </View>
    </Pressable>
  )
}

const SCHEMES = [
  ['auto', 'System'],
  ['light', 'Light'],
  ['dark', 'Dark'],
] as const

function ViewRows({ machine }: { machine: Machine }) {
  const theme = useTheme()
  const { viewColors } = useSettings()
  const choices = useViews(machine)
  const chosen = useChosenView(choices)
  const rows = (yours: boolean) =>
    choices
      .filter((choice) => choice.yours === yours)
      .map(({ id, label, text }) => (
        <GroupRow
          key={id}
          label={label}
          text={text}
          right={chosen.id === id ? <Icon name="check" size={18} color={theme.accent} /> : <View />}
          control={{ selected: chosen.id === id }}
          onPress={() => changeSettings({ view: id })}
        />
      ))
  return (
    <>
      {choices.some((choice) => choice.yours) ? <Group title={`Yours, from ${machine.name}`}>{rows(true)}</Group> : null}
      <Group title="Built in" footer="Views you make or edit on your computer appear here too.">
        {rows(false)}
      </Group>
      <Group>
        <ToggleRow label="Use a view’s own colors" text="Claude and Codex have theirs" on={viewColors} onChange={(on) => changeSettings({ viewColors: on })} />
      </Group>
    </>
  )
}

function Views() {
  const { list, active } = useStore(machines)
  const machine = list.find((held) => held.id === active)
  return <Page title="Views">{machine ? <ViewRows machine={machine} /> : <Notice text="Add a computer first." />}</Page>
}

type ThemeRows = { title: string; pair: readonly [ThemeChoice, ThemeChoice?] }
const themeRenderers: ListRenderers<ThemeRows> = {
  title: ({ item }) => <PackTitle text={item.data} />,
  pair: ({ item }) => <ThemePair pair={item.data} />,
}

/** Its height is set: the list measures its first rows before what is in them has settled. */
function ThemePair({ pair: [one, two] }: { pair: ThemeRows['pair'] }) {
  const height = useScaled()(108)
  return (
    <View layout={{ flexDirection: 'row', gap: 12, paddingHorizontal: 18, height: height + 12, paddingBottom: 12 }}>
      <ThemeCard choice={one} />
      {two ? <ThemeCard choice={two} /> : <View layout={{ flex: 1 }} />}
    </View>
  )
}

function PackTitle({ text }: { text: string }) {
  const theme = useTheme()
  const height = useScaled()(40)
  return (
    <View layout={{ height, justifyContent: 'center', paddingHorizontal: 26 }}>
      <Text heading fontSize={14} fontWeight="semibold" color={theme.muted}>
        {text}
      </Text>
    </View>
  )
}

/** Every theme of one scheme. A list, so only the ones on screen are drawn. */
function Themes({ scheme }: { scheme: Scheme }) {
  const theme = useTheme()
  const { bottom } = useSafeAreaInsets()
  const navigation = useNavigation()
  const tabHeight = useScaled()(44, CHROME_SCALE)
  const [query, setQuery] = useState('')
  const [pack, setPack] = useState('')
  const packs = useMemo(() => [...new Set(themesFor(scheme).map((choice) => choice.pack))], [scheme])
  const items = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const found = themesFor(scheme).filter(
      (choice) => (!pack || choice.pack === pack) && words.every((word) => `${choice.label} ${choice.pack}`.toLowerCase().includes(word)),
    )
    return [...new Set(found.map(({ pack }) => pack))].flatMap((pack): ListItem<ThemeRows>[] => {
      const held = found.filter((choice) => choice.pack === pack)
      const pairs = held.flatMap((one, at): ListItem<ThemeRows>[] =>
        at % 2 ? [] : [{ type: 'pair', key: `${one.id}+${held[at + 1]?.id ?? ''}`, data: [one, held[at + 1]] }],
      )
      return [{ type: 'title', key: `title:${pack}`, data: pack }, ...pairs]
    })
  }, [scheme, query, pack])
  const rows = useRows<ThemeRows>(items, ['title', 'pair'])
  return (
    <Screen>
      <Header title={scheme === 'dark' ? 'Dark themes' : 'Light themes'} onBack={() => navigation.goBack()} />
      <TextInput
        name="Search themes"
        placeholder="Search themes"
        onTextChanged={(change) => setQuery(change.text)}
        layout={{ height: 48, marginHorizontal: 18, marginBottom: 8, paddingHorizontal: 18, flexShrink: 0 }}
        style={{ background: theme.card, cornerRadius: 24 }}
      />
      <ScrollView
        showsHorizontalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        layout={{ height: tabHeight + 8, flex: 0, flexDirection: 'row' }}
      >
        <ScrollViewContent layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18 }}>
          {['', ...packs].map((name) => (
            <Pressable
              key={name}
              selected={name === pack}
              onPress={() => setPack(name)}
              layout={{ height: tabHeight, paddingHorizontal: 16, justifyContent: 'center' }}
              style={{ background: name === pack ? theme.primary : theme.card, cornerRadius: tabHeight / 2 }}
            >
              <Text chrome fontSize={14} fontWeight="semibold" color={name === pack ? theme.onPrimary : theme.text} numberOfLines={1} iosRenderer="core-text">
                {name || 'All'}
              </Text>
            </Pressable>
          ))}
        </ScrollViewContent>
      </ScrollView>
      {items.length ? (
        <List
          dataSource={rows}
          renderers={themeRenderers}
          estimatedItemSize={estimated(116)}
          layout={{ flex: 1 }}
          contentPadding={{ top: 0, bottom: bottom + 24 }}
        />
      ) : (
        <Notice text="No theme matches." />
      )}
    </Screen>
  )
}

function Appearance() {
  const theme = useTheme()
  const settings = useSettings()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const light = chosenTheme(settings.lightTheme, 'light')
  const dark = chosenTheme(settings.darkTheme, 'dark')
  const heading = (text: string) => (
    <Text fontSize={14} fontWeight="semibold" color={theme.muted} layout={{ paddingLeft: 8, marginTop: 6 }}>
      {text}
    </Text>
  )
  return (
    <Page title="Appearance">
      <View layout={{ paddingHorizontal: 18, paddingTop: 10, gap: 12, flexShrink: 0 }}>
        {heading('Color scheme')}
        <View layout={{ flexDirection: 'row', gap: 10 }}>
          {SCHEMES.map(([id, label]) => (
            <Pressable
              key={id}
              selected={settings.scheme === id}
              onPress={() => changeSettings({ scheme: id })}
              layout={{ flex: 1, alignItems: 'center', gap: 10, paddingVertical: 12, borderWidth: 2 }}
              style={{ background: theme.card, borderColor: settings.scheme === id ? theme.accent : theme.border, cornerRadius: 24 }}
            >
              <View
                layout={{ width: 62, height: 100, padding: 3, borderWidth: 2, flexDirection: 'row' }}
                style={{ borderColor: theme.border, cornerRadius: 16 }}
              >
                {id !== 'dark' ? <MiniScreen theme={light.theme} /> : null}
                {id !== 'light' ? <MiniScreen theme={dark.theme} /> : null}
              </View>
              <Text fontSize={15} fontWeight={settings.scheme === id ? 'bold' : 'regular'} color={settings.scheme === id ? theme.text : theme.muted}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Group title="Text in conversations">
        <ChoiceRows
          chosen={settings.textSize}
          onChoose={(textSize) => changeSettings({ textSize })}
          choices={[
            { id: 'small', label: 'Small' },
            { id: 'normal', label: 'Normal' },
            { id: 'large', label: 'Large' },
          ]}
        />
      </Group>
      <Group title="Themes">
        <GroupRow label="When light" text={light.label} onPress={() => navigation.push('SettingsPage', { page: 'light-themes' })} />
        <GroupRow label="When dark" text={dark.label} onPress={() => navigation.push('SettingsPage', { page: 'dark-themes' })} />
      </Group>
    </Page>
  )
}

const SAMPLE: Session = { sessionId: 'sample', provider: 'claude', customTitle: 'Fix the login redirect', cwd: '/projects/website' } as Session

function SessionRows() {
  const theme = useTheme()
  const settings = useSettings()
  return (
    <Page title="Session rows">
      <Group title="Preview">
        <View isUserInteractionEnabled={false}>
          <SessionItem row={{ session: SAMPLE, machine: '', status: 'idle', time: '5m', earlier: false }} />
          <SessionItem
            row={{ session: { ...SAMPLE, provider: 'codex', customTitle: 'Add a settings page' }, machine: '', status: 'running', time: 'now', earlier: false }}
          />
        </View>
      </Group>
      <Group title="Show">
        <ToggleRow label="Agent icon" on={settings.rowIcon} onChange={(rowIcon) => changeSettings({ rowIcon })} />
        <ToggleRow label="Time of the last message" on={settings.rowTime} onChange={(rowTime) => changeSettings({ rowTime })} />
      </Group>
      <Group title="Second line">
        <ChoiceRows
          chosen={settings.rowDetail}
          onChoose={(rowDetail) => changeSettings({ rowDetail })}
          choices={[
            { id: 'none', label: 'None', text: 'Fits the most sessions.' },
            { id: 'agent', label: 'Agent and project' },
            { id: 'folder', label: 'Folder path' },
          ]}
        />
      </Group>
      <Text fontSize={13} color={theme.muted} layout={{ height: 8 }}>
        {''}
      </Text>
    </Page>
  )
}

function Chat() {
  const settings = useSettings()
  return (
    <Page title="Chat">
      <Group
        title="While the agent is running"
        footer="Hold the send button to use the other one for a single message. A queued message waits on this phone, and is sent once the turn ends and Brumby is open."
      >
        <ChoiceRows
          chosen={settings.whileRunning}
          onChoose={(whileRunning) => changeSettings({ whileRunning })}
          choices={[
            { id: 'queue', label: 'Queue', text: 'Your message waits and runs after the current turn finishes.' },
            { id: 'steer', label: 'Steer', text: 'Your message reaches the agent right away, changing what it is working on.' },
          ]}
        />
      </Group>
      <Group title="Opening conversations">
        <ToggleRow
          label="Open at your last message"
          text="Show your last message at the top with the reply below it, instead of jumping to the end."
          on={settings.openAtLastMessage}
          onChange={(openAtLastMessage) => changeSettings({ openAtLastMessage })}
        />
      </Group>
      <Group title="Tool calls">
        <ChoiceRows
          chosen={settings.toolCalls}
          onChoose={(toolCalls) => changeSettings({ toolCalls })}
          choices={[
            { id: 'all', label: 'Show all' },
            { id: 'failed', label: 'Only those that failed' },
            { id: 'none', label: 'Hide', text: 'Only messages are shown. Approvals still appear.' },
          ]}
        />
      </Group>
      {phone ? (
        <>
          <Group title="Attachments">
            <ToggleRow
              label="Resize photos"
              text="Scale attached photos to at most 2000 pixels on the longest edge. Some agents refuse larger ones."
              on={settings.resizePhotos}
              onChange={(resizePhotos) => changeSettings({ resizePhotos })}
            />
          </Group>
          <Group title="Feedback">
            <ToggleRow label="Vibrate while replies arrive" on={settings.streamHaptics} onChange={(streamHaptics) => changeSettings({ streamHaptics })} />
          </Group>
        </>
      ) : null}
    </Page>
  )
}

function NavigationTabs() {
  const settings = useSettings()
  const tabs = [
    { id: 'sessions' as const, label: 'Sessions', shown: true },
    { id: 'activity' as const, label: 'Activity', shown: settings.showActivity },
    { id: 'pulls' as const, label: 'Pull requests', shown: settings.showPulls },
    { id: 'usage' as const, label: 'Usage', shown: settings.showUsage },
  ]
  return (
    <Page title="Navigation tabs">
      <Group title="Show" footer="Sessions and Settings are always shown.">
        <ToggleRow
          icon="bell"
          label="Activity"
          text="Sessions at work or waiting for you."
          on={settings.showActivity}
          onChange={(showActivity) => changeSettings({ showActivity })}
        />
        <ToggleRow
          icon="pull"
          label="Pull requests"
          text="Reviews, pull requests and issues on GitHub."
          on={settings.showPulls}
          onChange={(showPulls) => changeSettings({ showPulls })}
        />
        <ToggleRow
          icon="usage"
          label="Usage"
          text="Tokens and estimated cost."
          on={settings.showUsage}
          onChange={(showUsage) => changeSettings({ showUsage })}
        />
      </Group>
      <Group title="Open Brumby on">
        <ChoiceRows
          chosen={tabs.find((tab) => tab.id === settings.startTab)?.shown ? settings.startTab : 'sessions'}
          onChoose={(startTab) => changeSettings({ startTab })}
          choices={tabs.filter((tab) => tab.shown)}
        />
      </Group>
    </Page>
  )
}

function KeyboardPage() {
  const settings = useSettings()
  return (
    <Page title="Keyboard">
      <Group title="Return key">
        <ChoiceRows
          chosen={settings.returnKey}
          onChoose={(returnKey) => changeSettings({ returnKey })}
          choices={[
            { id: 'newline', label: 'New line', text: 'Send with the button.' },
            { id: 'send', label: 'Send message', text: 'Return sends what you typed.' },
          ]}
        />
      </Group>
      <Group title="After sending">
        <ToggleRow label="Hide the keyboard" on={settings.hideKeyboard} onChange={(hideKeyboard) => changeSettings({ hideKeyboard })} />
      </Group>
    </Page>
  )
}

function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) ?? tag
  } catch {
    return tag
  }
}

function Voice() {
  const settings = useSettings()
  const machine = activeMachine(useStore(machines))
  const { connection } = useStore(activity)
  const [permission, setPermission] = useState<PhonePermission | null>(() => phone?.microphonePermission() ?? null)
  const [choosing, setChoosing] = useState(false)
  const languages = useMemo(
    () => [
      { id: '', label: 'The phone’s language' },
      ...(phone?.dictationLanguages() ?? []).map((id) => ({ id, label: languageName(id), detail: id })).sort((a, b) => a.label.localeCompare(b.label)),
    ],
    [],
  )
  const onPhone = phone?.canTranscribeOnDevice(settings.dictationLanguage) ?? false
  const computer = !machine
    ? 'No computer is paired.'
    : machine.scope !== 'full'
      ? 'This phone is paired read-only.'
      : connection !== 'live'
        ? 'Not connected'
        : 'The recording is sent to your computer and transcribed there. Up to two minutes.'
  return (
    <View layout={{ flex: 1 }}>
      <Page title="Voice">
        <Group>
          <ToggleRow
            label="Dictation"
            text="Shows a microphone beside the message box."
            on={settings.dictation}
            onChange={(dictation) => changeSettings({ dictation })}
          />
        </Group>
        <Group title="Transcribe on">
          <ChoiceRows
            chosen={settings.transcribeOn}
            onChoose={(transcribeOn) => changeSettings({ transcribeOn })}
            choices={[
              {
                id: 'phone',
                label: 'This phone',
                text: onPhone ? 'Audio stays on this phone and is transcribed here.' : 'This phone cannot transcribe the chosen language itself.',
              },
              { id: 'computer', label: machine?.name ?? 'Your computer', text: computer, disabled: machine?.scope !== 'full' },
            ]}
          />
        </Group>
        {settings.transcribeOn === 'phone' ? (
          <Group title="Language">
            <GroupRow
              label="Language"
              value={settings.dictationLanguage ? languageName(settings.dictationLanguage) : 'The phone’s'}
              onPress={() => setChoosing(true)}
            />
          </Group>
        ) : null}
        <Group title="Microphone access">
          <GroupRow
            icon="mic"
            label={permission === 'granted' ? 'Allowed' : permission === 'denied' ? 'Open Settings to allow it' : 'Allow microphone access'}
            {...(permission === 'granted'
              ? {}
              : {
                  onPress: () => {
                    if (permission === 'denied') openPhoneSettings()
                    else void phone?.requestMicrophonePermission().then(setPermission)
                  },
                })}
          />
        </Group>
        <Group>
          <ToggleRow
            label="Send when I stop"
            text="Sends what you said without waiting for you to read it."
            on={settings.sendAfterDictation}
            onChange={(sendAfterDictation) => changeSettings({ sendAfterDictation })}
          />
        </Group>
      </Page>
      {choosing ? (
        <ChoiceSheet
          title="Language"
          choices={languages}
          chosen={settings.dictationLanguage}
          onChoose={(dictationLanguage) => changeSettings({ dictationLanguage })}
          onClose={() => setChoosing(false)}
        />
      ) : null}
    </View>
  )
}

function Providers({ machine }: { machine: Machine }) {
  const { hiddenAgents } = useSettings()
  const { sessions } = useStore(sessionList)
  const { data, error } = useRemote<{ instances: ProviderInstanceSummary[] }>(clientFor(machine), '/api/provider')
  return (
    <Page title="Providers">
      {error ? <Notice text={`Providers could not be read. ${error}`} tone="warn" /> : null}
      {!data && !error ? <Notice text="Loading…" /> : null}
      {data ? (
        <Group
          title={`On ${machine.name}`}
          footer="Turn an agent off to leave its sessions out of the lists on this phone. A session that needs you still shows in Activity. Accounts and models are set up on the computer."
        >
          {data.instances.map((instance) => {
            const count = sessions?.filter((session) => agentId(session) === instance.id).length ?? 0
            return (
              <ToggleRow
                key={instance.id}
                icon={providerIcon(instance.provider)}
                label={instance.displayName}
                disabled={!instance.enabled}
                text={!instance.enabled ? 'Turned off on the computer' : count === 1 ? '1 recent session' : `${count} recent sessions`}
                on={instance.enabled && !hiddenAgents.includes(instance.id)}
                onChange={(on) => changeSettings({ hiddenAgents: on ? hiddenAgents.filter((id) => id !== instance.id) : [...hiddenAgents, instance.id] })}
              />
            )
          })}
        </Group>
      ) : null}
    </Page>
  )
}

function SessionsPage() {
  const settings = useSettings()
  return (
    <Page title="Sessions">
      <Group title="Order">
        <ToggleRow label="Group by project" on={settings.groupByProject} onChange={(groupByProject) => changeSettings({ groupByProject })} />
        <ToggleRow
          label="Working sessions first"
          text="Puts sessions at work, or waiting for you, in a section at the top."
          on={settings.workingFirst}
          onChange={(workingFirst) => changeSettings({ workingFirst })}
        />
      </Group>
      <Group title="Move idle sessions to Earlier">
        <ChoiceRows
          chosen={settings.earlierAfterDays}
          onChoose={(earlierAfterDays) => changeSettings({ earlierAfterDays })}
          choices={[
            { id: 1, label: 'After a day' },
            { id: 3, label: 'After 3 days' },
            { id: 7, label: 'After a week' },
            { id: 30, label: 'After a month' },
            { id: 0, label: 'Never' },
          ]}
        />
      </Group>
    </Page>
  )
}

/** Kept in step with ios/NitroUI/Siri/SessionIntents.swift. */
const ASKS = [
  ['See what is going on', '“What are my agents doing in Brumby?”'],
  ['Hear an answer', '“Read me the latest reply in Brumby.”'],
  ['Send a message', '“Tell the agent in this session to run the tests.”'],
  ['Start something new', '“Start a Brumby session to fix the login page.”'],
  ['Wait for an agent', '“Wait for the agent in this session, then read me its reply.”'],
  ['Clear one away', '“Settle this session.”'],
  ['Stop an agent', '“Stop the agent in this session.”'],
  ['Search', '“Search Brumby for login page.”'],
  ['Open a session', '“Open the login page session in Brumby.”'],
] as const

function SiriPage() {
  const { discoverable } = useSettings()
  return (
    <Page title="Siri">
      <Group
        title="Things to ask"
        footer="Siri asks before it sends, starts or stops anything, and the phone has to be unlocked. It cannot approve an agent's request: open the session and read it first."
      >
        {ASKS.map(([label, text]) => (
          <GroupRow key={label} label={label} text={text} />
        ))}
      </Group>
      <Group
        title="Outside the app"
        footer="Their titles, agents and folders are kept on this phone, in the system's own index. Turning this off removes them."
      >
        <ToggleRow
          label="Show sessions in Spotlight"
          text="Also lets Siri suggest the ones you open often."
          on={discoverable}
          onChange={(discoverable) => changeSettings({ discoverable })}
        />
      </Group>
      <Group title="While a Focus is on">
        <GroupRow label="Filter alerts" text="In the phone's settings, choose Focus, then one of yours, and add a Brumby filter." />
      </Group>
      <Group
        title="On older systems"
        footer="Asking in your own words needs Siri AI, which is a preview on iOS 27.3. Before that, use the Brumby actions in the Shortcuts app, Spotlight and the Action button."
      >
        <GroupRow label="Shortcuts" text="Look for Brumby in the Shortcuts app." />
      </Group>
    </Page>
  )
}

export function SettingsPage() {
  const { params } = useRoute() as { params: Routes['SettingsPage'] }
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const machine = activeMachine(useStore(machines))
  useColorScheme()
  switch (params.page) {
    case 'notifications':
      return <Notifications />
    case 'general':
      return <General />
    case 'views':
      return <Views />
    case 'appearance':
      return <Appearance />
    case 'rows':
      return <SessionRows />
    case 'chat':
      return <Chat />
    case 'tabs':
      return <NavigationTabs />
    case 'keyboard':
      return <KeyboardPage />
    case 'voice':
      return <Voice />
    case 'sessions':
      return <SessionsPage />
    case 'providers':
      return machine ? <Providers machine={machine} /> : null
    case 'siri':
      return <SiriPage />
    case 'light-themes':
      return <Themes scheme="light" />
    case 'dark-themes':
      return <Themes scheme="dark" />
    case 'schedules':
      return machine ? <Schedules machine={machine} onNew={() => navigation.push('NewSchedule')} /> : null
  }
}
