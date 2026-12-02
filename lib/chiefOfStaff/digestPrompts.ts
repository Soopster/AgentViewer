// Declared beside the schedules that send them, in the manifest (which imports nothing but the plugin
// contract), so the service can read them without the manifest pulling in the service.
export { COS_DIGEST_PROMPTS } from '../../plugins/chief-of-staff/manifest'
import type { COS_DIGEST_PROMPTS as Prompts } from '../../plugins/chief-of-staff/manifest'
export type CosDigestKind = keyof typeof Prompts
