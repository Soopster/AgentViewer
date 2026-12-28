import type { PickedImage } from 'app-appplatform'
import { Keyboard, LongPressGestureRecognizer, Text, TextInput, View, type TextInputRef } from 'nitro-ui-renderer'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getProviderManifest } from '../../../lib/extensions/providers/catalog'
import type { SendAttachment, Session, SessionModelInfo } from '../../../lib/types'
import type { Client } from '../api/client'
import type { Machine } from '../api/pairing'
import { sendTurn, sessionKey, sessionPath, steerTurn, stopTurn, type ModelChoice } from '../api/session'
import { phone } from '../state/phone'
import { addToQueue, hold, queue, release, removeFromQueue } from '../state/queue'
import { useSettings } from '../state/settings'
import { useStore } from '../state/store'
import { useDictation } from '../state/useDictation'
import { useRemote } from '../state/useRemote'
import { Pressable, useTap } from '../ui/Button'
import { Glass } from '../ui/Glass'
import { Icon, type IconName } from '../ui/Icon'
import { Notice } from '../ui/Notice'
import { ChoiceSheet, Sheet } from '../ui/Sheet'
import { useTheme } from '../ui/theme'

/** The computer refuses a request body over 10 MB. */
const MAX_PHOTO_CHARACTERS = 9_000_000
const MAX_PHOTOS = 6
const LONGEST_EDGE = 2000

/** The text box does not grow by itself, so its lines are estimated from its length. */
function lineCount(text: string): number {
  return text.trim() ? text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 36)), 0) : 0
}

function RoundButton({ icon, color, background, disabled = false, onPress, onHold }: { icon: IconName; color?: string; background?: string; disabled?: boolean; onPress: () => void; onHold?: () => void }) {
  const theme = useTheme()
  const tap = useTap(onPress, disabled)
  const latest = useRef({ onHold, disabled })
  useLayoutEffect(() => { latest.current = { onHold, disabled } })
  const press = useMemo(() => {
    const recognizer = new LongPressGestureRecognizer()
    let held = false
    // It reports the start, every move and the end of one press.
    recognizer.onLongPress = () => {
      if (held) return
      held = true
      setTimeout(() => { held = false }, 1000)
      if (!latest.current.disabled) latest.current.onHold?.()
    }
    return [recognizer]
  }, [])
  return (
    <View gestureRecognizers={onHold ? [...tap, ...press] : tap} layout={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }} style={{ background: background ? (disabled ? theme.raised : background) : '#00000000', cornerRadius: 19 }}>
      <Icon name={icon} size={20} color={disabled ? theme.muted : color ?? theme.muted} />
    </View>
  )
}

