import { View } from 'nitro-ui-renderer'
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import type { Client } from '../api/client'
import { isShell, type Drawn, type Look } from '../api/look'
import type { Settings } from '../api/settings'
import { phone } from '../state/phone'
import { Pressable } from '../ui/Button'
import { CodeText } from '../ui/CodeText'
import { Icon } from '../ui/Icon'
import { Picture } from '../ui/Picture'
import { Text } from '../ui/Text'
import { useTheme } from '../ui/theme'
import { useStableEvent } from '../ui/useStableEvent'

export const SCALE: Record<Settings['textSize'], number> = { small: 0.88, normal: 1, large: 1.18 }

/** `onUse` puts text a person held in the message box; without one it can only be copied, read aloud or dragged. */
export type Entry = { drawn: Drawn; look: Look; scale: number; /** Its turn is at work and it has no result yet. */ running: boolean; toggle: () => void; /** Where pictures come from. */ client: Client; onUse?: ((text: string) => void) | undefined }
type NativeView = Parameters<NonNullable<typeof phone>['offerText']>[0]

function Offered({ text, onUse, children }: { text: string; onUse: Entry['onUse']; children: ReactNode }) {
  const view = useRef<NativeView | null>(null)
  const use = useStableEvent((held: string) => onUse?.(held))
  const canUse = onUse !== undefined
  useLayoutEffect(() => { if (view.current) phone?.offerText(view.current, text, canUse, use) }, [text, canUse, use])
  const ref = useMemo(() => (next: NativeView | null) => { view.current = next }, [])
  return <View {...{ ref } as object}>{children}</View>
}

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

export function EntryView({ entry }: { entry: Entry }) {
  const { drawn, onUse } = entry
  const text = drawn.type === 'row' && (drawn.row.kind === 'user' || drawn.row.kind === 'text' || drawn.row.kind === 'heading' || drawn.row.kind === 'code') ? drawn.row.text : null
  return text === null ? <Row entry={entry} /> : <Offered text={text} onUse={onUse}><Row entry={entry} /></Offered>
}

function Row({ entry }: { entry: Entry }) {
  const theme = useTheme()
  const { drawn, look, scale, running, toggle, client } = entry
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
    // The end of the conversation says what is running now.
    const mark = drawn.state === 'running' && running ? null : status(drawn.state)
    return (
      <Pressable onPress={toggle} value={drawn.open ? 'Expanded' : 'Collapsed'}>
        <View layout={{ minHeight: 44, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Icon name="steps" size={18} color={mark?.color ?? theme.muted} />
          <Text fontSize={15 * scale} color={theme.muted} layout={{ flexShrink: 1 }}>{drawn.text}</Text>
          {mark ? <Text fontSize={13} color={mark.color} numberOfLines={1} iosRenderer="core-text">{mark.text}</Text> : null}
          <Icon name={drawn.open ? 'down' : 'right'} size={14} color={theme.faint} />
        </View>
      </Pressable>
    )
  }
  const { row, lead, open } = drawn
  const reply = lead ? look.replyMarker : ''
  switch (row.kind) {
    case 'image': return <Picture client={client} path={row.path} />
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
    case 'heading': return <Marked mark={reply} color={markColor(theme.good)} inset={inset} pad={pad}><Text heading fontSize={18 * scale} fontWeight="bold" color={theme.text} layout={{ paddingTop: look.dense ? 2 : 6 }}>{row.text}</Text></Marked>
    case 'text': return <Marked mark={reply} color={markColor(theme.good)} inset={inset} pad={pad}><Text fontSize={17 * scale} lineHeight={Math.round((look.dense ? 23 : 25) * scale)} color={theme.text}>{row.text}</Text></Marked>
    case 'code':
      return (
        <View layout={{ marginLeft: inset ? 38 : 18, marginRight: 18, marginVertical: 6, padding: look.dense ? 12 : 16, gap: 6 }} style={{ background: theme.card, cornerRadius: look.prompt === 'bubble' ? 18 : 10 }}>
          {row.language ? <Text fontSize={12} color={theme.muted}>{row.language}</Text> : null}
          <CodeText client={client} language={row.language} text={row.text} fontSize={13 * scale} />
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
      const leads = row.agent ? <Icon name="right" size={14} color={theme.muted} /> : null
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
              {leads}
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
              {leads}
            </View>
            {preview ? <Text fontSize={13 * scale} color={theme.faint} numberOfLines={1} iosRenderer="core-text">{`└ ${preview}`}</Text> : null}
            {details}
          </Marked>
        </Pressable>
      )
    }
  }
}

/** Only these look different while a turn runs, so only they are drawn again when it starts or ends. */
export const unfinished = (drawn: Drawn) => drawn.type === 'calls' ? drawn.state === 'running' : drawn.type === 'row' && drawn.row.kind === 'tool' && drawn.row.state === 'running'

/** Everything that can change a row's height, so it can go in the row's key. See useRows. */
export function shape(drawn: Drawn): string {
  if (drawn.type !== 'row') return drawn.text
  const { row, open, lead } = drawn
  return `${lead}:${open}:${row.kind === 'tool' ? `${row.summary.length}:${row.input.length}:${row.output.length}` : row.kind === 'image' ? row.path : row.text.length}`
}
