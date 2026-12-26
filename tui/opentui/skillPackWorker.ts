// Repository scans parse every feature/plan and can visit hundreds of files.
// Keep them independent of the worker serving foreground transcript reads.
import { readSpecKit, readSpecArtifact, specTeamPlan } from '../../lib/specKit/service'
import { readCompound, readCompoundArtifact, compoundTeamPlan } from '../../lib/compound/service'

const readers = { readSpecKit, readSpecArtifact, specTeamPlan, readCompound, readCompoundArtifact, compoundTeamPlan }
export type Readers = typeof readers
export type PackRequest = { [K in keyof Readers]: { kind: K; args: Parameters<Readers[K]> } }[keyof Readers]
export type PackReply = { value: unknown } | { error: string }
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<PackRequest>) => void
  postMessage: (result: PackReply) => void
}
scope.onmessage = async ({ data }) => {
  try {
    const read = readers[data.kind] as (...args: PackRequest['args']) => unknown
    scope.postMessage({ value: await read(...data.args) })
  } catch (error) {
    scope.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}
