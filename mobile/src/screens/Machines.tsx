import { useNavigation, type StackNavigationProp } from 'nitro-ui-navigation'
import { Keyboard, List, Text, TextInput, useKeyboardInset, useSafeAreaInsets, View, type ListItem, type ListRenderers, type TextInputRef } from 'nitro-ui-renderer'
import { useMemo, useRef, useState } from 'react'
import { parsePairingLink, type Machine } from '../api/pairing'
import type { Routes } from '../routes'
import { addMachine, machines, offeredLink, removeMachine, selectMachine } from '../state/machines'
import { useStore } from '../state/store'
import { Button, Pressable } from '../ui/Button'
import { Notice } from '../ui/Notice'
import { useTheme } from '../ui/theme'
import { useRows } from '../ui/useRows'

type MachineRow = { machine: Machine; active: boolean; removing: boolean; choose: () => void; askRemove: () => void; remove: () => void }
type Rows = { machine: MachineRow }

function Item({ row }: { row: MachineRow }) {
  const theme = useTheme()
  return (
    <View layout={{ marginHorizontal: 12, marginBottom: 8, padding: 14, gap: 10, borderWidth: 1 }} style={{ background: theme.card, cornerRadius: 14, borderColor: row.active ? theme.accent : theme.border }}>
      <Pressable onPress={row.choose} layout={{ gap: 4 }}>
        <Text fontSize={17} fontWeight="semibold" color={theme.text}>{row.machine.name}</Text>
        <Text fontSize={13} color={theme.muted}>{`${row.machine.origin} · ${row.machine.scope === 'full' ? 'Full control' : 'Read-only'}`}</Text>
      </Pressable>
      {row.removing
        ? <Button label="Tap again to remove" tone="danger" onPress={row.remove} />
        : <Button label="Remove" onPress={row.askRemove} />}
    </View>
  )
}
const renderers: ListRenderers<Rows> = { machine: ({ item }) => <Item row={item.data} /> }

export function Machines() {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboardInset()
  const navigation = useNavigation<StackNavigationProp<Routes>>()
  const state = useStore(machines)
  const offered = useStore(offeredLink)
  const input = useRef<TextInputRef>(null)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)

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
      .catch((reason: unknown) => { offeredLink.set(null); setError(reason instanceof Error ? reason.message : String(reason)) })
      .finally(() => setBusy(false))
  }
  // A link from outside is only an offer: any app or web page can open one.
  let offer: { host: string } | { problem: string } | null = null
  if (offered) {
    try { offer = { host: new URL(parsePairingLink(offered).origin).host } } catch (reason) { offer = { problem: reason instanceof Error ? reason.message : String(reason) } }
  }

  const items = useMemo(() => state.list.map((machine): ListItem<Rows> => ({
    type: 'machine', key: machine.id,
    data: {
      machine, active: machine.id === state.active, removing: removing === machine.id,
      choose: () => { selectMachine(machine.id); navigation.popToTop() },
      askRemove: () => setRemoving(machine.id),
      remove: () => { setRemoving(null); removeMachine(machine.id) },
    },
  })), [state, removing, navigation])
  const rows = useRows<Rows>(items, ['machine'])

  return (
    <View layout={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom + keyboard }} style={{ background: theme.screen }}>
      {state.problem ? <Notice text={state.problem} tone="bad" /> : null}
      {error ? <Notice text={error} tone="bad" /> : null}
      <List dataSource={rows} renderers={renderers} estimatedItemSize={130} layout={{ flex: 1 }} contentPadding={{ top: 12 }} />
      {offer ? (
        <View layout={{ padding: 16, gap: 10 }} style={{ background: theme.card }}>
          <Text fontSize={16} color={'host' in offer ? theme.text : theme.bad}>{'host' in offer ? `Pair this phone with ${offer.host}? Only accept a link you just made yourself.` : offer.problem}</Text>
          <View layout={{ flexDirection: 'row', gap: 10 }}>
            <Button label="Cancel" grow onPress={() => offeredLink.set(null)} />
            {'host' in offer ? <Button label={busy ? 'Pairing…' : 'Pair'} tone="primary" grow disabled={busy} onPress={() => connect(offered!)} /> : null}
          </View>
        </View>
      ) : (
        <View layout={{ padding: 16, gap: 10 }} style={{ background: theme.card }}>
          <Text fontSize={15} color={theme.muted}>On your computer open Remote access, choose Phone app, and scan the code with this phone's camera. Or paste the pairing link here.</Text>
          <TextInput ref={input} placeholder="https://…/pair#token=…" onTextChanged={change => setLink(change.text)} layout={{ minHeight: 44, padding: 12 }} style={{ background: theme.raised, cornerRadius: 10 }} />
          <Button label={busy ? 'Pairing…' : 'Pair'} tone="primary" disabled={busy || !link.trim()} onPress={() => connect(link)} />
        </View>
      )}
    </View>
  )
}
