// A coord_* tool's fields as zod, for the two SDKs that take it (Claude, Copilot).
import { z } from 'zod';
import type { FieldSpec } from './coordinatorToolContract.mjs';
function zodField(f: FieldSpec): z.ZodTypeAny {
    let base: z.ZodTypeAny;
    switch (f.t) {
        case 'string': {
            let s = z.string();
            if (f.min !== undefined)
                s = s.min(f.min);
            if (f.max !== undefined)
                s = s.max(f.max);
            base = s;
            break;
        }
        case 'enum':
            base = z.enum(f.values);
            break;
        case 'number': {
            let n = z.number();
            if (f.int)
                n = n.int();
            if (f.min !== undefined)
                n = n.min(f.min);
            if (f.max !== undefined)
                n = n.max(f.max);
            base = n;
            break;
        }
        case 'boolean':
            base = z.boolean();
            break;
        case 'stringArray': {
            let arr = z.array(z.string().min(1));
            if (f.min !== undefined)
                arr = arr.min(f.min);
            if (f.max !== undefined)
                arr = arr.max(f.max);
            base = arr;
            break;
        }
    }
    return f.optional ? base.optional() : base;
}
export function zodShape(fields: Record<string, FieldSpec>): Record<string, z.ZodTypeAny> {
    return Object.fromEntries(Object.entries(fields).map(([key, spec]) => [key, zodField(spec)]));
}
