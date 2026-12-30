// Shared permission/approval parsing for every provider, consumed by both the
// web composer (components/MessageView.tsx) and the OpenTUI composer
// (tui/opentui/App.tsx) so the two surfaces agree on how a pending approval is
// extracted from the SSE stream and what payload it carries.
//
// Pure functions only — no React, no Node/DOM APIs — so it loads in both the
// Next.js and Bun/OpenTUI bundles.

import type { AgentProvider, SendAttachment } from './types'
import { revealRuleText } from './claudeSessionPolicy'
import { isAcpProvider } from './provider'

// A single AskUserQuestion prompt the user must answer interactively. Mirrors
// the Claude SDK AskUserQuestionInput shape (one entry per question).
export type PendingQuestionOption = { label: string; value?: string; description?: string; preview?: string }
export type PendingQuestion = {
  id?: string
  question: string
  header?: string
  multiSelect?: boolean
  allowFreeform?: boolean
  secret?: boolean
  required?: boolean
  defaultAnswers?: string[]
  externalUrl?: string
  options: PendingQuestionOption[]
}

export function initialQuestionState(questions: PendingQuestion[]) {
  const selections: Record<number, string[]> = {}
  const freeformAnswers: Record<number, string> = {}
  questions.forEach((question, index) => {
    const defaults = question.defaultAnswers ?? []
    selections[index] = question.multiSelect
      ? [...defaults]
      : defaults.filter((value) => question.options.some((option) => (option.value ?? option.label) === value))
    const freeform = defaults.filter((value) => !selections[index]!.includes(value))
    if (question.allowFreeform && freeform.length) freeformAnswers[index] = freeform.join(', ')
  })
  return { selections, freeformAnswers }
}

export type PendingQuestionAnswers = Record<string, string[]>

export type PendingElicitation = {
  mode: 'form' | 'url'
  serverName?: string
  schema?: Record<string, unknown>
}

export type PendingPermission = {
  /** Claude init explicitly advertises typed unanswered-question annotations. */
  supportsQuestionOutcomes?: boolean
  /** Local follow-up picker; answers enter the composer, never an approval RPC. */
  asyncQuestion?: boolean
  providerInstanceId?: string
  id: string
  sessionId?: string
  provider?: AgentProvider
  title: string
  detail?: string
  canApproveAlways?: boolean
  // The ask must not be approvable by a single stray keystroke (Claude SDK
  // 0.3.270's `defaultToNo`): the surface opens on its decline option and
  // offers no one-key approve shortcut. Advisory about *presentation* only —
  // the decision itself is still the user's.
  defaultToDeny?: boolean
  // Structured payload so the approval surface can show the same context the
  // native CLI does — the full command, an edit's diff, the target paths/url,
  // and the model's stated reason — instead of one ellipsized line.
  toolName?: string
  command?: string
  diff?: string
  paths?: string[]
  url?: string
  reason?: string
  // Present only for AskUserQuestion: the structured questions to render as an
  // interactive picker. When set, the surface collects answers and replies with
  // the `respondQuestion` action instead of an allow/deny permission decision.
  questions?: PendingQuestion[]
  elicitation?: PendingElicitation
  // Present only for ExitPlanMode: render a plan-approval card. `plan` is the
  // plan markdown; `allowedPrompts` are the prompt-based permissions the plan
  // needs (pre-approved when the plan is approved). Approving exits plan mode.
  plan?: string
  allowedPrompts?: string[]
  // For an MCP tool: the server serving it and where its definition came from
  // (Claude SDK 0.3.274). `name` is already escaped for display — a configured
  // server's name is untrusted text. Trust is keyed on `source`, never on the
  // name, so the label below is what a surface shows.
  mcpServer?: { name: string; source: string }
}

// "MCP · <name> · <origin>". `sdk` means a server this host registered
// in-process, which only the host can do; every other source is configuration,
// and an unknown source is treated as configuration rather than as `sdk`.
export function permissionMcpServerLabel(permission: PendingPermission): string | null {
  const server = permission.mcpServer
  if (!server) return null
  const origin = server.source === 'sdk' ? 'brumby (built-in)' : `configured · ${server.source}`
  return `MCP · ${server.name} · ${origin}`
}

export type PermissionResponse = 'once' | 'always' | 'reject'

export type PermissionOption = { response: PermissionResponse; label: string }

// Ordered decisions for an approval surface. 'always' is hidden when the
// provider can't offer a session-scoped grant for this request.
export function permissionOptionsFor(permission: PendingPermission): PermissionOption[] {
  const options: PermissionOption[] = [
    {
      response: 'once',
      label: permission.elicitation?.mode === 'url' ? 'Open & continue' : 'Allow',
    },
  ]
  if (permission.canApproveAlways !== false) options.push({ response: 'always', label: 'Always' })
  options.push({ response: 'reject', label: 'Reject' })
  return options
}

