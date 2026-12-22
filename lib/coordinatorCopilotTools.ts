// Copilot's form of the coord_* tools: loaded by its client, never by the Coordinator.
import { z } from 'zod';
import type { Tool as CopilotTool, ToolNamespace } from '@microsoft/copilot-sdk';
import type { ExternalProtocolIdentity } from './agentProtocol';
import { bindingKey, callJson, copilotRegistry } from './coordinatorProviderBindings';
import { coordinatorToolSpecsForRole } from './coordinatorToolContract.mjs';
import { zodShape } from './coordinatorZodShape';
/** Build the coord_* tool set bound to one participant identity (Copilot SDK's Tool[]). */
const COPILOT_COORDINATOR_NAMESPACE: ToolNamespace = {
    name: 'agent_viewer_coordinator',
    description: 'Coordinate this participant: tasks, mailbox, findings, and path locks in the current Agent Viewer run.',
};
// Board/mailbox entry points and completion must be callable before discovery.
const COPILOT_EAGER_COORDINATOR_TOOLS = new Set(['coord_status', 'coord_read_inbox', 'coord_claim_task', 'coord_complete_task', 'coord_send_message']);

export function buildCoordinatorCopilotTools(identity: ExternalProtocolIdentity): CopilotTool<Record<string, unknown>>[] {
    return coordinatorToolSpecsForRole(identity.role).map((spec) => ({
        name: spec.name,
        description: spec.description,
        parameters: z.object(zodShape(spec.fields)),
        skipPermission: true,
        namespace: COPILOT_COORDINATOR_NAMESPACE,
        defer: COPILOT_EAGER_COORDINATOR_TOOLS.has(spec.name) ? 'never' as const : 'auto' as const,
        async handler(args: Record<string, any>) {
            const { text, isError } = await callJson(identity, spec.action, spec.mapArgs(args));
            if (isError)
                throw new Error(text);
            return text;
        },
    }));
}
/** Copilot's createSession/resumeSession tools for a bound session. */
export function getCoordinatorCopilotTools(sessionId: string, providerInstanceId?: string): CopilotTool<Record<string, unknown>>[] | undefined {
    const binding = copilotRegistry.get(bindingKey('copilot', sessionId, providerInstanceId));
    return binding && buildCoordinatorCopilotTools(binding.identity);
}
