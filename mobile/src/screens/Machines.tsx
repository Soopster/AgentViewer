import { useNavigation, useRoute, type SplitNavigationProp } from 'nitro-ui-navigation'
import { Platform } from 'nitro-ui-core'
import { Keyboard, List, useSafeAreaInsets, View, type ListItem, type ListRenderers, type TextInputRef } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { parsePairingLink, type Machine } from '../api/pairing'
import type { Routes } from '../routes'
import { addMachine, machines, offeredLink, removeMachine, selectMachine } from '../state/machines'
import { useStore } from '../state/store'
import { Button, Pressable } from '../ui/Button'
import { Header } from '../ui/Header'
import { GlassButton } from '../ui/Glass'
import { Icon } from '../ui/Icon'
import { Sheet } from '../ui/Sheet'
import { Notice } from '../ui/Notice'
import { Screen } from '../ui/Screen'
import { Text, TextInput } from '../ui/Text'
import { useTheme } from '../ui/theme'
import { estimated, useRows } from '../ui/useRows'
import { Scanner } from './Scanner'

/** The scanner is iPhone only so far. Elsewhere the phone's own camera app opens the code's link. */
const CAN_SCAN = Platform.OS === 'ios'

type MachineRow = { machine: Machine; active: boolean; choose: () => void; remove: () => void }
type Rows = { machine: MachineRow }

function Item({ row }: { row: MachineRow }) {
  const theme = useTheme()
  return (
    <View layout={{ marginHorizontal: 16, marginBottom: 10, padding: 18, gap: 14 }} style={{ background: theme.card, cornerRadius: 26 }}>
      <Pressable onPress={row.choose} selected={row.active} layout={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Icon name="computer" size={24} color={theme.text} />
        <View layout={{ flex: 1, gap: 2 }}>
          <Text fontSize={17} fontWeight="semibold" color={theme.text}>
            {row.machine.name}
          </Text>
          <Text fontSize={13} color={theme.muted}>{`${row.machine.origin} · ${row.machine.scope === 'full' ? 'Full control' : 'Read-only'}`}</Text>
        </View>
        {row.active ? <Icon name="check" size={20} color={theme.accent} /> : null}
      </Pressable>
      <Button label="Remove" onPress={row.remove} />
    </View>
  )
}
const renderers: ListRenderers<Rows> = { machine: ({ item }) => <Item row={item.data} /> }

export function Machines() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const { params } = useRoute() as { params: Routes['Machines'] }
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const state = useStore(machines)
  const offered = useStore(offeredLink)
  const input = useRef<TextInputRef>(null)
  const [link, setLink] = useState('')
  const [pairing, setPairing] = useState(params?.pairing === true)
  const [scanning, setScanning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<Machine | null>(null)

  const connect = (from: string) => {
    if (busy) return
    setBusy(true)
    setError(null)
    addMachine(from)
      .then(() => {
        offeredLink.set(null)
        input.current?.setText('')
        void Keyboard.dismiss()
        navigation.popToTop()
      })
      .catch((reason: unknown) => {
        offeredLink.set(null)
        setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => setBusy(false))
  }
  // A link from outside is only an offer: any app or web page can open one.
  let offer: { host: string } | { problem: string } | null = null
  if (offered) {
    try {
      offer = { host: new URL(parsePairingLink(offered).origin).host }
    } catch (reason) {
      offer = { problem: reason instanceof Error ? reason.message : String(reason) }
    }
  }

  const items = useMemo(
    () =>
      state.list.map((machine): ListItem<Rows> => ({
        type: 'machine',
        key: machine.id,
        data: {
          machine,
          active: machine.id === state.active,
          choose: () => {
            selectMachine(machine.id)
            navigation.popToTop()
          },
          remove: () => setRemoving(machine),
        },
      })),
    [state, navigation],
  )
  const rows = useRows<Rows>(items, ['machine'])

  return (
    <Screen>
      <Header title="Computers" onBack={() => navigation.goBack()}>
        <GlassButton icon="link" label="Pair a computer" onPress={() => setPairing(true)} />
      </Header>
      {state.problem ? <Notice text={state.problem} tone="bad" /> : null}
      {error && !pairing ? <Notice text={error} tone="bad" /> : null}
      <List
        dataSource={rows}
        renderers={renderers}
        estimatedItemSize={estimated(130)}
        layout={{ flex: 1 }}
        contentPadding={{ top: 8, bottom: insets.bottom + 16 }}
      />
      {offer ? (
        <Sheet
          title="Pair this phone?"
          onClose={() => offeredLink.set(null)}
          text={'host' in offer ? `This gives the phone access to ${offer.host}. Only accept a link you just made yourself.` : offer.problem}
        >
          {'host' in offer ? <Button label={busy ? 'Pairing…' : 'Pair'} tone="primary" disabled={busy} onPress={() => connect(offered!)} /> : null}
          <Button label="Cancel" disabled={busy} onPress={() => offeredLink.set(null)} />
        </Sheet>
      ) : pairing ? (
        <Sheet
          title="Pair a computer"
          onClose={() => setPairing(false)}
          text={
            CAN_SCAN
              ? 'On your computer open Remote access and choose Phone app. Scan the code it shows, or paste its link.'
              : "On your computer open Remote access, choose Phone app, and scan the code with this phone's camera app. Or paste the link."
          }
        >
          {CAN_SCAN ? (
            <Button
              label="Scan QR code"
              icon="scan"
              tone="primary"
              disabled={busy}
              onPress={() => {
                void Keyboard.dismiss()
                setError(null)
                setPairing(false)
                setScanning(true)
              }}
            />
          ) : null}
          <TextInput
            ref={input}
            placeholder="https://…/pair#token=…"
            onTextChanged={(change) => setLink(change.text)}
            name="Pairing link"
            layout={{ height: 50, paddingHorizontal: 20 }}
            style={{ background: theme.card, cornerRadius: 25 }}
          />
          {error ? (
            <Text fontSize={14} color={theme.bad} textAlign="center">
              {error}
            </Text>
          ) : null}
          <Button
            label={busy ? 'Pairing…' : 'Pair with link'}
            tone={CAN_SCAN ? 'plain' : 'primary'}
            disabled={busy || !link.trim()}
            onPress={() => connect(link)}
          />
        </Sheet>
      ) : removing ? (
        <Sheet
          title={`Remove ${removing.name}?`}
          text="This phone forgets its key. To use the computer again, pair it again."
          height={0.4}
          onClose={() => setRemoving(null)}
        >
          <Button
            label="Remove"
            tone="danger"
            onPress={() => {
              removeMachine(removing.id)
              setRemoving(null)
            }}
          />
          <Button label="Cancel" onPress={() => setRemoving(null)} />
        </Sheet>
      ) : null}
      {scanning ? (
        <Scanner
          onClose={() => {
            setScanning(false)
            setPairing(true)
          }}
          onLink={(found) => {
            setScanning(false)
            offeredLink.set(found)
          }}
        />
      ) : null}
    </Screen>
  )
}