// Where the cursor opens on an approval card. A `defaultToDeny` ask is one the
// CLI says must not be approvable by a stray keystroke, so it opens on Reject;
// the digit shortcuts still reach every option, because withholding the
// decision the user wants is worse than making them confirm it.
export function defaultPermissionOptionIndex(permission: PendingPermission, options: PermissionOption[]): number {
  if (!permission.defaultToDeny) return 0
  const rejectIndex = options.findIndex((option) => option.response === 'reject')
  return rejectIndex >= 0 ? rejectIndex : 0
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function objectField(record: Record<string, unknown>, key: string): Record<string, unknown> | undefined {
  const value = record[key]
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

function codexPathLabel(value: unknown): string | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (record.type === 'path') return stringField(record, 'path')
  if (record.type === 'glob_pattern') {
    const pattern = stringField(record, 'pattern')
    return pattern ? `glob ${pattern}` : undefined
  }
  if (record.type !== 'special') return undefined
  const special = asRecord(record.value)
  if (!special) return undefined
  const subpath = stringField(special, 'subpath')
  switch (special.kind) {
    case 'root':
      return ':root'
    case 'minimal':
      return ':minimal'
    case 'project_roots':
      return subpath ? `:workspace_roots/${subpath}` : ':workspace_roots'
    case 'tmpdir':
      return ':tmpdir'
    case 'slash_tmp':
      return '/tmp'
    case 'unknown': {
      const path = stringField(special, 'path')
      if (!path) return undefined
      return subpath ? `${path}/${subpath}` : path
    }
    default:
      return undefined
  }
}

function codexPermissionRule(value: unknown): string | undefined {
  const permissions = asRecord(value)
  if (!permissions) return undefined
  const parts: string[] = []
  const network = asRecord(permissions.network)
  if (network?.enabled === true) parts.push('network')

  const fileSystem = asRecord(permissions.fileSystem)
  if (fileSystem) {
    const entries = Array.isArray(fileSystem.entries) ? fileSystem.entries : []
    for (const access of ['read', 'write', 'deny'] as const) {
      const paths = entries.flatMap((entry) => {
        const entryRecord = asRecord(entry)
        if (!entryRecord || entryRecord.access !== access) return []
        const label = codexPathLabel(entryRecord.path)
        return label ? [label] : []
      })
      if (paths.length > 0) parts.push(`${access === 'deny' ? 'deny read' : access} ${paths.join(', ')}`)
    }

    const legacyRead = Array.isArray(fileSystem.read) ? fileSystem.read.filter((entry): entry is string => typeof entry === 'string') : []
    if (legacyRead.length > 0) parts.push(`read ${legacyRead.join(', ')}`)
    const legacyWrite = Array.isArray(fileSystem.write) ? fileSystem.write.filter((entry): entry is string => typeof entry === 'string') : []
    if (legacyWrite.length > 0) parts.push(`write ${legacyWrite.join(', ')}`)
  }

  return parts.length > 0 ? parts.join('; ') : undefined
}

export function copilotPermissionSummary(permission: Record<string, unknown>): { title: string; detail?: string; canApproveAlways?: boolean } {
  const kind = stringField(permission, 'kind') ?? 'permission'
  const canApproveAlways = permission.canOfferSessionApproval === true
  const intention = stringField(permission, 'intention')
  switch (kind) {
    case 'commands':
    case 'shell':
      return { title: 'Copilot wants to run a command', detail: stringField(permission, 'fullCommandText') ?? intention, canApproveAlways }
    case 'write':
      return {
        title: 'Copilot wants to write a file',
        detail: [stringField(permission, 'fileName'), intention].filter(Boolean).join(' - ') || undefined,
        canApproveAlways,
      }
    case 'read':
    case 'path': {
      const paths = Array.isArray(permission.paths) ? permission.paths.filter((path): path is string => typeof path === 'string') : []
      return {
        title: 'Copilot wants to read files',
        detail: stringField(permission, 'path') ?? (paths.length > 0 ? paths.join(', ') : intention),
        canApproveAlways,
      }
    }
    case 'url':
      return { title: 'Copilot wants to access a URL', detail: stringField(permission, 'url') ?? intention, canApproveAlways }
    case 'mcp':
      return {
        title: 'Copilot wants to use an MCP tool',
        detail:
          [stringField(permission, 'serverName'), stringField(permission, 'toolTitle') ?? stringField(permission, 'toolName')].filter(Boolean).join(' / ') ||
          undefined,
        canApproveAlways,
      }
    case 'custom-tool':
      return {
        title: 'Copilot wants to use a tool',
        detail: [stringField(permission, 'toolName'), stringField(permission, 'toolDescription')].filter(Boolean).join(' - ') || undefined,
        canApproveAlways,
      }
    case 'memory':
      return { title: 'Copilot wants to update memory', detail: stringField(permission, 'fact') ?? stringField(permission, 'subject'), canApproveAlways }
    case 'hook':
      return { title: 'Copilot wants approval', detail: stringField(permission, 'hookMessage') ?? stringField(permission, 'toolName'), canApproveAlways }
    case 'extension-management':
      return {
        title: 'Copilot wants to manage an extension',
        detail: [stringField(permission, 'operation'), stringField(permission, 'extensionName')].filter(Boolean).join(' - ') || undefined,
        canApproveAlways,
      }
    case 'extension-permission-access':
      return { title: 'Copilot wants extension permission access', detail: stringField(permission, 'extensionName'), canApproveAlways }
    default:
      return { title: `Copilot requests ${kind} permission`, detail: intention, canApproveAlways }
  }
}

// Build a simple +/- diff body from an edit/write tool input so the approval
// surface can show what will change (lines starting with +/- are colored).
export function buildPermissionDiff(toolName: string | undefined, input: Record<string, unknown> | null): string | undefined {
  if (!input) return undefined
  const oldStr = stringField(input, 'old_string')
  const newStr = stringField(input, 'new_string')
  if (typeof oldStr === 'string' && typeof newStr === 'string') {
    const minus = oldStr
      .split('\n')
      .map((line) => `- ${line}`)
      .join('\n')
    const plus = newStr
      .split('\n')
      .map((line) => `+ ${line}`)
      .join('\n')
    return `${minus}\n${plus}`
  }
  const content = stringField(input, 'content')
  if (typeof content === 'string' && (!toolName || /write/i.test(toolName))) {
    return content
      .split('\n')
      .map((line) => `+ ${line}`)
      .join('\n')
  }
  return undefined
}

// Pull whatever structured fields a Copilot permission carries, independent of
// its `kind`. These fields only appear when relevant, so reading them all is safe.
export function copilotPermissionPayload(permission: Record<string, unknown>): Pick<PendingPermission, 'command' | 'diff' | 'paths' | 'url'> {
  const command = stringField(permission, 'fullCommandText') ?? stringField(permission, 'commandText')
  const diff = stringField(permission, 'diff')
  const url = stringField(permission, 'url')
  const rawPaths = permission.paths
  const single = stringField(permission, 'path') ?? stringField(permission, 'fileName')
  const paths = Array.isArray(rawPaths) ? rawPaths.filter((entry): entry is string => typeof entry === 'string') : single ? [single] : undefined
  return { command, diff, url, paths }
}

export function extractOpenCodePermission(payload: unknown): PendingPermission | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'opencode_event') return null
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'permission.updated') return null
  const permissionRecord = asRecord(eventRecord.properties)
  if (!permissionRecord) return null
  const id = stringField(permissionRecord, 'id')
  if (!id) return null
  const pattern = permissionRecord.pattern
  const patternText = Array.isArray(pattern)
    ? pattern.filter((entry): entry is string => typeof entry === 'string').join(', ')
    : typeof pattern === 'string'
      ? pattern
      : undefined
  const toolName = stringField(permissionRecord, 'type')
  const metadata = asRecord(permissionRecord.metadata)
  const diff = metadata ? stringField(metadata, 'diff') : undefined
  const filepath = metadata ? stringField(metadata, 'filepath') : undefined
  const metaCommand = metadata ? stringField(metadata, 'command') : undefined
  const isShell = typeof toolName === 'string' && /bash|shell|command/i.test(toolName)
  return {
    id,
    provider: 'opencode',
    toolName,
    title: stringField(permissionRecord, 'title') ?? 'Permission requested',
    detail: patternText,
    command: metaCommand ?? (isShell ? patternText : undefined),
    diff,
    paths: filepath ? [filepath] : undefined,
  }
}

