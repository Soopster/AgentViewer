import { useNavigation, type SplitNavigationProp } from 'nitro-ui-navigation'
import { View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { describeSchedule, formatCountdown } from '../../../lib/schedules/describe'
import type { Schedule, ScheduleRun, ScheduleTrigger } from '../../../lib/schedules/types'
import type { Session } from '../../../lib/types'
import type { Machine } from '../api/pairing'
import type { Routes } from '../routes'
import { sessionList } from '../state/activity'
import { activeMachine, clientFor, machines } from '../state/machines'
import { createStore, useStore } from '../state/store'
import { useRemote } from '../state/useRemote'
import { Button } from '../ui/Button'
import { GlassButton } from '../ui/Glass'
import { Group, GroupRow, Page } from '../ui/Group'
import { ago, sessionPlace } from '../ui/labels'
import { Notice } from '../ui/Notice'
import { ChoiceSheet, Sheet, type Choice } from '../ui/Sheet'
import { Text, TextInput } from '../ui/Text'
import { useTheme } from '../ui/theme'

type Listed = Schedule & { recentRuns: ScheduleRun[] }
/** Goes up when a task is created, so the list behind the form reads again. */
const changes = createStore(0)

const clock = (hour: number) => `${hour % 12 || 12}:00 ${hour < 12 ? 'am' : 'pm'}`
const REPEATS: ReadonlyArray<Choice & { timed: boolean; trigger: (hour: number) => ScheduleTrigger }> = [
  { id: 'hourly', label: 'Every hour', timed: false, trigger: () => ({ kind: 'every', amount: 1, unit: 'h' }) },
  { id: 'daily', label: 'Every day', timed: true, trigger: (hour) => ({ kind: 'cron', expression: `0 ${hour} * * *` }) },
  { id: 'weekdays', label: 'Every weekday', timed: true, trigger: (hour) => ({ kind: 'cron', expression: `0 ${hour} * * 1-5` }) },
  { id: 'weekly', label: 'Every Monday', timed: true, trigger: (hour) => ({ kind: 'cron', expression: `0 ${hour} * * 1` }) },
]

function when(schedule: Schedule): string {
  const { trigger } = schedule
  if (trigger.kind === 'cron') {
    const match = /^0 (\d+) \* \* (\*|1-5|1)$/.exec(trigger.expression)
    if (match) return `${{ '*': 'Every day', '1-5': 'Every weekday', '1': 'Every Monday' }[match[2]!]} at ${clock(Number(match[1]))}`
  }
  return describeSchedule(schedule)
}

function lastRun(run: ScheduleRun | undefined): string {
  if (!run) return 'Has not run yet.'
  const time = ago(run.startedAt)
  return `${{ ok: 'Ran', failed: 'Failed', skipped: 'Skipped' }[run.outcome]} ${time === 'now' ? 'just now' : `${time} ago`}.${run.error ? ` ${run.error}` : ''}`
}

export function Schedules({ machine, onNew }: { machine: Machine; onNew: () => void }) {
  const theme = useTheme()
  const client = clientFor(machine)
  const { data, error, loading, reload } = useRemote<{ schedules: Listed[] }>(client, `/api/schedules?seen=${useStore(changes)}`)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState<Listed | null>(null)
  const canAct = machine.scope === 'full'
  const act = (action: 'pause' | 'resume' | 'run-now' | 'delete', id: string) => {
    setProblem(null)
    setBusy(true)
    client
      .json('/api/schedules', { method: 'POST', body: { action, id }, timeoutMs: 90_000 })
      .catch((reason: unknown) => setProblem(reason instanceof Error ? reason.message : String(reason)))
      .finally(() => {
        setBusy(false)
        reload()
      })
  }
  return (
    <View layout={{ flex: 1 }}>
      <Page title="Scheduled tasks" action={canAct ? <GlassButton icon="plus" label="New task" onPress={onNew} /> : undefined}>
        {problem || error ? <Notice text={problem ?? `Scheduled tasks could not be read. ${error}`} tone="bad" /> : null}
        {!data && loading ? <Notice text="Loading…" /> : null}
        {data?.schedules.length === 0 ? (
          <Text fontSize={16} color={theme.muted} textAlign="center" layout={{ paddingHorizontal: 36, paddingTop: 50 }}>
            {canAct ? 'Nothing is scheduled. Add a task to have an agent start work by itself.' : 'Nothing is scheduled on this computer.'}
          </Text>
        ) : null}
        {data?.schedules.map((schedule) => (
          <Group key={schedule.id}>
            <GroupRow
              icon="clock"
              label={schedule.name}
              text={`${when(schedule)}. ${lastRun(schedule.recentRuns[0])}`}
              value={schedule.enabled ? formatCountdown(schedule.nextRunAt) : 'Paused'}
            />
            {canAct ? (
              <View layout={{ flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 10 }}>
                <Button grow label="Run now" disabled={busy} onPress={() => act('run-now', schedule.id)} />
                <Button
                  grow
                  label={schedule.enabled ? 'Pause' : 'Resume'}
                  disabled={busy}
                  onPress={() => act(schedule.enabled ? 'pause' : 'resume', schedule.id)}
                />
                {schedule.source ? null : <Button label="Delete" tone="danger" disabled={busy} onPress={() => setDeleting(schedule)} />}
              </View>
            ) : null}
          </Group>
        ))}
      </Page>
      {deleting ? (
        <Sheet title={`Delete ${deleting.name}?`} text="It will not run again. Sessions it started are kept." onClose={() => setDeleting(null)}>
          <Button
            label="Delete"
            tone="danger"
            onPress={() => {
              act('delete', deleting.id)
              setDeleting(null)
            }}
          />
          <Button label="Cancel" onPress={() => setDeleting(null)} />
        </Sheet>
      ) : null}
    </View>
  )
}

export function NewSchedule() {
  const theme = useTheme()
  const navigation = useNavigation<SplitNavigationProp<Routes>>()
  const machine = activeMachine(useStore(machines))
  const { sessions } = useStore(sessionList)
  const [name, setName] = useState('')
  const [prompt, setPrompt] = useState('')
  const [repeat, setRepeat] = useState('daily')
  const [hour, setHour] = useState(9)
  const [place, setPlace] = useState<string | null>(null)
  const [sheet, setSheet] = useState<'place' | 'repeat' | 'hour' | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const places = useMemo(() => {
    const seen = new Map<string, Session>()
    for (const session of sessions ?? []) {
      // A schedule names an agent, not a second account of it.
      if (!session.cwd || session.parentSessionId || (session.providerInstanceId && session.providerInstanceId !== session.provider)) continue
      const key = `${session.provider}:${session.cwd}`
      if (!seen.has(key)) seen.set(key, session)
    }
    return seen
  }, [sessions])
  const chosen = (place ? places.get(place) : undefined) ?? [...places.values()][0]
  const timing = REPEATS.find((item) => item.id === repeat)!
  const field = { background: theme.card, cornerRadius: 22 }
  const create = () => {
    if (!machine || !chosen) return
    setProblem(null)
    setBusy(true)
    clientFor(machine)
      .json('/api/schedules', {
        method: 'POST',
        body: {
          action: 'create',
          schedule: {
            name: name.trim(),
            prompt: prompt.trim(),
            trigger: timing.trigger(hour),
            action: { kind: 'new-session', provider: chosen.provider ?? 'claude', cwd: chosen.cwd },
          },
        },
      })
      .then(
        () => {
          changes.set(changes.get() + 1)
          navigation.goBack()
        },
        (reason: unknown) => {
          setBusy(false)
          setProblem(reason instanceof Error ? reason.message : String(reason))
        },
      )
  }
  return (
    <View layout={{ flex: 1 }}>
      <Page title="New task">
        {problem ? <Notice text={problem} tone="bad" /> : null}
        <View layout={{ marginHorizontal: 18, marginTop: 12, gap: 12, flexShrink: 0 }}>
          <TextInput placeholder="Name" onTextChanged={(change) => setName(change.text)} layout={{ height: 50, paddingHorizontal: 18 }} style={field} />
          <TextInput
            multiline
            placeholder="What should the agent do?"
            onTextChanged={(change) => setPrompt(change.text)}
            layout={{ height: 130, paddingHorizontal: 18, paddingVertical: 14 }}
            style={field}
          />
        </View>
        <Group footer="Times are the computer's. It has to be on, with Brumby running, for a task to start. Each run is a new session.">
          <GroupRow icon="agents" label="Agent and project" value={chosen ? sessionPlace(chosen) : 'None yet'} onPress={() => setSheet('place')} />
          <GroupRow icon="clock" label="Repeat" value={timing.label} onPress={() => setSheet('repeat')} />
          {timing.timed ? <GroupRow label="Time" value={clock(hour)} onPress={() => setSheet('hour')} /> : null}
        </Group>
        <View layout={{ margin: 18, flexShrink: 0 }}>
          <Button label={busy ? 'Adding…' : 'Add task'} tone="primary" disabled={busy || !name.trim() || !prompt.trim() || !chosen} onPress={create} />
        </View>
      </Page>
      {sheet === 'place' ? (
        <ChoiceSheet
          title="Agent and project"
          choices={[...places].map(([id, session]) => ({ id, label: sessionPlace(session) }))}
          chosen={place ?? [...places.keys()][0] ?? ''}
          onChoose={setPlace}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'repeat' ? <ChoiceSheet title="Repeat" choices={REPEATS} chosen={repeat} onChoose={setRepeat} onClose={() => setSheet(null)} /> : null}
      {sheet === 'hour' ? (
        <ChoiceSheet
          title="Time"
          choices={Array.from({ length: 24 }, (_, at) => ({ id: String(at), label: clock(at) }))}
          chosen={String(hour)}
          onChoose={(id) => setHour(Number(id))}
          onClose={() => setSheet(null)}
        />
      ) : null}
    </View>
  )
}