function Pick({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} layout={{ height: 38, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
      <Text fontSize={14} fontWeight="medium" color={theme.muted} numberOfLines={1} iosRenderer="core-text" layout={{ flexShrink: 1 }}>{label}</Text>
      <Icon name="down" size={13} color={theme.muted} />
    </Pressable>
  )
}

const EFFORT = { off: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' } as const
type Command = { command: string; description: string }

export function Composer({ machine, client, session, running, onNotice, onSend, onSession }: {
  machine: Machine; client: Client; session: Session; running: boolean
  onNotice: (text: string | null) => void
  onSend: () => void
  /** The agent took the first message of a new session, and may have named it. */
  onSession: (sessionId?: string) => void
}) {
  const theme = useTheme()
  const settings = useSettings()
  const input = useRef<TextInputRef>(null)
  const draft = useRef('')
  const [lines, setLines] = useState(0)
  const [slash, setSlash] = useState<string | null>(null)
  const [photos, setPhotos] = useState<readonly PickedImage[]>([])
  const [sending, setSending] = useState(false)
  const [choice, setChoice] = useState<ModelChoice>({})
  const [sheet, setSheet] = useState<'model' | 'effort' | null>(null)
  const [asked, setAsked] = useState(false)
  const models = useRemote<{ models: SessionModelInfo[]; currentModel: string | null }>(client, asked ? sessionPath(session, 'models') : null)
  const [wantsCommands, setWantsCommands] = useState(false)
  const commands = useRemote<{ commands: Command[] }>(client, wantsCommands ? sessionPath(session, 'commands', { known: 1 }) : null)
  const waiting = useStore(queue).filter(item => item.machine === machine.id && sessionKey(item.session) === sessionKey(session))
  const leaving = useRef(new AbortController())
  useEffect(() => {
    const abort = new AbortController()
    leaving.current = abort
    return () => abort.abort()
  }, [])
  const tell = (reason: unknown) => { if (!leaving.current.signal.aborted) onNotice(reason instanceof Error ? reason.message : String(reason)) }

  const noted = (text: string) => {
    draft.current = text
    setLines(lineCount(text))
    const typing = /^\/\S*$/.test(text) ? text.slice(1).toLowerCase() : null
    setSlash(typing)
    if (typing !== null) setWantsCommands(true)
  }
  const write = (text: string) => { input.current?.setText(text); noted(text) }

  const before = useRef('')
  const dictation = useDictation(client, text => write(before.current + text), problem => {
    if (problem) onNotice(problem)
    else if (settings.sendAfterDictation && draft.current.trim() && draft.current !== before.current) send(false)
  })
  const dictate = () => {
    onNotice(null)
    if (dictation.state === 'listening') { dictation.stop(); return }
    before.current = draft.current.trim() ? `${draft.current.trimEnd()} ` : ''
    void Keyboard.dismiss()
    dictation.start()
  }

  const canAttach = phone !== null && (getProviderManifest(session.provider ?? 'claude').attachments?.types.some(type => type === 'blob') ?? false)
  const attach = () => {
    if (!phone) return
    onNotice(null)
    phone.pickImages(MAX_PHOTOS - photos.length, settings.resizePhotos ? LONGEST_EDGE : 0).then(picked => {
      if (leaving.current.signal.aborted || !picked.length) return
      const next = [...photos, ...picked]
      if (next.reduce((sum, photo) => sum + photo.data.length, 0) > MAX_PHOTO_CHARACTERS) { onNotice(settings.resizePhotos ? 'Those photos are too large to send together. Add fewer.' : 'Those photos are too large to send. Turn on “Resize photos” in Settings, Chat, or add fewer.'); return }
      setPhotos(next)
    }).catch(tell)
  }

  /** `other` uses the way of sending to a working agent that is not the one in Settings. */
  function send(other: boolean) {
    const message = draft.current.trim()
    if (!message || sending || dictation.state === 'transcribing') return
    if (dictation.state === 'listening') { dictation.stop(); return }
    onNotice(null)
    onSend()
    if (settings.hideKeyboard) void Keyboard.dismiss()
    const attachments = photos.map((photo, index): SendAttachment => ({ id: `${Date.now()}-${index}`, type: 'blob', mimeType: photo.mimeType, data: photo.data, displayName: photo.name }))
    const clear = () => {
      // Whatever was typed while the message was on its way is kept.
      if (draft.current.trim() === message) write('')
      setPhotos(held => held === photos ? [] : held)
    }
    // A turn at work takes text only, so photos wait for the next one.
    if (running && (attachments.length > 0 || (settings.whileRunning === 'queue') !== other)) {
      addToQueue(machine.id, session, message, attachments, choice)
      clear()
      return
    }
    setSending(true)
    const request = running
      ? steerTurn(client, session, message).then(delivered => {
        if (!delivered) throw new Error('This agent cannot take a message while it works. Hold the send button to queue it instead.')
        clear()
      })
      : sendTurn(client, session, message, {
        signal: leaving.current.signal, attachments, choice,
        onAccepted: () => { clear(); setSending(false); onSession() },
        onSession,
      })
    request.catch(tell).finally(() => setSending(false))
  }

  const model = models.data?.models.find(held => held.value === (choice.model ?? models.data?.currentModel))
  const efforts = model?.supportedEffortLevels ?? []
  const typed = slash === null ? [] : (commands.data?.commands ?? []).filter(({ command }) => command.replace(/^\//, '').toLowerCase().startsWith(slash)).slice(0, 5)
  const hasDraft = lines > 0
  const listening = dictation.state === 'listening'
  return (
    <>
      {waiting.map(item => (
        <View key={item.id} layout={{ marginHorizontal: 14, marginTop: 6, padding: 12, paddingLeft: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }} style={{ background: theme.card, cornerRadius: 20 }}>
          <View layout={{ flex: 1, gap: 2 }}>
            <Text fontSize={13} fontWeight="semibold" color={item.held ? theme.warn : theme.muted} numberOfLines={3}>{item.held ? `Not sent. ${item.held}` : 'Waiting for this turn to end'}</Text>
            <Text fontSize={15} color={theme.text} numberOfLines={2}>{item.message}</Text>
          </View>
          {item.held ? <RoundButton icon="up" background={theme.primary} color={theme.onPrimary} onPress={() => release(item.id)} /> : null}
          <RoundButton icon="close" onPress={() => removeFromQueue(item.id)} />
        </View>
      ))}
      {typed.length ? (
        <View layout={{ marginHorizontal: 14, marginTop: 6, paddingVertical: 6 }} style={{ background: theme.card, cornerRadius: 22 }}>
          {typed.map(({ command, description }) => (
            <Pressable key={command} onPress={() => write(`/${command.replace(/^\//, '')} `)} layout={{ paddingHorizontal: 18, paddingVertical: 8, gap: 1 }}>
              <Text fontSize={15} fontWeight="semibold" color={theme.text} numberOfLines={1} iosRenderer="core-text">{`/${command.replace(/^\//, '')}`}</Text>
              {description ? <Text fontSize={13} color={theme.muted} numberOfLines={1} iosRenderer="core-text">{description}</Text> : null}
            </Pressable>
          ))}
        </View>
      ) : null}
      <Glass cornerRadius={28} layout={{ marginHorizontal: 14, marginTop: 6, padding: 8 }}>
        {photos.length ? (
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 4, paddingBottom: 4 }}>
            {photos.map((photo, index) => (
              <Pressable key={`${photo.name}:${index}`} onPress={() => setPhotos(photos.filter(held => held !== photo))} layout={{ height: 32, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }} style={{ background: theme.raised, cornerRadius: 16 }}>
                <Icon name="image" size={15} color={theme.text} />
                <Text fontSize={13} fontWeight="medium" color={theme.text}>{`Photo ${index + 1}`}</Text>
                <Icon name="close" size={13} color={theme.muted} />
              </Pressable>
            ))}
          </View>
        ) : null}
        <TextInput
          ref={input} multiline isUserInteractionEnabled={dictation.state === 'idle'}
          placeholder={listening ? 'Listening…' : dictation.state === 'transcribing' ? 'Transcribing on your computer…' : photos.length ? 'What about these photos?' : running ? (settings.whileRunning === 'queue' ? 'Queue a message' : 'Add to this turn') : 'Ask anything'}
          onBeforeTextChange={edit => {
            // A pasted line break stays; only the key itself sends.
            const pressed = settings.returnKey === 'send' && edit.proposedText.length === edit.text.length + 1 && edit.proposedText.split('\n').length > edit.text.split('\n').length
            if (!pressed) return edit.proposedText
            setTimeout(() => send(false), 0)
            return edit.text
          }}
          // While dictating, the text is only ever written by the dictation.
          onTextChanged={change => { if (dictation.state === 'idle') noted(change.text) }}
          layout={{ height: 20 + 22 * Math.min(6, Math.max(1, lines)), paddingVertical: 10, paddingHorizontal: 10 }}
        />
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          {canAttach ? <RoundButton icon="plus" disabled={photos.length >= MAX_PHOTOS} onPress={attach} /> : null}
          <Pick label={model?.displayName ?? choice.model ?? 'Model'} onPress={() => { setAsked(true); setSheet('model') }} />
          {efforts.length ? <Pick label={choice.effort ? EFFORT[choice.effort] : 'Effort'} onPress={() => setSheet('effort')} /> : null}
          <View layout={{ flex: 1 }} />
          {phone && settings.dictation ? <RoundButton icon={listening ? 'stop' : 'mic'} {...(listening ? { color: theme.bad } : {})} disabled={dictation.state === 'transcribing'} onPress={dictate} /> : null}
          {running && !hasDraft
            ? <RoundButton icon="stop" background={theme.bad} color={theme.screen} onPress={() => { onNotice(null); hold(machine.id, session, 'You stopped the turn before it.'); stopTurn(client, session).catch(tell) }} />
            : <RoundButton icon="up" background={theme.primary} color={theme.onPrimary} disabled={sending || !hasDraft} onPress={() => send(false)} {...(running ? { onHold: () => send(true) } : {})} />}
        </View>
      </Glass>
      {sheet === 'model' && !models.data ? <Sheet title="Model" onClose={() => setSheet(null)}><Notice text={models.error ? `Models could not be read. ${models.error}` : 'Loading…'} tone={models.error ? 'warn' : 'muted'} /></Sheet> : null}
      {sheet === 'model' && models.data ? <ChoiceSheet title="Model" choices={models.data.models.map(held => ({ id: held.value, label: held.displayName }))} chosen={choice.model ?? models.data.currentModel ?? ''} onChoose={value => setChoice({ model: value })} onClose={() => setSheet(null)} /> : null}
      {sheet === 'effort' ? <ChoiceSheet title="Effort" choices={efforts.map(id => ({ id, label: EFFORT[id] }))} chosen={choice.effort ?? ''} onChoose={id => setChoice(held => ({ ...held, effort: efforts.find(level => level === id) }))} onClose={() => setSheet(null)} /> : null}
    </>
  )
}
