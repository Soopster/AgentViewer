/** @jsxImportSource @opentui/react */
import React from 'react'
import type { ScrollBoxRenderable } from '@opentui/core'
import type { TuiDensity } from '../../theme'
import { TranscriptViewportContext, VirtualTranscriptRows, type RevealRow } from '../VirtualTranscriptRows'
import { sidebarEntrySessionKey } from './sessionList'
import type { SidebarEntry } from './types'

/**
 * Rows kept mounted past each edge. A workspace switch mounts the rail again, so every row here is
 * paid for on each one; a viewport of them each way (the default) mounted most sessions people have.
 */
const SIDEBAR_OVERSCAN_ROWS = 8
type Build = (entry: SidebarEntry, selected: boolean) => React.ReactNode

const SidebarRow = React.memo(function SidebarRow({ build, entry, selected }: { build: Build; entry: SidebarEntry; selected: boolean }) {
  return build(entry, selected)
})

export function VirtualSidebarRows({
  historyBottom,
  entries,
  selectedKey,
  build,
  density,
  explorer,
  scroll,
  reveal,
}: {
  historyBottom?: boolean
  entries: SidebarEntry[]
  selectedKey: string | null
  build: Build
  density: TuiDensity
  explorer: boolean
  scroll: React.RefObject<ScrollBoxRenderable | null>
  reveal: React.RefObject<RevealRow | null>
}) {
  return (
    <TranscriptViewportContext.Provider value={scroll}>
      <VirtualTranscriptRows
        pushDownAt={historyBottom ? entries.findIndex((entry) => entry.key.startsWith('history:')) : -1}
        rows={entries}
        threshold={0}
        overscanRows={SIDEBAR_OVERSCAN_ROWS}
        documentKey="sidebar"
        revealRef={reveal}
        geometryKey={explorer ? 'explorer' : density}
        rowKey={(entry) => entry.key}
        estimateHeight={(entry, index) => {
          if (entry.type === 'subagent') return 2
          if (explorer) return 1
          if (entry.type === 'session') return density === 'comfortable' ? (entry.session.recap ? 4 : 3) : 1
          if (!index || density === 'comfortable') return 1
          return !entry.dateGroup || (density === 'balanced' && entries[index - 1]?.type !== 'project') ? 2 : 1
        }}
        renderRow={(entry) => <SidebarRow build={build} entry={entry} selected={selectedKey !== null && sidebarEntrySessionKey(entry) === selectedKey} />}
      />
    </TranscriptViewportContext.Provider>
  )
}
