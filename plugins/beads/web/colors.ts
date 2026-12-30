import type { BeadState } from '@/lib/beads/model'
export const STATE_COLOR: Record<BeadState, string> = {
  ready: '#38bdf8',
  blocked: '#f87171',
  active: '#f59e0b',
  closed: '#34d399',
  deferred: '#94a3b8',
  waiting: '#a78bfa',
}
export const PRIORITY_COLOR = ['#f87171', '#fb923c', '#38bdf8', '#94a3b8', '#64748b'] as const
