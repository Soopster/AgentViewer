// A bundled plugin that sets `inAppTools` has its tools served to in-app Claude sessions
// by an in-process MCP server. Calls go through the plugin host, so arguments, enablement
// and deadlines are checked exactly as they are for the stdio bridge.
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { PLUGIN_MANIFESTS } from './plugins/catalog'
import { applyPluginSettings, isPluginEnabled } from './plugins/enablement'
import { pluginToolFullName, type PluginToolField } from './plugins/pluginTools'
import { readPluginSettingsFile } from './plugins/settingsFile'
import type { PluginManifest } from './plugins/types'

function fieldSchema(field: PluginToolField) {
  let schema: z.ZodType
  if (field.t === 'string') {
    let text = z.string()
    if (field.min !== undefined) text = text.min(field.min)
    if (field.max !== undefined) text = text.max(field.max)
    schema = text
  } else if (field.t === 'number') {
    let number = field.int ? z.number().int() : z.number()
    if (field.min !== undefined) number = number.min(field.min)
    if (field.max !== undefined) number = number.max(field.max)
    schema = number
  } else if (field.t === 'boolean') schema = z.boolean()
  else schema = z.enum(field.values as [string, ...string[]])
  if (field.description) schema = schema.describe(field.description)
  return field.optional ? schema.optional() : schema
}

export function createClaudePluginMcpServers(context: { getSessionId(): string; getCwd(): string | undefined }) {
  applyPluginSettings(readPluginSettingsFile())
  const manifests = (PLUGIN_MANIFESTS as readonly PluginManifest[]).filter(
    (manifest) => manifest.inAppTools && manifest.tools?.length && isPluginEnabled(manifest.id),
  )
  return Object.fromEntries(
    manifests.map((manifest) => [
      `brumby-${manifest.id}`,
      createSdkMcpServer({
        name: `brumby-${manifest.id}`,
        tools: manifest.tools!.map((spec) => {
          const name = pluginToolFullName(manifest.id, spec.name)
          return tool(
            name,
            spec.description,
            Object.fromEntries(Object.entries(spec.fields).map(([key, field]) => [key, fieldSchema(field)])),
            async (args: Record<string, unknown>) => {
              const { pluginBehaviorHost } = await import('./plugins/serverBehaviors')
              const sessionId = context.getSessionId()
              const result = await pluginBehaviorHost().callTool(name, args, undefined, {
                cwd: context.getCwd(),
                ...(sessionId ? { session: { provider: 'claude' as const, sessionId } } : {}),
              })
              return { content: [{ type: 'text' as const, text: result.text }], ...(result.isError ? { isError: true } : {}) }
            },
            spec.scope === 'read' ? { annotations: { readOnlyHint: true } } : {},
          )
        }),
      }),
    ]),
  )
}