export function extractOpenCodePermissionReply(payload: unknown): string | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'opencode_event') return null
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'permission.replied') return null
  const properties = asRecord(eventRecord.properties)
  return properties ? (stringField(properties, 'permissionID') ?? null) : null
}

export function extractOpenCodeQuestion(payload: unknown): PendingPermission | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'opencode_event') return null
  const event = asRecord(record.event)
  if (!event || event.type !== 'question.asked') return null
  const properties = asRecord(event.properties)
  if (!properties) return null
  const id = stringField(properties, 'id')
  const rawQuestions = Array.isArray(properties.questions) ? properties.questions : []
  if (!id || rawQuestions.length === 0) return null
  const questions = rawQuestions.flatMap((rawQuestion, index): PendingQuestion[] => {
    const question = asRecord(rawQuestion)
    const prompt = question ? stringField(question, 'question') : undefined
    if (!question || !prompt) return []
    const rawOptions = Array.isArray(question.options) ? question.options : []
    const options = rawOptions.flatMap((rawOption): PendingQuestionOption[] => {
      const option = asRecord(rawOption)
      const label = option ? stringField(option, 'label') : undefined
      if (!option || !label) return []
      return [{ label, value: label, description: stringField(option, 'description') }]
    })
    return [
      {
        id: String(index),
        header: stringField(question, 'header'),
        question: prompt,
        multiSelect: question.multiple === true,
        allowFreeform: question.custom === true,
        required: question.required !== false,
        defaultAnswers: Array.isArray(question.defaultAnswers)
          ? question.defaultAnswers.filter((value): value is string => typeof value === 'string')
          : undefined,
        externalUrl: typeof question.externalUrl === 'string' && /^https?:\/\//i.test(question.externalUrl) ? question.externalUrl : undefined,
        options,
      },
    ]
  })
  if (questions.length === 0) return null
  return {
    id,
    sessionId: stringField(properties, 'sessionID'),
    provider: 'opencode',
    toolName: 'question',
    title: questions.length === 1 ? questions[0]!.question : `OpenCode has ${questions.length} questions`,
    questions,
    canApproveAlways: false,
  }
}

