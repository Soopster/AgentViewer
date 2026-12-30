import { useNavigation, type SplitNavigationProp } from 'nitro-ui-navigation'
import { View } from 'nitro-ui-renderer'
import { useState } from 'react'
import type { Session } from '../../../lib/types'
import type { Client } from '../api/client'
import { createSession, forkSession, moveSession, renameSession } from '../api/session'
import type { Routes } from '../routes'
import { refreshSessions } from '../state/activity'
import { phone } from '../state/phone'
import { Button } from '../ui/Button'
import { GroupRow } from '../ui/Group'
import { sessionTitle } from '../ui/labels'
import { Notice } from '../ui/Notice'
import { Sheet } from '../ui/Sheet'
import { TextInput } from '../ui/Text'
import { useTheme } from '../ui/theme'

/** Eight in the morning of the next day. */
function tomorrow(): number {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(8, 0, 0, 0)
  return date.getTime()
}

export function SessionMenu({
  machine,
  client,
  session,
  canAct,
  answer,
  view,
  onView,
  onRenamed,
  onClose,
}: {
  machine: string
  client: Client
  session: Session
  canAct: boolean
  /** The newest answer, to read aloud. */ answer?: string
  view?: string
  onView?: () => void
  onRenamed?: (title: string) => void
  onClose: () => void
}) {
  const theme = useTheme()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const [renaming, setRenaming] = useState(false)
  const [title, setTitle] = useState(sessionTitle(session))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const run = (work: Promise<unknown>, then: () => void) => {
    setBusy(true)
    setProblem(null)
    work.then(
      () => {
        void refreshSessions()
        then()
      },
      (reason: unknown) => {
        setBusy(false)
        setProblem(reason instanceof Error ? reason.message : String(reason))
      },
    )
  }
  const open = (work: Promise<Session>) => {
    let next: Session | undefined
    run(
      work.then((made) => {
        next = made
      }),
      () => navigation.replace('Conversation', { machine, session: next! }),
    )
  }
  const { inbox } = session
  const snoozed = (inbox?.snoozedUntil ?? 0) > Date.now()
  if (renaming) {
    return (
      <Sheet title="Rename" height={0.4} onClose={onClose}>
        {problem ? <Notice text={problem} tone="bad" /> : null}
        <TextInput
          defaultValue={title}
          onTextChanged={(change) => setTitle(change.text)}
          name="Session name"
          layout={{ height: 50, paddingHorizontal: 18 }}
          style={{ background: theme.card, cornerRadius: 25 }}
        />
        <Button
          label={busy ? 'Saving…' : 'Save'}
          tone="primary"
          disabled={busy || !title.trim()}
          onPress={() =>
            run(renameSession(client, session, title.trim()), () => {
              onRenamed?.(title.trim())
              onClose()
            })
          }
        />
      </Sheet>
    )
  }
  return (
    <Sheet title={busy ? 'One moment…' : sessionTitle(session)} height={0.6} onClose={onClose}>
      {problem ? <Notice text={problem} tone="bad" /> : null}
      <View layout={{ paddingVertical: 4 }} style={{ background: theme.card, cornerRadius: 26 }}>
        {view && onView ? <GroupRow icon="palette" label="View" value={view} onPress={onView} /> : null}
        {phone && answer ? (
          <GroupRow
            acts
            icon="speaker"
            label={phone.isReadingAloud() ? 'Stop reading' : 'Read the answer aloud'}
            onPress={() => {
              if (phone!.isReadingAloud()) phone!.stopReadingAloud()
              else phone!.readAloud(answer)
              onClose()
            }}
          />
        ) : null}
        {session.cwd ? (
          <GroupRow
            icon="changes"
            label="Changed files"
            onPress={() => {
              onClose()
              navigation.push('Changes', { machine, cwd: session.cwd! })
            }}
          />
        ) : null}
        {canAct ? (
          <>
            <GroupRow acts icon="compose" label="New session here" disabled={busy} onPress={() => open(createSession(client, session))} />
            <GroupRow acts icon="fork" label="Fork" disabled={busy} onPress={() => open(forkSession(client, session))} />
            <GroupRow acts icon="pencil" label="Rename" disabled={busy} onPress={() => setRenaming(true)} />
            <GroupRow
              acts
              icon="pin"
              label={inbox?.pinnedAt ? 'Unpin' : 'Pin'}
              disabled={busy}
              onPress={() => run(moveSession(client, session, inbox?.pinnedAt ? 'unpin' : 'pin'), onClose)}
            />
            <GroupRow
              acts
              icon="clock"
              label={snoozed ? 'End snooze' : 'Snooze until tomorrow'}
              disabled={busy}
              onPress={() => run(moveSession(client, session, snoozed ? 'unsnooze' : 'snooze', snoozed ? undefined : tomorrow()), onClose)}
            />
            <GroupRow
              acts
              icon="archive"
              label={inbox?.settledAt ? 'Reopen' : 'Settle'}
              disabled={busy}
              onPress={() => run(moveSession(client, session, inbox?.settledAt ? 'reopen' : 'settle'), onClose)}
            />
          </>
        ) : null}
      </View>
    </Sheet>
  )
}
