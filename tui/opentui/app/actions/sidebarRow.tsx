/** @jsxImportSource @opentui/react */
import { grabPointer } from '../../pointer'
import { SpanText } from '../../SpanText'
import path from 'node:path'
import { sidebarQuietColor } from '../SidebarChrome'
import { tuiGlyph } from '../../icons'
import { DEFAULT_RAIL_GLYPHS, railActivityGlyph, railDateLabel, railFoldGlyph, railPinGlyph, railSettledGlyph, type RailGlyphs } from '../railGlyphs'
import { parseStoredSessionTags } from '../../../../lib/sessionTags'
import { retitleCoordinatorSession } from '../../../../lib/coordinatorSessionTitle'
import type { PluginSurfaceId } from '../../../../lib/plugins/catalog'
import type { TuiThemePalette } from '../../../theme'
import type { Dispatch } from 'react'
import type { SetStateAction } from 'react'
import type { TeamAttention } from '../../teamAttentionStore'
import type { BeadMarks } from '../../beadMarkStore'
import React from 'react'
import { TextAttributes } from '@opentui/core'
import { formatProviderLabel, formatSessionTitle } from '../../../format'
import { getProviderAccent, type TuiDensity } from '../../../theme'
import { type Session, type SubagentSummary } from '../../../../lib/types'
import { fitText, joinMeta } from '../../textLayout'
import { type MenuPoint, type SidebarEntry, type SidebarSubagentEntry } from '../types'
import { fmtTokens } from '../contextMeter'
import { timeAgo } from '../format'
import { sessionKey, isSessionRecentlyTouched } from '../sessionList'
import { mixHexColor } from '../transcriptStyle'
import { SessionRailDetail, PR_STATE_GLYPH, pullRequestMark, pullRequestColor } from '../SessionRailDetail'
import { sessionProviderLabel } from '../pickers'
import { SidebarSessionRow } from '../SidebarTitlePreview'
import { SidebarGroupHeading } from '../SidebarChrome'
import type { ViewIconSet } from '../../../viewSpec'
import { tuiIcon } from '../../icons'
import { ExplorerHeading, explorerBadge, explorerChevron, explorerGuideColor, type ExplorerFolder } from '../ExplorerRail'
import { PINNED_SESSIONS_KEY, RUNNING_SESSIONS_KEY, NEEDS_YOU_KEY, COORDINATOR_RUNS_KEY } from '../sessionList'

const providerMarks: Readonly<Record<string, string>> = {
  codex: '◇',
  claude: '✳',
  copilot: '◉',
  opencode: '□',
  pi: 'π',
}

