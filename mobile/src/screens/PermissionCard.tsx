import { Linking } from 'nitro-links'
import { View } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { codeLanguageFromPath } from '../../../lib/codeLanguages'
import {
  initialQuestionState,
  permissionMcpServerLabel,
  permissionOptionsFor,
  type PendingPermission,
  type PendingQuestionAnswers,
  type PermissionResponse,
} from '../../../lib/permissions'
import { collectQuestionAnswers } from '../../../lib/questionnaire'
import type { Client } from '../api/client'
import { useDisplay } from '../state/display'
import { Button } from '../ui/Button'
import { Evidence, type Part } from '../ui/Evidence'
import { Icon } from '../ui/Icon'
import { Text, TextInput } from '../ui/Text'
import { useTheme } from '../ui/theme'

/** Everything the request carries, in the order it matters. */
function evidence(permission: PendingPermission): Part[] {
  const { reason, command, plan, detail, paths, url, diff, allowedPrompts } = permission
  const said = new Set<string>()
  const parts: Part[] = []
  const add = (text: string | undefined, part: (text: string) => Part) => {
    if (!text?.trim() || said.has(text)) return
    said.add(text)
    parts.push(part(text))
  }
  const plain = (text: string): Part => ({ kind: 'text', text })
  add(reason, plain)
  if (command) add(command, (text) => ({ kind: 'code', text, language: 'bash' }))
  else add(plan ?? detail, plan ? plain : (text) => ({ kind: 'code', text, language: '' }))
  add(paths?.join('\n'), (text) => ({ kind: 'code', text, language: '' }))
  add(url, (text) => ({ kind: 'code', text, language: '' }))
  add(diff, (text) => ({ kind: 'diff', text, language: codeLanguageFromPath(paths?.[0] ?? detail ?? '') }))
  add(allowedPrompts?.length ? `Also allows:\n${allowedPrompts.join('\n')}` : undefined, plain)
  return parts
}

export function PermissionCard({
  client,
  permission,
  more,
  busy,
  onAnswer,
}: {
  client: Client
  permission: PendingPermission
  more: number
  busy: boolean
  onAnswer: (answer: PermissionResponse | PendingQuestionAnswers) => void
}) {
  const theme = useTheme()
  const { keys } = useDisplay()
  const questions = permission.questions ?? []
  const [selections, setSelections] = useState(() => initialQuestionState(questions).selections)
  const [freeform, setFreeform] = useState(() => initialQuestionState(questions).freeformAnswers)
  const [at, setAt] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const server = permissionMcpServerLabel(permission)
  const parts = useMemo(() => evidence(permission), [permission])
  const question = questions[at]

  const finish = () => {
    const { answers, missingIndex } = collectQuestionAnswers(questions, selections, freeform)
    if (missingIndex !== null) {
      setAt(missingIndex)
      setProblem('This question needs an answer.')
      return
    }
    onAnswer(answers)
  }
  const respond = (response: PermissionResponse) => {
    const url = permission.elicitation?.mode === 'url' ? permission.url : undefined
    if (response === 'reject' || !url) {
      onAnswer(response)
      return
    }
    if (!/^https:\/\//i.test(url)) {
      setProblem('That is not a secure web address, so it was not opened.')
      return
    }
    Linking.openURL(url).then(
      () => onAnswer(response),
      () => setProblem('The page could not be opened.'),
    )
  }

  return (
    <View
      layout={{ marginHorizontal: 14, marginTop: 6, padding: 18, gap: 12, borderWidth: 1 }}
      style={{ background: theme.screen, borderColor: theme.warn, cornerRadius: 26 }}
    >
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Icon name="alert" size={20} color={theme.warn} />
        <Text heading fontSize={17} fontWeight="semibold" color={theme.text} layout={{ flex: 1 }}>
          {permission.title}
        </Text>
      </View>
      {server ? (
        <Text fontSize={13} color={theme.muted}>
          {server}
        </Text>
      ) : null}
      {parts.length ? <Evidence client={client} parts={parts} height={keys ? 150 : 260} /> : null}
      {question ? (
        <View layout={{ gap: 8 }}>
          <Text fontSize={16} color={theme.text}>
            {questions.length > 1 ? `${at + 1} of ${questions.length}. ${question.question}` : question.question}
          </Text>
          {question.options.map((option) => {
            const value = option.value ?? option.label
            const chosen = selections[at]?.includes(value) ?? false
            return (
              <Button
                key={value}
                label={`${chosen ? '● ' : ''}${option.label}`}
                tone={chosen ? 'primary' : 'plain'}
                disabled={busy}
                onPress={() =>
                  setSelections((held) => {
                    const now = held[at] ?? []
                    return { ...held, [at]: question.multiSelect ? (chosen ? now.filter((one) => one !== value) : [...now, value]) : [value] }
                  })
                }
              />
            )
          })}
          {question.allowFreeform || question.options.length === 0 ? (
            question.secret ? (
              <Text fontSize={14} color={theme.muted}>
                This asks for a secret. Answer it on your computer.
              </Text>
            ) : (
              <TextInput
                key={at}
                defaultValue={freeform[at] ?? ''}
                placeholder="Type an answer"
                onTextChanged={(change) => setFreeform((held) => ({ ...held, [at]: change.text }))}
                layout={{ height: 48, paddingHorizontal: 18 }}
                style={{ background: theme.card, cornerRadius: 24 }}
              />
            )
          ) : null}
        </View>
      ) : null}
      {problem ? (
        <Text fontSize={14} color={theme.bad}>
          {problem}
        </Text>
      ) : null}
      {more ? <Text fontSize={13} color={theme.muted}>{`${more} more waiting after this`}</Text> : null}
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {question ? (
          <>
            {at > 0 ? <Button label="Back" disabled={busy} onPress={() => setAt(at - 1)} /> : null}
            <Button
              label={busy ? 'Sending…' : at < questions.length - 1 ? 'Next' : 'Submit'}
              tone="primary"
              grow
              disabled={busy}
              onPress={() => {
                setProblem(null)
                if (at < questions.length - 1) setAt(at + 1)
                else finish()
              }}
            />
          </>
        ) : (
          permissionOptionsFor(permission).map((option) => (
            <Button
              key={option.response}
              label={option.label}
              grow
              disabled={busy}
              // An agent can mark an ask as one not to approve in passing.
              tone={option.response === 'reject' ? 'danger' : option.response === 'once' && !permission.defaultToDeny ? 'primary' : 'plain'}
              onPress={() => respond(option.response)}
            />
          ))
        )}
      </View>
    </View>
  )
}