export function extractOpenCodeQuestionReply(payload: unknown): string | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'opencode_event') return null
  const event = asRecord(record.event)
  if (!event || (event.type !== 'question.replied' && event.type !== 'question.rejected')) return null
  const properties = asRecord(event.properties)
  return properties ? (stringField(properties, 'requestID') ?? null) : null
}

/** The runtime's plain-language account of a shell command. It is a guess and not a safety verdict, so it is named as Copilot's. */
function copilotPermissionReason(permission: Record<string, unknown>, data: Record<string, unknown>): string | undefined {
  const summary = stringField(data, 'commandSummary')?.replace(/\s+/g, ' ').trim()
  const parts = [stringField(permission, 'intention'), summary ? `Copilot says this command: ${revealRuleText(summary)}` : undefined].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : undefined
}

export function extractCopilotPermission(payload: unknown): PendingPermission | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'copilot_event') return null
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'permission.requested') return null
  const data = asRecord(eventRecord.data)
  if (!data || data.resolvedByHook === true) return null
  const id = stringField(data, 'requestId')
  if (!id) return null
  const permission = asRecord(data.promptRequest) ?? asRecord(data.permissionRequest)
  if (!permission) return { id, provider: 'copilot', title: 'Copilot requests permission' }
  return {
    id,
    provider: 'copilot',
    toolName: stringField(permission, 'kind'),
    reason: copilotPermissionReason(permission, data),
    ...copilotPermissionSummary(permission),
    ...copilotPermissionPayload(permission),
  }
}

export function extractCopilotPermissionCompletion(payload: unknown): string | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'copilot_event') return null
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'permission.completed') return null
  const data = asRecord(eventRecord.data)
  return data ? (stringField(data, 'requestId') ?? null) : null
}

export function extractCopilotElicitation(payload: unknown): PendingPermission | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'copilot_event') return null
  const event = asRecord(record.event)
  if (!event || event.type !== 'elicitation.requested') return null
  const data = asRecord(event.data)
  if (!data) return null
  const id = stringField(data, 'requestId')
  if (!id) return null
  const mode = data.mode === 'url' ? 'url' : 'form'
  const questions = mode === 'form' ? parseMcpElicitationQuestions(data.requestedSchema, data.property_order) : undefined
  const source = stringField(data, 'elicitationSource')
  const message = stringField(data, 'message')
  return {
    id,
    provider: 'copilot',
    toolName: 'mcpServer/elicitation/request',
    title: message ?? `${source ?? 'An MCP server'} requests input`,
    detail: source ? `Requested by ${source}` : message,
    url: mode === 'url' ? stringField(data, 'url') : undefined,
    canApproveAlways: false,
    questions,
    elicitation: {
      mode,
      serverName: source,
      schema: asRecord(data.requestedSchema) ?? undefined,
    },
  }
}

export function extractCopilotElicitationCompletion(payload: unknown): string | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'copilot_event') return null
  const event = asRecord(record.event)
  if (!event || event.type !== 'elicitation.completed') return null
  const data = asRecord(event.data)
  return data ? (stringField(data, 'requestId') ?? null) : null
}

export function extractCopilotPushedAttachments(payload: unknown): SendAttachment[] {
  const record = asRecord(payload)
  if (!record || record.type !== 'copilot_event') return []
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'session.extensions.attachments_pushed') return []
  const data = asRecord(eventRecord.data)
  const rawAttachments = Array.isArray(data?.attachments) ? data.attachments : []
  return rawAttachments.flatMap((attachment, index): SendAttachment[] => {
    const attachmentRecord = asRecord(attachment)
    if (!attachmentRecord || attachmentRecord.type !== 'extension_context') return []
    const name = stringField(attachmentRecord, 'title') ?? stringField(attachmentRecord, 'name')
    const extensionId = stringField(attachmentRecord, 'extensionId')
    const capturedAt = stringField(attachmentRecord, 'capturedAt')
    if (!name || !extensionId || !capturedAt) return []
    return [
      {
        id: [
          'copilot-extension',
          extensionId,
          stringField(attachmentRecord, 'instanceId') ?? stringField(attachmentRecord, 'canvasId') ?? capturedAt,
          index,
        ].join(':'),
        type: 'extension_context',
        displayName: name,
        text: `@${name}`,
        extensionId,
        canvasId: stringField(attachmentRecord, 'canvasId'),
        instanceId: stringField(attachmentRecord, 'instanceId'),
        capturedAt,
        payload: objectField(attachmentRecord, 'payload'),
      },
    ]
  })
}

