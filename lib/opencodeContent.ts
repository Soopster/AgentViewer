import type { FilePart, Part } from '@opencode-ai/sdk'
import { openCodeAttachmentImage, openCodeAttachmentText, withOpenCodeAttachments } from './opencodeAttachments'
import type { ApiMessage, SessionMessage } from './types'

/** What an OpenCode message's parts say. The saved transcript and the live rows (lib/liveTurnRows.ts) both read it here, so they agree. */

export function normalizeTimestamp(value?: number): number | undefined {
  if (!value) return undefined
  return value < 1_000_000_000_000 ? value * 1000 : value
}

export function toIsoTimestamp(value?: number): string | undefined {
  const normalized = normalizeTimestamp(value)
  return normalized ? new Date(normalized).toISOString() : undefined
}

function stringify(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export function textBlock(text: string) {
  return { type: 'text' as const, text }
}

export function buildAssistantContent(parts: Part[]) {
  const content: Exclude<ApiMessage['content'], string> = []
  const syntheticResults: SessionMessage[] = []

  const pushSyntheticResult = (part: Part, toolUseId: string, resultContent: unknown, isError = false, attachments: FilePart[] = []) => {
    syntheticResults.push({
      type: 'user',
      uuid: `${part.messageID}:${part.id}:result`,
      session_id: part.sessionID,
      parent_tool_use_id: null,
      provider: 'opencode',
      message: {
        role: 'user',
        content: [
          withOpenCodeAttachments(
            {
              type: 'tool_result',
              tool_use_id: toolUseId,
              content: stringify(resultContent),
              is_error: isError || undefined,
            },
            attachments,
          ),
        ],
      },
      timestamp: toIsoTimestamp((part as { state?: { time?: { start?: number } } }).state?.time?.start),
    })
  }

  for (const part of parts) {
    switch (part.type) {
      case 'text':
        if (part.text.trim()) content.push(textBlock(part.text))
        break
      case 'reasoning':
        if (part.text.trim()) content.push({ type: 'thinking', thinking: part.text })
        break
      case 'tool': {
        const toolUseId = part.callID || part.id
        content.push({
          type: 'tool_use',
          id: toolUseId,
          name: part.tool,
          input: part.state.input ?? {},
        })
        if (part.state.status === 'completed' || part.state.status === 'error') {
          const attachments = (part.state as { attachments?: FilePart[] }).attachments ?? []
          pushSyntheticResult(
            part,
            toolUseId,
            part.state.status === 'completed' ? part.state.output : part.state.error,
            part.state.status === 'error',
            attachments,
          )
        }
        break
      }
      case 'patch': {
        const toolUseId = `${part.id}:patch`
        content.push({
          type: 'tool_use',
          id: toolUseId,
          name: 'FileChange',
          input: {
            status: 'completed',
            hash: part.hash,
            changes: part.files.map((path) => ({ path, kind: 'patch' })),
          },
        })
        pushSyntheticResult(part, toolUseId, {
          status: 'completed',
          files: part.files,
          hash: part.hash,
        })
        break
      }
      case 'agent': {
        const toolUseId = `${part.id}:agent`
        content.push({
          type: 'tool_use',
          id: toolUseId,
          name: 'AgentSwitch',
          input: {
            name: part.name,
            status: 'completed',
            source: part.source,
          },
        })
        pushSyntheticResult(part, toolUseId, {
          status: 'completed',
          message: `Switched to agent: ${part.name}`,
          source: part.source,
        })
        break
      }
      case 'subtask': {
        const toolUseId = `${part.id}:subtask`
        const optional = part as typeof part & {
          model?: { providerID: string; modelID: string }
          command?: string
        }
        content.push({
          type: 'tool_use',
          id: toolUseId,
          name: 'Agent',
          input: {
            description: part.description,
            prompt: part.prompt,
            subagent_type: part.agent,
            model: optional.model ? `${optional.model.providerID}/${optional.model.modelID}` : undefined,
            command: optional.command,
            status: 'launched',
          },
        })
        pushSyntheticResult(part, toolUseId, {
          status: 'completed',
          message: `Subtask launched: ${part.description}${part.agent ? ` (@${part.agent})` : ''}`,
          agent: part.agent,
          model: optional.model,
          command: optional.command,
        })
        break
      }
      case 'file': {
        content.push(textBlock(openCodeAttachmentText(part)))
        const image = openCodeAttachmentImage(part)
        if (image) content.push(image)
        break
      }
      case 'retry':
        content.push(textBlock(`Retry ${part.attempt}: ${part.error.data.message}`))
        break
      case 'compaction':
        content.push(textBlock('Context compaction completed.'))
        break
      default:
        break
    }
  }

  return {
    content: content.length > 0 ? content : '',
    syntheticResults,
  }
}
