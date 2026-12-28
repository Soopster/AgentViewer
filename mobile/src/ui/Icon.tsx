import { Image } from 'nitro-ui-renderer'
import type { AgentProvider } from '../../../lib/types'
import agent from '../assets/icons/agent.svg'
import alert from '../assets/icons/alert.svg'
import back from '../assets/icons/back.svg'
import bell from '../assets/icons/bell.svg'
import chat from '../assets/icons/chat.svg'
import check from '../assets/icons/check.svg'
import claude from '../assets/icons/claude.svg'
import close from '../assets/icons/close.svg'
import codex from '../assets/icons/codex.svg'
import compose from '../assets/icons/compose.svg'
import computer from '../assets/icons/computer.svg'
import copilot from '../assets/icons/copilot.svg'
import down from '../assets/icons/down.svg'
import link from '../assets/icons/link.svg'
import lock from '../assets/icons/lock.svg'
import offline from '../assets/icons/offline.svg'
import opencode from '../assets/icons/opencode.svg'
import pi from '../assets/icons/pi.svg'
import right from '../assets/icons/right.svg'
import search from '../assets/icons/search.svg'
import settings from '../assets/icons/settings.svg'
import stop from '../assets/icons/stop.svg'
import terminal from '../assets/icons/terminal.svg'
import up from '../assets/icons/up.svg'

/** Lucide icons (ISC) and the agents' marks, as black shapes that `color` paints. */
const ICONS = {
  agent, alert, back, bell, chat, check, claude, close, codex, compose, computer, copilot, down,
  link, lock, offline, opencode, pi, right, search, settings, stop, terminal, up,
}
export type IconName = keyof typeof ICONS

export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color: string }) {
  return <Image image={ICONS[name]} resizeMode="contain" layout={{ width: size, height: size }} style={{ tintColor: color }} />
}

export function providerIcon(provider: AgentProvider | undefined): IconName {
  if (provider === 'claude-acp') return 'claude'
  if (provider === 'codex-acp') return 'codex'
  return provider === 'claude' || provider === 'codex' || provider === 'opencode' || provider === 'copilot' || provider === 'pi' ? provider : 'agent'
}