export function extractPiQuestion(payload: unknown): PendingPermission | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'pi_ui') return null
  const event = asRecord(record.event)
  if (!event || event.type !== 'question.requested') return null
  const data = asRecord(event.data)
  if (!data) return null
  const id = stringField(data, 'requestId')
  const method = stringField(data, 'method')
  const title = stringField(data, 'title')
  if (!id || !method || !title) return null
  if (method === 'interview') {
    const questions = Array.isArray(data.questions) ? (data.questions as PendingQuestion[]) : []
    if (questions.length === 0) return null
    return { id, sessionId: stringField(data, 'sessionId'), provider: 'pi', toolName: 'brumby_interview', title, questions, canApproveAlways: false }
  }
  const rawOptions = Array.isArray(data.options) ? data.options.filter((option): option is string => typeof option === 'string') : []
  const options =
    method === 'confirm'
      ? [
          { label: 'Yes', value: 'true' },
          { label: 'No', value: 'false' },
        ]
      : rawOptions.map((option) => ({ label: option, value: option }))
  const allowFreeform = method === 'input' || method === 'editor'
  return {
    id,
    sessionId: stringField(data, 'sessionId'),
    provider: 'pi',
    toolName: `extension_ui.${method}`,
    title,
    detail: stringField(data, 'message') ?? stringField(data, 'placeholder'),
    questions: [
      {
        id: 'value',
        header: method === 'confirm' ? 'Confirm' : method === 'select' ? 'Select' : 'Answer',
        question: stringField(data, 'message') ?? title,
        multiSelect: false,
        allowFreeform,
        required: true,
        options,
      },
    ],
    canApproveAlways: false,
  }
}

export function extractPiQuestionCompletion(payload: unknown): string | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'pi_ui') return null
  const event = asRecord(record.event)
  if (!event || event.type !== 'question.completed') return null
  const data = asRecord(event.data)
  return data ? (stringField(data, 'requestId') ?? null) : null
}

// Parse AskUserQuestion tool input into the structured questions the picker
// renders. Tolerant of partial/streaming input — drops malformed entries.
export function parsePendingQuestions(
  input: Record<string, unknown> | null | undefined,
  settings: { defaultAllowFreeform?: boolean } = {},
): PendingQuestion[] | undefined {
  const rawQuestions = input?.questions
  if (!Array.isArray(rawQuestions)) return undefined
  const questions: PendingQuestion[] = []
  for (const rawQuestion of rawQuestions) {
    const q = asRecord(rawQuestion)
    if (!q) continue
    const question = typeof q.question === 'string' ? q.question : ''
    if (!question) continue
    const rawOptions = Array.isArray(q.options) ? q.options : []
    const options: PendingQuestionOption[] = []
    for (const rawOption of rawOptions) {
      const o = asRecord(rawOption)
      if (!o) continue
      const label = typeof o.label === 'string' ? o.label : ''
      if (!label) continue
      options.push({
        label,
        description: typeof o.description === 'string' ? o.description : undefined,
        preview: typeof o.preview === 'string' ? o.preview : undefined,
      })
    }
    if (options.length === 0) continue
    questions.push({
      id: typeof q.id === 'string' ? q.id : undefined,
      question,
      header: typeof q.header === 'string' ? q.header : undefined,
      multiSelect: q.multiSelect === true,
      allowFreeform: q.isOther === true || settings.defaultAllowFreeform === true,
      secret: q.isSecret === true,
      options,
    })
  }
  return questions.length > 0 ? questions : undefined
}

function elicitationOption(value: unknown): PendingQuestionOption | null {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return { label: String(value), value: String(value) }
  }
  const record = asRecord(value)
  if (!record) return null
  const constant = record.const
  if (typeof constant !== 'string' && typeof constant !== 'number' && typeof constant !== 'boolean') return null
  return {
    label: stringField(record, 'title') ?? String(constant),
    value: String(constant),
    description: stringField(record, 'description'),
  }
}

