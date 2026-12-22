import { forModel, bindingKey, claudeRegistry } from './coordinatorProviderBindings'
export { resolveCoordinatorToolCall } from './coordinatorProviderBindings'
export { buildCoordinatorCopilotTools, getCoordinatorCopilotTools } from './coordinatorCopilotTools'
export { registerCoordinatorMcpServer, registerCoordinatorCopilotTools, buildCoordinatorCodexDynamicTools, unregisterCoordinatorMcpServer, getCoordinatorPiTools, registerCoordinatorPiTools, unregisterCoordinatorPiTools, unregisterCoordinatorCopilotTools, getCoordinatorCodexIdentity, registerCoordinatorCodexTools, unregisterCoordinatorCodexTools, dispatchCoordinatorCodexToolCall, getCoordinatorOpenCodeToolMask, registerCoordinatorOpenCodeTools, unregisterCoordinatorOpenCodeTools, dispatchCoordinatorOpenCodeToolCall, getCoordinatorAcpMcpServers, registerCoordinatorAcpTools, unregisterCoordinatorAcpTools, unregisterCoordinatorRunTools } from './coordinatorProviderBindings'
/**
 * In-process Coordinator tools for internally-hosted (pooled) agent sessions
 * — the SDK-tool counterpart to bin/agent-viewer-mcp.mjs's stdio tool set.
 * External CLIs reach the coordinator over stdio + HTTP; a pooled session
 * lives in this same process, so its tools call `executeExternalCoordinatorAction`
 * directly (no IPC, no fenced-block text protocol, no prompt-engineered
 * grammar to re-explain every turn).
 *
 * Every provider's native SDK has its own shape for "a locally-executed
 * custom tool," so coordinatorToolContract.mjs is the single source of truth for
 * the coord_* contract (name, fields, the coordinator action + arg mapping)
 * and each provider gets a small converter from that shared spec to its own
 * tool type — buildCoordinatorSdkTools (Claude, zod shapes), coordinatorPiTools.ts
 * (Pi, TypeBox, loaded only for a Pi session), buildCoordinatorCopilotTools (Copilot, zod objects). Codex
 * doesn't have an SDK tool type at all — see registerCoordinatorCodexTools
 * for its dynamicTools + server-request flow.
 *
 * A run's controller records only who a session is (register* in
 * coordinatorProviderBindings.ts). Each provider's client turns that into its
 * own tools when it starts or resumes the session, so coordinating one
 * provider never loads another's SDK or schema library: agentCoordination.ts
 * is on every provider's turn path and must not import this file.
 */
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk';
import { randomUUID } from 'node:crypto';
import { zodShape } from './coordinatorZodShape';
import type { ExternalProtocolIdentity } from './agentProtocol';
import { coordinatorModelResult } from './coordinatorModelResult.mjs';
import { coordinatorToolSpecsForRole } from './coordinatorToolContract.mjs';
export { COORD_FINDING_DETAIL_MAX_CHARS } from './coordinatorToolContract.mjs';
function textResult(value: unknown) {
    return {
        content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    };
}
function errorResult(error: unknown) {
    return {
        content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }],
        isError: true as const,
    };
}
// Deferred: agentCoordinationExternal.ts pulls in agentCoordination.ts, which
// pulls in sessionBackend.ts/claudePool.ts/piClient.ts/copilotClient.ts/codexClient.ts,
// which import this module at their top level to look up registered tools —
// a static import here would close that into a cycle. Node resolves a
// runtime import() after every module's own top-level body has finished
// evaluating, so this stays a leaf module for bundling purposes while still
// reaching the real dispatcher when called.
async function call(identity: ExternalProtocolIdentity, action: string, args: Record<string, unknown> = {}) {
    try {
        const { executeExternalCoordinatorAction } = await import('./agentCoordinationExternal');
        const result = await executeExternalCoordinatorAction({
            action,
            runId: identity.runId,
            agentId: identity.agentId,
            token: identity.token,
            requestId: randomUUID(),
            ...args,
        });
        return textResult(forModel(action, result));
    }
    catch (error) {
        return errorResult(error);
    }
}
/** Build the coord_* tool set bound to one participant identity (Claude Agent SDK). */
export function buildCoordinatorSdkTools(identity: ExternalProtocolIdentity) {
    return coordinatorToolSpecsForRole(identity.role).map((spec) => tool(spec.name, spec.description, zodShape(spec.fields), async (args: Record<string, any>) => call(identity, spec.action, spec.mapArgs(args))));
}
/** The bound session's tool servers. Built once per binding: the Claude pool compares the object. */
export function getCoordinatorMcpServers(sessionId: string, providerInstanceId?: string): Record<string, McpServerConfig> | undefined {
    const binding = claudeRegistry.get(bindingKey('claude', sessionId, providerInstanceId));
    if (!binding) return undefined;
    return binding.servers ??= {
        'agent-viewer': createSdkMcpServer({ name: 'agent-viewer', tools: buildCoordinatorSdkTools(binding.identity) }),
    };
}
