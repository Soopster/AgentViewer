/** @jsxImportSource @opentui/react */
// The agents a session has at work, one row each under the composer: `main`, then every agent with
// its type and what it is doing now. A view asks for it with `agentList: 'list'`.
import { TextAttributes } from '@opentui/core'
import { useState } from 'react'
import { SUBAGENT_GLYPHS, subagentsOfSession, waitingForAgentsParts, type LiveSubagent, type LiveSubagentSession } from '../../../lib/subagentActivity'
import type { Session } from '../../../lib/types'
import type { TuiThemePalette } from '../../theme'
import type { ViewIconSet, ViewSubagentGlyphs } from '../../viewSpec'
import { useCellValue, type ReadableCell } from '../cell'
import { tuiGlyph } from '../icons'
import { SpanText } from '../SpanText'
import { fitText } from '../textLayout'
import { openSubagent } from './windowCardActions'

const TYPE_MAX = 24

/** Agents drawn before the rest are counted: fewer on a short screen, which the transcript needs more. */
export const rosterLimit = (height: number) => Math.max(1, Math.min(6, Math.floor(height / 8)))

/** Rows taken: a blank one, `main`, the agents, and the count of any left out. */
export function subagentRosterRows(count: number, height: number): number {
  if (count === 0) return 0
  const limit = rosterLimit(height)
  return 2 + Math.min(count, limit) + (count > limit ? 1 : 0)
}

function AgentRow({
  agent,
  glyph,
  typeWidth,
  width,
  theme,
  onOpen,
}: {
  agent: LiveSubagent
  glyph: string
  typeWidth: number
  width: number
  theme: TuiThemePalette
  onOpen?: (agent: LiveSubagent) => void
}) {
  const [hovered, setHovered] = useState(false)
  return (
    <box
      id={`subagent-roster:${agent.id}`}
      height={1}
      flexShrink={0}
      flexDirection="row"
      onMouseOver={onOpen && (() => setHovered(true))}
      onMouseOut={onOpen && (() => setHovered(false))}
      onMouseDown={
        onOpen &&
        ((event: { button: number }) => {
          if (event.button === 0) onOpen(agent)
        })
      }
    >
      <text
        selectable={false}
        wrapMode="none"
        fg={hovered ? theme.text : theme.muted}
        content={fitText(`${glyph} ${fitText(agent.type, typeWidth).padEnd(typeWidth)}  ${agent.activity}`.trimEnd(), width)}
      />
    </box>
  )
}

export function SubagentRosterList({
  agents,
  width,
  height,
  theme,
  glyphs,
  iconSet,
  onOpen,
}: {
  agents: readonly LiveSubagent[]
  width: number
  height: number
  theme: TuiThemePalette
  glyphs: ViewSubagentGlyphs
  iconSet?: ViewIconSet
  onOpen?: (agent: LiveSubagent) => void
}) {
  const shown = agents.slice(0, rosterLimit(height))
  const marks = SUBAGENT_GLYPHS[glyphs]
  const inner = Math.max(1, width - 4)
  const typeWidth = Math.min(TYPE_MAX, Math.max(...shown.map((agent) => agent.type.length)))
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={2} paddingRight={2} paddingTop={1}>
      <text selectable={false} wrapMode="none" fg={theme.text} attributes={TextAttributes.BOLD} content={`${tuiGlyph(iconSet, marks.main)} main`} />
      {shown.map((agent) => (
        <AgentRow key={agent.id} agent={agent} glyph={tuiGlyph(iconSet, marks.running)} typeWidth={typeWidth} width={inner} theme={theme} onOpen={onOpen} />
      ))}
      {agents.length > shown.length ? <text selectable={false} wrapMode="none" fg={theme.dim} content={`  +${agents.length - shown.length} more`} /> : null}
    </box>
  )
}

/** Reads the live registry itself: a new summary redraws these rows, not the app. */
export function SubagentRoster({
  cell,
  session,
  fallback,
  rows,
  background,
  marginLeft,
  ...list
}: {
  cell: ReadableCell<LiveSubagentSession[]>
  session: Session
  /** Agents read off the transcript, for a provider with no live registry. */
  fallback: readonly LiveSubagent[]
  rows: number
  background: string
  marginLeft: number
  width: number
  height: number
  theme: TuiThemePalette
  glyphs: ViewSubagentGlyphs
  iconSet?: ViewIconSet
}) {
  const live = subagentsOfSession(useCellValue(cell), session)
  const agents = live.length ? live : fallback
  return (
    <box id="subagent-roster" height={rows} width={list.width} marginLeft={marginLeft} flexShrink={0} overflow="hidden" backgroundColor={background}>
      {agents.length ? (
        <SubagentRosterList {...list} agents={agents} onOpen={(agent) => openSubagent(session, { path: agent.type, threadId: agent.id, kind: 'interacted' })} />
      ) : null}
    </box>
  )
}

/** The turn is over and its background agents are not: `Waiting for 4 background agents to finish`. */
export function WaitingForAgents({ count, theme }: { count: number; theme: TuiThemePalette }) {
  const [before, number, after] = waitingForAgentsParts(count)
  return (
    <box id="waiting-for-agents" height={1} flexShrink={0} paddingX={1}>
      <SpanText fg={theme.muted} wrapMode="none">
        ✻ {before}
        <span fg={theme.text} attributes={TextAttributes.BOLD}>
          {number}
        </span>
        {after}
      </SpanText>
    </box>
  )
}
