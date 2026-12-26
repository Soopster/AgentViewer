// Pi's form of the coord_* tools. Its own module so TypeBox (370 files) is loaded for a Pi session
// that has a Coordinator identity, and for nothing else.
import { Type, type TSchema } from 'typebox';
import type { ToolDefinition as PiToolDefinition } from '@earendil-works/pi-coding-agent';
import type { ExternalProtocolIdentity } from './agentProtocol';
import { callJson } from './coordinatorProviderBindings';
import { coordinatorToolSpecsForRole, type FieldSpec } from './coordinatorToolContract.mjs';
function typeboxField(f: FieldSpec): TSchema {
    let base: TSchema;
    switch (f.t) {
        case 'string':
            base = Type.String(f.min !== undefined || f.max !== undefined ? { minLength: f.min, maxLength: f.max } : undefined);
            break;
        case 'enum':
            base = Type.Union(f.values.map((value) => Type.Literal(value)));
            break;
        case 'number':
            base = f.int
                ? Type.Integer(f.min !== undefined || f.max !== undefined ? { minimum: f.min, maximum: f.max } : undefined)
                : Type.Number(f.min !== undefined || f.max !== undefined ? { minimum: f.min, maximum: f.max } : undefined);
            break;
        case 'boolean':
            base = Type.Boolean();
            break;
        case 'stringArray':
            base = Type.Array(Type.String({ minLength: 1 }), f.min !== undefined || f.max !== undefined ? { minItems: f.min, maxItems: f.max } : undefined);
            break;
    }
    return f.optional ? Type.Optional(base) : base;
}
function typeboxParams(fields: Record<string, FieldSpec>): TSchema {
    return Type.Object(Object.fromEntries(Object.entries(fields).map(([key, spec]) => [key, typeboxField(spec)])));
}
/** Build the coord_* tool set bound to one participant identity (Pi's customTools). */
export function buildCoordinatorPiTools(identity: ExternalProtocolIdentity): PiToolDefinition[] {
    return coordinatorToolSpecsForRole(identity.role).map((spec) => ({
        name: spec.name,
        label: spec.name,
        description: spec.description,
        parameters: typeboxParams(spec.fields),
        async execute(_toolCallId: string, params: Record<string, any>) {
            const { text, isError } = await callJson(identity, spec.action, spec.mapArgs(params));
            return {
                content: [{ type: 'text' as const, text }],
                details: isError ? { error: text } : undefined,
            };
        },
    }));
}