export function parseMcpElicitationQuestions(schema: unknown, propertyOrder?: unknown): PendingQuestion[] | undefined {
  const root = asRecord(schema)
  const properties = root ? asRecord(root.properties) : null
  if (!properties) return undefined
  const required = new Set(Array.isArray(root?.required) ? root.required.filter((value): value is string => typeof value === 'string') : [])
  const questions: PendingQuestion[] = []
  const orderedIds = new Set<string>()
  if (Array.isArray(propertyOrder)) {
    for (const id of propertyOrder) {
      if (typeof id === 'string' && Object.hasOwn(properties, id)) orderedIds.add(id)
    }
  }
  for (const id of Object.keys(properties)) orderedIds.add(id)
  for (const id of orderedIds) {
    const rawProperty = properties[id]
    const property = asRecord(rawProperty)
    if (!property) continue
    const type = stringField(property, 'type')
    const title = stringField(property, 'title') ?? id
    const description = stringField(property, 'description')
    const rawEnum = Array.isArray(property.enum) ? property.enum : null
    const rawOneOf = Array.isArray(property.oneOf) ? property.oneOf : null
    const items = asRecord(property.items)
    const itemEnum = Array.isArray(items?.enum) ? items.enum : null
    const itemAnyOf = Array.isArray(items?.anyOf) ? items.anyOf : null
    let options = (rawEnum ?? rawOneOf ?? itemEnum ?? itemAnyOf ?? [])
      .map(elicitationOption)
      .filter((option): option is PendingQuestionOption => option !== null)
    if (type === 'boolean' && options.length === 0) {
      options = [
        { label: 'Yes', value: 'true' },
        { label: 'No', value: 'false' },
      ]
    }
    const allowFreeform = options.length === 0 && (type === 'string' || type === 'number' || type === 'integer' || !type)
    if (options.length === 0 && !allowFreeform) continue
    questions.push({
      id,
      header: title,
      question: description ?? title,
      multiSelect: type === 'array',
      allowFreeform,
      required: required.has(id),
      options,
    })
  }
  return questions.length > 0 ? questions : undefined
}

export function extractClaudePermission(payload: unknown): PendingPermission | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'claude_permission') return null
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'permission.requested') return null
  const data = asRecord(eventRecord.data)
  if (!data) return null
  const id = stringField(data, 'requestId')
  if (!id) return null
  const toolName = stringField(data, 'toolName')
  const input = asRecord(data.input)
  // AskUserQuestion is not a permission to allow/deny — it's a question to
  // answer. Surface its structured questions so the picker takes over.
  if (toolName === 'AskUserQuestion') {
    const questions = parsePendingQuestions(input, { defaultAllowFreeform: true })
    if (questions) {
      return {
        id,
        sessionId: stringField(data, 'sessionId'),
        provider: 'claude',
        toolName,
        title: questions.length === 1 ? questions[0].question : `Claude has ${questions.length} questions`,
        questions,
        supportsQuestionOutcomes: data.supportsQuestionOutcomes === true,
      }
    }
  }
  // ExitPlanMode is a plan-approval gate, not a generic allow/deny. Surface the
  // plan + the prompt-based permissions it needs so the surface can render a
  // plan-approval card (approving exits plan mode).
  if (toolName === 'ExitPlanMode') {
    const plan = input ? stringField(input, 'plan') : undefined
    const rawPrompts = input?.allowedPrompts
    const allowedPrompts = Array.isArray(rawPrompts)
      ? rawPrompts
          .map((entry) => {
            const r = asRecord(entry)
            if (!r) return undefined
            const tool = stringField(r, 'tool')
            const prompt = stringField(r, 'prompt')
            return prompt ? (tool ? `${tool}: ${prompt}` : prompt) : undefined
          })
          .filter((s): s is string => !!s)
      : undefined
    return {
      id,
      sessionId: stringField(data, 'sessionId'),
      provider: 'claude',
      toolName,
      title: 'Claude finished planning',
      plan,
      allowedPrompts: allowedPrompts && allowedPrompts.length > 0 ? allowedPrompts : undefined,
    }
  }
  const command = input ? stringField(input, 'command') : undefined
  const url = input ? stringField(input, 'url') : undefined
  const path = input ? (stringField(input, 'file_path') ?? stringField(input, 'path')) : undefined
  const diff = buildPermissionDiff(toolName, input)
  // Auto mode's safety check did not run (SDK 0.3.341 `autoModeUnchecked`): an
  // approval runs the call unchecked, so say so, open on Reject and offer no
  // always-allow rule, as for the two constraints below.
  const autoModeUnchecked = data.autoModeUnchecked === true
  const baseReason = stringField(data, 'description') ?? stringField(data, 'decisionReason') ?? stringField(data, 'blockedPath')
  const reason = autoModeUnchecked ? `Auto mode could not check this call, so it needs your review.${baseReason ? ` ${baseReason}` : ''}` : baseReason
  const detail = reason ?? command ?? path
  const suggestions = data.suggestions
  // Two presentation constraints the CLI sends with the ask (SDK 0.3.270).
  // `suppressAlwaysAllowRule` means the always-allow rule this ask would write
  // grants more than the ask itself, so the affordance must not be offered at
  // all — it outranks having suggestions to offer. `defaultToNo` means approve
  // must not be one keystroke away.
  const suppressAlwaysAllowRule = data.suppressAlwaysAllowRule === true || autoModeUnchecked
  return {
    id,
    sessionId: stringField(data, 'sessionId'),
    provider: 'claude',
    toolName,
    title: stringField(data, 'title') ?? stringField(data, 'displayName') ?? `Claude requests ${toolName ?? 'tool'} permission`,
    detail,
    command,
    url,
    diff,
    paths: path ? [path] : undefined,
    reason,
    canApproveAlways: !suppressAlwaysAllowRule && Array.isArray(suggestions) && suggestions.length > 0,
    defaultToDeny: data.defaultToNo === true || autoModeUnchecked ? true : undefined,
    mcpServer: readMcpServerProvenance(data.mcpServer),
  }
}

