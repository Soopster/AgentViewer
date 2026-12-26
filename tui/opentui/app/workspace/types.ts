import type React from 'react'
import type { WindowBadges, WindowAttention } from '../../windowAttention'

export type WorkspaceProps = {
  pendingStartupCommand: React.RefObject<string | undefined>
  selectedSessionKey: string | null
  setSelectedSessionKeyState: React.Dispatch<React.SetStateAction<string | null>>
  composerPaneTargetKey: string | null
  setComposerPaneTargetKey: React.Dispatch<React.SetStateAction<string | null>>
  windowAttention: WindowBadges
  setWindowAttention: React.Dispatch<React.SetStateAction<Map<string, WindowAttention>>>
}
