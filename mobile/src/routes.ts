import type { Session } from '../../lib/types'

export type Routes = {
  Sessions: undefined
  Conversation: { machine: string; session: Session }
  NewSession: undefined
  Machines: undefined
}
