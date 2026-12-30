import { query, type Query, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { claudeProcessSpawnOptions } from './claudeProcessSpawner'

// Keep the streaming-input iterator open for the lifetime of the query so
// the SDK doesn't tear down the subprocess while we're still issuing control
// requests. SDK 0.3 treats a returned input iterator as "input closed" and
// closes the query — pre-0.3 it kept the subprocess warm even after an empty
// generator returned. Resolved via close() on the Query, which interrupts the
// pending promise.
//
// Exported so other call sites (e.g. `readClaudeSupportedModels`) can use
// the same never-yielding prompt pattern without duplicating the helper.
/** Options that keep a model-listing CLI from starting any MCP server. */
export const CLAUDE_MODEL_LISTING_MCP_OPTIONS = { mcpServers: {}, strictMcpConfig: true } as const

export function openPrompt(): AsyncIterable<SDKUserMessage> {
  return {
    [Symbol.asyncIterator]() {
      return {
        next: () =>
          new Promise<IteratorResult<SDKUserMessage>>(() => {
            // never resolves; the query closes via q.close()
          }),
        return: () => Promise.resolve({ value: undefined as unknown as SDKUserMessage, done: true }),
      }
    },
  }
}

export function createSessionControlQuery(sessionId: string, model?: string, cwd?: string): Query {
  return query({
    prompt: openPrompt(),
    options: {
      resume: sessionId,
      // Resuming does not restore the session's directory; project commands depend on it.
      ...(cwd ? { cwd } : {}),
      // Omit when unset so the CLI resumes with whatever model the session was
      // last running — forcing a literal default here would override custom
      // deployments (Bedrock/Vertex, proxied base URLs, non-default
      // ANTHROPIC_MODEL) with a model id they may not recognize.
      ...(model ? { model } : {}),
      maxTurns: 0,
      enableFileCheckpointing: true,
      ...claudeProcessSpawnOptions(),
      // Read-only control queries (context usage, supported commands, MCP
      // toggles, dry-run rewinds — all maxTurns:0, never sending a turn). Without
      // this, resuming rewrites the session JSONL and bumps its mtime, so merely
      // *viewing* a session reorders it to the top of the list.
      persistSession: false,
      // Nothing here runs a tool (maxTurns: 0) and there is no canUseTool
      // handler to run one past, so there is no surface on which a permission
      // prompt could be answered. Say so (SDK 0.3.261) rather than leaving a
      // prompt able to park the control queue on a question nobody will see:
      // an unanswerable prompt is denied immediately with a message explaining
      // why. Rules, hooks and the permission mode still decide as before.
      permissionPrompts: 'none',
    },
  })
}