export type BuildSidebarRowContext = {
  neutralSelection?: boolean
  providerIcons?: boolean
  activitySidebar?: boolean
  sessionCards?: boolean
  cardMetadata?: import('../../../viewSpec').ViewSpec['cardMetadata']
  /** The Session insights plugin is on: PR glyph and the selected row's branch/PR detail. */
  pinnedSessionKeys?: ReadonlySet<string>
  toggleSessionPin?: (session: Session) => void
  sessionInsightsOn: boolean
  toggleDateGroup: (key: string) => void
  coordinatorRunGoals: ReadonlyMap<string, string>
  sidebarEntries: SidebarEntry[]
  sidebarInnerWidth: number
  firstSidebarEntryKey: string
  theme: TuiThemePalette
  iconSet?: ViewIconSet
  railGlyphs?: RailGlyphs
  sidebarSessionActivity: Map<string, 'needs-input' | 'running' | 'waiting'>
  showProviderInSessionRows: boolean
  /** Set while the rail is drawn as an explorer: each project heading's own name and whether anything in it is busy. */
  explorer?: ReadonlyMap<string, ExplorerFolder>
  /** The explorer's rows come from more than one provider, so each says which. */
  explorerBadges?: boolean
  /** Sessions open in a tab here, or only in another workspace. */
  openSessionMarks: ReadonlyMap<string, 'here' | 'elsewhere'>
  /** A pinned/running/needs-input session lifted in from another Space: its row says which project. */
  isLiftedFromOtherSpace: (session: Session) => boolean
  selectSidebarSession: (session: Session) => void
  setSidebarSubagentCursor: React.Dispatch<React.SetStateAction<string | null>>
  setSubagentTranscriptSelection: React.Dispatch<React.SetStateAction<{ parent: Session; agent: SubagentSummary } | null>>
  setPluginOverlay: React.Dispatch<React.SetStateAction<PluginSurfaceId | null>>
  recentlyWrittenKeys: ReadonlySet<string>
  teamAttention: TeamAttention
  beadMarks?: BeadMarks
  density: TuiDensity
  renameSessionKey: string | null
  childrenByParentId: Map<string, SidebarSubagentEntry[]>
  splitPaneActions: {
    close: (paneIndex: number) => void
    promote: (session: Session) => void
    openLayout: () => void
    fullscreen: () => void
    sessionMenu: (session: Session, source: 'rail' | 'tab' | 'pane', point: MenuPoint, paneIndex?: number) => void
  }
  sessionDragHandlers: {
    press: (session: Session, fromPane: number | null, event: { x: number; y: number }, onClick?: () => void) => void
    move: (event: { x: number; y: number }) => void
    release: (event: { x: number; y: number }) => void
  }
  renameDraft: string
  setRenameDraft: React.Dispatch<React.SetStateAction<string>>
  commitRename: () => Promise<void>
  toggleSidebarSubagents: (parent: Session) => void
  collapsedSubagentSet: Set<string>
}