function readMcpServerProvenance(value: unknown): PendingPermission['mcpServer'] {
  const record = asRecord(value)
  const name = record ? stringField(record, 'name') : undefined
  const source = record ? stringField(record, 'source') : undefined
  if (!name || !source) return undefined
  return { name: revealRuleText(name), source: revealRuleText(source) }
}

export function extractClaudePermissionCompletion(payload: unknown): string | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'claude_permission') return null
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'permission.completed') return null
  const data = asRecord(eventRecord.data)
  return data ? (stringField(data, 'requestId') ?? null) : null
}

export function extractClaudeElicitation(payload: unknown): PendingPermission | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'claude_elicitation') return null
  const event = asRecord(record.event)
  if (!event || event.type !== 'elicitation.requested') return null
  const data = asRecord(event.data)
  if (!data) return null
  const id = stringField(data, 'requestId')
  if (!id) return null
  const mode = data.mode === 'url' ? 'url' : 'form'
  const questions = mode === 'form' ? parseMcpElicitationQuestions(data.requestedSchema, data.property_order) : undefined
  const serverName = stringField(data, 'displayName') ?? stringField(data, 'serverName')
  const message = stringField(data, 'message')
  return {
    id,
    sessionId: stringField(data, 'sessionId'),
    provider: 'claude',
    toolName: 'mcpServer/elicitation/request',
    title: stringField(data, 'title') ?? message ?? `${serverName ?? 'An MCP server'} requests input`,
    detail: stringField(data, 'description') ?? message,
    url: mode === 'url' ? stringField(data, 'url') : undefined,
    canApproveAlways: false,
    questions,
    elicitation: {
      mode,
      serverName,
      schema: asRecord(data.requestedSchema) ?? undefined,
    },
  }
}

export function extractClaudeElicitationCompletion(payload: unknown): string | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'claude_elicitation') return null
  const event = asRecord(record.event)
  if (!event || event.type !== 'elicitation.completed') return null
  const data = asRecord(event.data)
  return data ? (stringField(data, 'requestId') ?? null) : null
}

// Codex sends exec/patch/permission approval requests mid-turn. createCodexStream
// surfaces them as `codex_approval` frames; the user's decision is POSTed back via
// respondPermission (mapped to the codex decision vocabulary server-side).
export function extractCodexApproval(payload: unknown): PendingPermission | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'codex_approval') return null
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'approval.requested') return null
  const id = stringField(eventRecord, 'requestId')
  const method = stringField(eventRecord, 'method')
  if (!id || !method) return null
  const params = asRecord(eventRecord.params) ?? {}
  const isElicitation = method === 'mcpServer/elicitation/request'
  const elicitationMode = isElicitation && params.mode === 'url' ? 'url' : 'form'
  const questions =
    method === 'item/tool/requestUserInput'
      ? parsePendingQuestions(params)
      : isElicitation && elicitationMode === 'form'
        ? parseMcpElicitationQuestions(params.requestedSchema)
        : undefined
  const command = stringField(params, 'command')
  const cwd = stringField(params, 'cwd')
  const reason = stringField(params, 'reason')
  const requestedPermissionRule = codexPermissionRule(params.permissions)
  const additionalPermissionRule = codexPermissionRule(params.additionalPermissions)
  const paths = [cwd ? `cwd: ${cwd}` : undefined, requestedPermissionRule, additionalPermissionRule].filter(
    (entry): entry is string => typeof entry === 'string' && entry.length > 0,
  )
  const title = method.includes('commandExecution')
    ? 'Codex wants to run a command'
    : method.includes('fileChange')
      ? 'Codex wants to apply a file change'
      : method.includes('permissions')
        ? 'Codex requests additional permissions'
        : isElicitation
          ? (stringField(params, 'message') ?? 'An MCP server requests input')
          : questions
            ? questions.length === 1
              ? questions[0].question
              : `Codex has ${questions.length} questions`
            : 'Codex requests approval'
  return {
    id,
    sessionId: stringField(eventRecord, 'threadId'),
    provider: 'codex',
    toolName: method,
    title,
    reason: reason ?? undefined,
    command: command ?? undefined,
    paths: paths.length > 0 ? paths : undefined,
    detail: command ?? requestedPermissionRule ?? additionalPermissionRule ?? reason ?? stringField(params, 'message') ?? undefined,
    url: isElicitation ? stringField(params, 'url') : undefined,
    canApproveAlways: isElicitation ? false : true,
    questions,
    elicitation: isElicitation
      ? {
          mode: elicitationMode,
          serverName: stringField(params, 'serverName'),
          schema: asRecord(params.requestedSchema) ?? undefined,
        }
      : undefined,
  }
}

