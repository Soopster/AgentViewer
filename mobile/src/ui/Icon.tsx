import { Image } from 'nitro-ui-renderer'
import type { AgentProvider } from '../../../lib/types'
import agent from '../assets/icons/agent.svg'
import agents from '../assets/icons/agents.svg'
import alert from '../assets/icons/alert.svg'
import archive from '../assets/icons/archive.svg'
import back from '../assets/icons/back.svg'
import bell from '../assets/icons/bell.svg'
import changes from '../assets/icons/changes.svg'
import chat from '../assets/icons/chat.svg'
import check from '../assets/icons/check.svg'
import claude from '../assets/icons/claude.svg'
import clock from '../assets/icons/clock.svg'
import close from '../assets/icons/close.svg'
import codex from '../assets/icons/codex.svg'
import compose from '../assets/icons/compose.svg'
import computer from '../assets/icons/computer.svg'
import copilot from '../assets/icons/copilot.svg'
import copy from '../assets/icons/copy.svg'
import down from '../assets/icons/down.svg'
import external from '../assets/icons/external.svg'
import fork from '../assets/icons/fork.svg'
import general from '../assets/icons/general.svg'
import image from '../assets/icons/image.svg'
import keyboard from '../assets/icons/keyboard.svg'
import link from '../assets/icons/link.svg'
import lock from '../assets/icons/lock.svg'
import messages from '../assets/icons/messages.svg'
import mic from '../assets/icons/mic.svg'
import moon from '../assets/icons/moon.svg'
import more from '../assets/icons/more.svg'
import offline from '../assets/icons/offline.svg'
import opencode from '../assets/icons/opencode.svg'
import palette from '../assets/icons/palette.svg'
import steps from '../assets/icons/steps.svg'
import speaker from '../assets/icons/speaker.svg'
import panel from '../assets/icons/panel.svg'
import pause from '../assets/icons/pause.svg'
import pencil from '../assets/icons/pencil.svg'
import pi from '../assets/icons/pi.svg'
import pin from '../assets/icons/pin.svg'
import play from '../assets/icons/play.svg'
import plus from '../assets/icons/plus.svg'
import pull from '../assets/icons/pull.svg'
import right from '../assets/icons/right.svg'
import rows from '../assets/icons/rows.svg'
import scan from '../assets/icons/scan.svg'
import search from '../assets/icons/search.svg'
import settings from '../assets/icons/settings.svg'
import stop from '../assets/icons/stop.svg'
import sun from '../assets/icons/sun.svg'
import tabs from '../assets/icons/tabs.svg'
import terminal from '../assets/icons/terminal.svg'
import threads from '../assets/icons/threads.svg'
import trash from '../assets/icons/trash.svg'
import up from '../assets/icons/up.svg'
import usage from '../assets/icons/usage.svg'
import views from '../assets/icons/views.svg'

/** Lucide icons (ISC) and the agents' marks, as black shapes that `color` paints. */
const ICONS = {
  agent,
  agents,
  alert,
  archive,
  back,
  bell,
  changes,
  chat,
  check,
  claude,
  clock,
  close,
  codex,
  compose,
  computer,
  copilot,
  copy,
  down,
  external,
  fork,
  general,
  image,
  keyboard,
  link,
  lock,
  messages,
  mic,
  moon,
  more,
  offline,
  opencode,
  palette,
  panel,
  speaker,
  steps,
  pause,
  pencil,
  pi,
  pin,
  play,
  plus,
  pull,
  right,
  rows,
  scan,
  search,
  settings,
  stop,
  sun,
  tabs,
  terminal,
  threads,
  trash,
  up,
  usage,
  views,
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
