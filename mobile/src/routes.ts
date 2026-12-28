import type { Session } from '../../lib/types'

export type Routes = {
  Home: undefined
  Conversation: { machine: string; session: Session }
  NewSession: undefined
  SettingsPage: { page: 'views' | 'notifications' | 'general' | 'appearance' | 'rows' | 'chat' | 'tabs' | 'keyboard' | 'voice' | 'providers' | 'sessions' | 'schedules' }
  Changes: { machine: string; cwd: string }
  PullRequest: { machine: string; cwd: string; repo: string; number: number; title: string; url: string }
  NewSchedule: undefined
  Machines: { pairing?: boolean } | undefined
}