export function runBuildSidebarRow(ctx: BuildSidebarRowContext, entry: SidebarEntry, selected: boolean) {
  const {
    sidebarEntries,
    sidebarInnerWidth,
    firstSidebarEntryKey,
    theme,
    iconSet,
    sidebarSessionActivity,
    showProviderInSessionRows,
    isLiftedFromOtherSpace,
    selectSidebarSession,
    setSidebarSubagentCursor,
    setSubagentTranscriptSelection,
    setPluginOverlay,
    recentlyWrittenKeys,
    teamAttention,
    beadMarks,
    density,
    renameSessionKey,
    childrenByParentId,
    splitPaneActions,
    sessionDragHandlers,
    renameDraft,
    setRenameDraft,
    commitRename,
    toggleSidebarSubagents,
    collapsedSubagentSet,
  } = ctx
  const glyphs = ctx.railGlyphs ?? DEFAULT_RAIL_GLYPHS
  const selectedBar = glyphs.railSelectedMarker
  const explorer = ctx.explorer
  if (entry.type === 'project' && explorer) {
    const section = [PINNED_SESSIONS_KEY, RUNNING_SESSIONS_KEY, NEEDS_YOU_KEY, COORDINATOR_RUNS_KEY].includes(entry.key)
    return (
      <ExplorerHeading
        key={entry.key}
        id={`sidebar:${entry.key}`}
        label={entry.dateGroup ? railDateLabel(entry.projectName, glyphs) : entry.projectName}
        kind={entry.dateGroup ? 'date' : section ? 'section' : 'folder'}
        collapsed={Boolean(entry.collapsed)}
        folder={explorer.get(entry.key)}
        width={sidebarInnerWidth}
        selected={selected}
        theme={theme}
        iconSet={iconSet}
        onPress={entry.dateGroup || entry.collapsible ? () => ctx.toggleDateGroup(entry.key) : undefined}
      />
    )
  }
  if (entry.type === 'project') {
    return (
      <SidebarGroupHeading
        key={entry.key}
        id={`sidebar:${entry.key}`}
        label={entry.dateGroup ? railDateLabel(entry.projectName, glyphs) : entry.projectName}
        count={entry.count}
        width={sidebarInnerWidth}
        dateGroup={entry.dateGroup}
        disclosure={entry.dateGroup || entry.collapsible ? `${railFoldGlyph(Boolean(entry.collapsed), iconSet, glyphs)} ` : '◆ '}
        first={entry.key === firstSidebarEntryKey}
        afterHeading={sidebarEntries[sidebarEntries.indexOf(entry) - 1]?.type === 'project'}
        selected={selected}
        density={density}
        theme={theme}
        onPress={entry.dateGroup || entry.collapsible ? () => ctx.toggleDateGroup(entry.key) : undefined}
      />
    )
  }

  if (entry.type === 'subagent') {
    const subagentEntry = entry.entry
    const accent = getProviderAccent(
      subagentEntry.kind === 'session'
        ? (subagentEntry.session.provider ?? 'claude')
        : (subagentEntry.summary.provider ?? entry.parentSession.provider ?? 'claude'),
    )
    const label =
      subagentEntry.kind === 'session'
        ? formatSessionTitle(subagentEntry.session) || subagentEntry.session.sessionId.slice(-8)
        : subagentEntry.summary.taskDescription?.trim() || subagentEntry.summary.agentId.slice(-8)
    const summaryTokens =
      subagentEntry.kind === 'summary'
        ? (subagentEntry.summary.usage.totalTokens ?? subagentEntry.summary.usage.inputTokens + subagentEntry.summary.usage.outputTokens)
        : 0
    const detail =
      subagentEntry.kind === 'session'
        ? (() => {
            const activity = sidebarSessionActivity.get(sessionKey(subagentEntry.session))
            const marker =
              activity === 'needs-input'
                ? railActivityGlyph('needs-input', iconSet, glyphs)
                : activity === 'running'
                  ? glyphs.railActivityGlyphs === 'default'
                    ? '●'
                    : railActivityGlyph('running', iconSet, glyphs)
                  : activity === 'waiting'
                    ? railActivityGlyph('waiting', iconSet, glyphs)
                    : isSessionRecentlyTouched(subagentEntry.session)
                      ? railActivityGlyph('recent', iconSet, glyphs)
                      : null
            return joinMeta([
              showProviderInSessionRows ? sessionProviderLabel(subagentEntry.session) : null,
              `${timeAgo(subagentEntry.session.lastModified ?? subagentEntry.session.createdAt)}${marker ? ` ${marker}` : ''}`,
            ])
          })()
        : joinMeta([
            showProviderInSessionRows ? formatProviderLabel(subagentEntry.summary.provider ?? entry.parentSession.provider) : null,
            subagentEntry.summary.status ?? (subagentEntry.summary.messageCount ? `${subagentEntry.summary.messageCount} msgs` : null),
            summaryTokens > 0 ? `${fmtTokens(summaryTokens)} tokens` : null,
          ])
    return (
      <SidebarSessionRow
        preview={{ key: entry.key, title: label, width: sidebarInnerWidth - 6 }}
        selected={selected}
        key={entry.key}
        id={`sidebar:${entry.key}`}
        flexDirection="column"
        paddingLeft={Math.min(entry.depth + 1, 5)}
        backgroundColor={selected ? theme.surface3 : theme.surface}
        onMouseDown={(event) => {
          if (event.button !== 0) return
          event.stopPropagation()
          if (subagentEntry.kind === 'session') selectSidebarSession(subagentEntry.session)
          else {
            setSidebarSubagentCursor(entry.key)
            if (subagentEntry.summary.transcriptAvailable === false) return
            setSubagentTranscriptSelection({ parent: entry.parentSession, agent: subagentEntry.summary })
            setPluginOverlay('subagents')
          }
        }}
      >
        <text
          fg={selected ? accent : theme.muted}
          wrapMode="none"
          content={fitText(`${selected ? selectedBar : ' '} ${'↪'.repeat(Math.min(entry.depth, 3))} ${label}`, sidebarInnerWidth - 2)}
        />
        {detail && (
          <text fg={selected ? accent : theme.muted} wrapMode="none" content={fitText(`${selected ? selectedBar : ' '}   ${detail}`, sidebarInnerWidth - 2)} />
        )}
      </SidebarSessionRow>
    )
  }

  // In the explorer a session is a file: indent guides for its folders, then its provider where the file type goes.
  const depth = entry.indented ? 2 : 1
  const guide = explorer ? '│ '.repeat(depth) : ''
  // Sessions under a date header sit one column in from it.
  const badge = explorer && ctx.explorerBadges ? `${explorerBadge(entry.session.provider)} ` : ''
  const innerWidth = sidebarInnerWidth - (explorer ? guide.length + badge.length - 1 : entry.indented ? 1 : 0)
  const sessionAccent = getProviderAccent(entry.session.provider ?? 'claude')
  const activityTime = entry.session.lastModified ?? entry.session.createdAt
  const recentlyTouched = isSessionRecentlyTouched(entry.session)
  const knownActivity = sidebarSessionActivity.get(sessionKey(entry.session))
  // Written to in the last couple of minutes by something this host is not
  // running — a native CLI in another terminal. Shown as working, in green
  // rather than the provider accent, so the two sources stay tellable apart.
  const activity = knownActivity ?? (recentlyWrittenKeys.has(sessionKey(entry.session)) ? 'active' : undefined)
  const ago = activity === 'running' ? 'now' : timeAgo(activityTime)
  const activityGlyph =
    activity === 'needs-input'
      ? railActivityGlyph('needs-input', iconSet, glyphs)
      : activity === 'running' || activity === 'active'
        ? railActivityGlyph('running', iconSet, glyphs)
        : activity === 'waiting'
          ? railActivityGlyph('waiting', iconSet, glyphs)
          : recentlyTouched
            ? railActivityGlyph('recent', iconSet, glyphs)
            : null
  const activityColor =
    activity === 'needs-input'
      ? theme.amber
      : activity === 'running'
        ? sessionAccent
        : activity === 'active'
          ? theme.green
          : activity === 'waiting'
            ? theme.cyan
            : theme.dim
  // The selected row is tinted with its provider's accent across the full
  // rail width; surface3 alone sits too close to the rail's own surface in
  // most themes to find at a glance.
  const selectedRowBg = explorer || ctx.neutralSelection ? theme.surface3 : (mixHexColor(sessionAccent, theme.surface, 0.22) ?? theme.surface3)
  const rowBg = selected ? selectedRowBg : theme.surface

  const title = formatSessionTitle(entry.session)
  const prompt = (entry.session.firstPrompt ?? '').replace(/\s+/g, ' ').trim()
  const tagText = parseStoredSessionTags(entry.session.tag)
    .map((tag) => `#${tag}`)
    .join(' ')
  // Comfortable's second line: tags first (what the tag filter lists), then the opening prompt.
  const prompted = prompt && !title.startsWith(prompt.slice(0, 24)) ? prompt : ''
  const preview = density === 'comfortable' ? [tagText, prompted].filter(Boolean).join(' · ') : ''
  const metaLine = joinMeta([
    activity === 'needs-input' ? 'Needs input' : activity === 'running' || activity === 'active' ? 'Working' : activity === 'waiting' ? 'Waiting' : null,
    isLiftedFromOtherSpace(entry.session) ? `↗ ${path.basename(entry.session.cwd ?? '')}` : null,
    showProviderInSessionRows ? sessionProviderLabel(entry.session) : null,
    ago,
  ])
  // Waiting outranks a result, as on the web row: a question blocks a
  // teammate, a result only waits to be read.
  const team = teamAttention.get(sessionKey(entry.session))
  const teamMark = team ? (team.waiting > 0 ? ` !${team.waiting}` : ` ✓${team.finished}`) : ''
  const heldBeads = beadMarks?.get(sessionKey(entry.session))
  const beadMark = heldBeads ? ` ${heldBeads}` : ''
  const beadText = beadMark ? (
    <text id={`sidebar-beads:${sessionKey(entry.session)}`} fg={theme.cyan} wrapMode="none" selectable={false} content={beadMark} />
  ) : null
  // Comfortable keeps a separate metadata row; balanced and dense align
  // activity and age alongside the title to fit more sessions.
  const card =
    ctx.sessionCards &&
    !explorer &&
    ctx.cardMetadata !== 'title' &&
    sessionKey(entry.session) !== renameSessionKey &&
    (selected || activity || ctx.openSessionMarks.has(sessionKey(entry.session)) || ctx.pinnedSessionKeys?.has(sessionKey(entry.session)))
  // Keep named instances distinguishable even when their providers match.
  const namedInstance = entry.session.providerInstanceId && entry.session.providerInstanceId !== entry.session.provider
  const icon = card && ctx.providerIcons && !namedInstance ? providerMarks[entry.session.provider ?? 'claude'] : null
  const project = card ? path.basename(entry.session.cwd || '') || 'Session' : ''
  const metadata =
    card && ctx.cardMetadata !== 'project'
      ? joinMeta([
          icon ? null : sessionProviderLabel(entry.session),
          typeof entry.session.machineName === 'string' ? entry.session.machineName : null,
          entry.session.inbox?.linkedPr ? '#' + entry.session.inbox.linkedPr.number : null,
        ])
      : ''
  const singleRow = (ctx.activitySidebar || card || Boolean(explorer) || density !== 'comfortable') && sessionKey(entry.session) !== renameSessionKey
  const otherSpaceLabel = isLiftedFromOtherSpace(entry.session) ? `↗ ${path.basename(entry.session.cwd ?? '')}` : null
  const rowMeta = card
    ? ''
    : joinMeta([
        otherSpaceLabel,
        showProviderInSessionRows && !explorer ? sessionProviderLabel(entry.session) : null,
        // In the explorer the ages keep one width, so the marks before them stand in a column.
        explorer ? ago.padStart(3) : ago,
      ])
  // "Recently touched" is the age itself on this row; only a turn's state
  // earns a glyph. Marks sit before the age so the ages stay one flush column.
  const settled = Boolean(entry.session.inbox?.settledAt)
  // Snoozed (the web's z): set aside for now, without being done.
  const snoozed = !settled && (entry.session.inbox?.snoozedUntil ?? 0) > Date.now()
  const rowGlyph = activity ? activityGlyph : settled ? railSettledGlyph(iconSet, glyphs) : snoozed ? tuiGlyph(iconSet, glyphs.railSnoozeMarker) : null
  const subagentDisclosureWidth = (childrenByParentId.get(sessionKey(entry.session))?.length ?? 0) > 0 ? 2 : 0
  const pinned = ctx.pinnedSessionKeys?.has(sessionKey(entry.session)) ?? false
  const showPin = Boolean(ctx.toggleSessionPin && (selected || pinned))
  const pinWidth = showPin ? 3 : 0
  const pr = ctx.sessionInsightsOn ? pullRequestMark(entry.session) : null
  // A Nerd Font glyph is drawn wider than its cell, so it takes a spare one before whatever follows.
  const glyphGap = iconSet && iconSet !== 'standard' ? ' ' : ''
  // The cursor row is the transcript on screen.
  const openMark = selected ? 'here' : ctx.openSessionMarks.get(sessionKey(entry.session))
  const openGlyph = openMark === 'here' ? tuiIcon(iconSet, 'open-here', '▣') : openMark === 'elsewhere' ? tuiIcon(iconSet, 'open-elsewhere', '▢') : null
  const openMarkText = openGlyph ? (
    <text
      id={`sidebar-open:${openMark}:${sessionKey(entry.session)}`}
      fg={openMark === 'here' ? theme.cyan : sidebarQuietColor(theme)}
      wrapMode="none"
      selectable={false}
      content={` ${openGlyph}${glyphGap}`}
    />
  ) : null
  const rowTitleWidth = Math.max(
    innerWidth -
      3 -
      subagentDisclosureWidth -
      pinWidth -
      (rowMeta ? rowMeta.length + 1 : 0) -
      teamMark.length -
      beadMark.length -
      (rowGlyph ? 2 + glyphGap.length : 0) -
      (openGlyph ? 2 + glyphGap.length : 0) -
      (pr ? 2 : 0),
    4,
  )

  const metaWidth = innerWidth - 3 - (activityGlyph ? 2 + glyphGap.length : 0) - (openGlyph ? 2 + glyphGap.length : 0) - teamMark.length - beadMark.length
  return (
    <SidebarSessionRow
      onMouse={sessionKey(entry.session) === renameSessionKey ? undefined : grabPointer}
      preview={{
        key: entry.key,
        title: retitleCoordinatorSession(formatSessionTitle(entry.session), ctx.coordinatorRunGoals),
        width: singleRow ? rowTitleWidth : innerWidth - 3 - subagentDisclosureWidth - pinWidth,
      }}
      selected={selected}
      key={entry.key}
      id={`sidebar:${entry.key}`}
      flexDirection="column"
      paddingLeft={entry.indented && !explorer ? 1 : 0}
      backgroundColor={rowBg}
      marginBottom={density === 'comfortable' && !explorer && !ctx.activitySidebar ? 1 : 0}
      flexShrink={0}
      // Its text is not selectable: a press on selectable text starts a text
      // selection, which takes the drag away from the row.
      // Selects on release, not press: a press that moves is a drag onto the
      // window area, and selecting on press would put the session in the
      // reader before it could be dropped beside it.
      onMouseDown={(event) => {
        if (event.button === 2) {
          event.stopPropagation()
          splitPaneActions.sessionMenu(entry.session, 'rail', event)
          return
        }
        if (event.button !== 0) return
        event.stopPropagation()
        if (sessionKey(entry.session) === renameSessionKey) return
        sessionDragHandlers.press(entry.session, null, event, () => selectSidebarSession(entry.session))
      }}
      onMouseDrag={(event) => sessionDragHandlers.move(event)}
      onMouseUp={(event) => {
        if (event.button !== 0) return
        sessionDragHandlers.release(event)
      }}
    >
      {card && (
        <text
          fg={theme.dim}
          wrapMode="none"
          selectable={false}
          content={'  ' + fitText(icon ? `${icon} ${project}` : project, Math.max(1, innerWidth - ago.length - 5)) + ' ' + ago}
        />
      )}
      {sessionKey(entry.session) === renameSessionKey ? (
        <box paddingX={1} backgroundColor={theme.surface3}>
          <input focused value={renameDraft} maxLength={80} onInput={(v: string) => setRenameDraft(v)} onSubmit={commitRename} />
        </box>
      ) : (
        <box paddingX={1} flexDirection="row">
          {explorer ? (
            <>
              <text fg={explorerGuideColor(theme)} wrapMode="none" selectable={false} content={guide} />
              {badge ? <text fg={sessionAccent} attributes={TextAttributes.BOLD} wrapMode="none" selectable={false} content={badge} /> : null}
            </>
          ) : (
            <text fg={sessionAccent} wrapMode="none" selectable={false} content={selected ? selectedBar : ' '} />
          )}
          {(childrenByParentId.get(sessionKey(entry.session))?.length ?? 0) > 0 ? (
            <text
              id={`sidebar-subagents-toggle:${sessionKey(entry.session)}`}
              fg={sessionAccent}
              selectable={false}
              onMouseDown={(event) => {
                if (event.button === 0) {
                  event.stopPropagation()
                  toggleSidebarSubagents(entry.session)
                }
              }}
              content={
                explorer
                  ? `${explorerChevron(iconSet, collapsedSubagentSet.has(sessionKey(entry.session)))} `
                  : `${railFoldGlyph(collapsedSubagentSet.has(sessionKey(entry.session)), iconSet, glyphs)} `
              }
            />
          ) : null}
          {/* Keep the title readable; provider identity belongs to the rail. */}
          {/* An explorer colours a file's name by its state, as it does a changed or ignored one. */}
          <text
            fg={explorer && activity ? (activity === 'needs-input' ? theme.amber : theme.green) : settled && !activity ? theme.muted : theme.text}
            attributes={selected && !explorer ? TextAttributes.BOLD : undefined}
            wrapMode="none"
            selectable={false}
            content={fitText(
              retitleCoordinatorSession(formatSessionTitle(entry.session), ctx.coordinatorRunGoals),
              singleRow ? rowTitleWidth : innerWidth - 3 - subagentDisclosureWidth - pinWidth,
            )}
          />
          {showPin ? (
            <text
              id={`sidebar-pin:${sessionKey(entry.session)}`}
              width={3}
              fg={pinned ? sessionAccent : sidebarQuietColor(theme)}
              wrapMode="none"
              selectable={false}
              onMouseDown={(event) => {
                if (event.button === 0) {
                  event.stopPropagation()
                  ctx.toggleSessionPin?.(entry.session)
                }
              }}
              onMouseUp={(event) => event.stopPropagation()}
              content={` ${railPinGlyph(pinned, iconSet, glyphs)} `}
            />
          ) : null}
          {singleRow ? (
            <>
              {openMarkText}
              {teamMark ? <text fg={team!.waiting > 0 ? theme.amber : theme.green} wrapMode="none" selectable={false} content={teamMark} /> : null}
              {beadText}
              {pr ? <text fg={pullRequestColor(pr.state, theme)} wrapMode="none" selectable={false} content={` ${PR_STATE_GLYPH}`} /> : null}
              {rowGlyph ? (
                <text
                  fg={activity ? activityColor : snoozed ? theme.dim : theme.green}
                  wrapMode="none"
                  selectable={false}
                  content={` ${rowGlyph}${glyphGap}`}
                />
              ) : null}
              {rowMeta ? (
                <text fg={activity === 'needs-input' ? theme.amber : sidebarQuietColor(theme)} wrapMode="none" selectable={false} content={` ${rowMeta}`} />
              ) : null}
            </>
          ) : null}
        </box>
      )}
      {singleRow ? null : (
        <box paddingX={1} flexDirection="row">
          <text fg={sessionAccent} wrapMode="none" selectable={false} content={selected ? selectedBar : ' '} />
          <SpanText fg={activity === 'needs-input' ? theme.amber : sidebarQuietColor(theme)} wrapMode="none" selectable={false}>
            {/* The opening prompt, as the web row previews it, when it says more than the title.
              fitText pads to its width, so the age is fitted only when nothing follows it. */}
            {preview && metaLine.length + 6 < metaWidth ? metaLine : fitText(metaLine, metaWidth)}
            {preview && metaLine.length + 6 < metaWidth ? <span fg={theme.muted}>{fitText(` · ${preview}`, metaWidth - metaLine.length)}</span> : null}
          </SpanText>
          {teamMark ? <text fg={team!.waiting > 0 ? theme.amber : theme.green} wrapMode="none" selectable={false} content={teamMark} /> : null}
          {beadText}
          {pr ? <text fg={pullRequestColor(pr.state, theme)} wrapMode="none" selectable={false} content={` ${PR_STATE_GLYPH}`} /> : null}
          {activityGlyph ? <text fg={activityColor} wrapMode="none" selectable={false} content={` ${activityGlyph}${glyphGap}`} /> : null}
          {openMarkText}
        </box>
      )}
      {metadata ? <text fg={icon ? theme.muted : sessionAccent} wrapMode="none" selectable={false} content={'  ' + fitText(metadata, innerWidth - 3)} /> : null}
      {ctx.sessionInsightsOn && !card && !explorer && selected && sessionKey(entry.session) !== renameSessionKey ? (
        <SessionRailDetail session={entry.session} theme={theme} width={innerWidth} rowBg={rowBg} accent={sessionAccent} />
      ) : null}
      {/* Comfortable density retains the session recap below its compact row. */}
      {explorer || density !== 'comfortable' || !entry.session.recap ? null : (
        <box paddingX={1} flexDirection="row">
          <text fg={sessionAccent} wrapMode="none" selectable={false} content={selected ? selectedBar : ' '} />
          <text fg={theme.muted} wrapMode="none" selectable={false} content={fitText(entry.session.recap.text, innerWidth - 3)} />
        </box>
      )}
    </SidebarSessionRow>
  )
}
