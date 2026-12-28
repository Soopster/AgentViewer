import type { Session } from '../../lib/types'

export type Routes = {
  Home: undefined
  Conversation: { machine: string; session: Session }
  NewSession: undefined
  Machines: { pairing?: boolean } | undefined
}