// ACP session/request_permission: envelope shape mirrors the other
// providers' `{type, event: {type, data}}` frames — see
// listPendingProviderPermissionPayloads in lib/sessionBackend.ts, which
// builds these from lib/acpClientPool.ts's pending-request queue.
export function extractAcpPermission(payload: unknown): PendingPermission | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'acp_permission') return null
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'permission.requested') return null
  const data = asRecord(eventRecord.data)
  if (!data) return null
  const id = stringField(data, 'requestId')
  if (!id) return null
  const provider = isAcpProvider(data.provider) ? data.provider : undefined
  const toolCall = asRecord(data.toolCall)
  const toolName = toolCall ? (stringField(toolCall, 'title') ?? stringField(toolCall, 'name')) : undefined
  const rawInput = toolCall ? asRecord(toolCall.rawInput) : null
  const command = rawInput ? stringField(rawInput, 'command') : undefined
  const path = rawInput ? (stringField(rawInput, 'path') ?? stringField(rawInput, 'file_path')) : undefined
  const options = Array.isArray(data.options) ? data.options : []
  const canApproveAlways = options.some((option) => asRecord(option)?.kind === 'allow_always')
  return {
    id,
    sessionId: stringField(data, 'sessionId'),
    provider,
    toolName,
    title: toolName ? `${provider === 'codex-acp' ? 'Codex' : provider === 'acp' ? 'The agent' : 'Claude'} wants to use ${toolName}` : 'Approve tool use',
    command,
    paths: path ? [path] : undefined,
    canApproveAlways,
  }
}

export function extractAcpPermissionCompletion(payload: unknown): string | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'acp_permission') return null
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'permission.completed') return null
  const data = asRecord(eventRecord.data)
  return data ? (stringField(data, 'requestId') ?? null) : null
}

// ACP elicitation/create — same envelope convention as extractAcpPermission.
export function extractAcpElicitation(payload: unknown): PendingPermission | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'acp_elicitation') return null
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'elicitation.requested') return null
  const data = asRecord(eventRecord.data)
  if (!data) return null
  const id = stringField(data, 'requestId')
  if (!id) return null
  const provider = isAcpProvider(data.provider) ? data.provider : undefined
  const mode = data.mode === 'url' ? 'url' : 'form'
  const questions = mode === 'form' ? parseMcpElicitationQuestions(data.requestedSchema, data.property_order) : undefined
  const message = stringField(data, 'message')
  return {
    id,
    sessionId: stringField(data, 'sessionId'),
    provider,
    toolName: 'elicitation/create',
    title: message ?? 'The agent requests input',
    url: mode === 'url' ? stringField(data, 'url') : undefined,
    canApproveAlways: false,
    questions,
    elicitation: {
      mode,
      schema: asRecord(data.requestedSchema) ?? undefined,
    },
  }
}

export function extractAcpElicitationCompletion(payload: unknown): string | null {
  const record = asRecord(payload)
  if (!record || record.type !== 'acp_elicitation') return null
  const eventRecord = asRecord(record.event)
  if (!eventRecord || eventRecord.type !== 'elicitation.completed') return null
  const data = asRecord(eventRecord.data)
  return data ? (stringField(data, 'requestId') ?? null) : null
}

// Convenience: try every provider's extractor in turn. Returns the pending
// permission a frame describes, or null.
export function extractPendingPermission(payload: unknown): PendingPermission | null {
  return (
    extractOpenCodeQuestion(payload) ??
    extractOpenCodePermission(payload) ??
    extractPiQuestion(payload) ??
    extractCopilotElicitation(payload) ??
    extractCopilotPermission(payload) ??
    extractClaudeElicitation(payload) ??
    extractClaudePermission(payload) ??
    extractCodexApproval(payload) ??
    extractAcpElicitation(payload) ??
    extractAcpPermission(payload)
  )
}

export function extractPendingPermissions(payloads: unknown[], fallback: { sessionId: string; provider: AgentProvider }): PendingPermission[] {
  return payloads.flatMap((payload) => {
    const permission = extractPendingPermission(payload)
    return permission
      ? [
          {
            ...permission,
            provider: permission.provider ?? fallback.provider,
            sessionId: permission.sessionId ?? fallback.sessionId,
          },
        ]
      : []
  })
}

// Convenience: try every provider's "this permission was resolved" extractor.
// Returns the resolved permission id, or null.
export function extractPermissionReply(payload: unknown): string | null {
  return (
    extractOpenCodeQuestionReply(payload) ??
    extractOpenCodePermissionReply(payload) ??
    extractPiQuestionCompletion(payload) ??
    extractCopilotElicitationCompletion(payload) ??
    extractCopilotPermissionCompletion(payload) ??
    extractClaudeElicitationCompletion(payload) ??
    extractClaudePermissionCompletion(payload) ??
    extractAcpElicitationCompletion(payload) ??
    extractAcpPermissionCompletion(payload)
  )
}
