/** @jsxImportSource @opentui/react */
import assert from 'node:assert/strict'
import React, { useState } from 'react'
import type { ScrollBoxRenderable } from '@opentui/core'
import { DARK_THEME, LIGHT_THEME, type TuiDensity } from '../theme'
import { act, testRender } from './testRender'
import { BordersContext } from './app/borders'
import { SessionRail } from './app/overlays/SessionRail'
import { SidebarStatus } from './app/SidebarChrome'
import { runBuildSidebarRow, type BuildSidebarRowContext } from './app/actions/sidebarRow'
import type { SidebarEntry } from './app/types'
import { activitySidebarEntries, buildSidebarEntries, sessionKey } from './app/sessionList'

const sessions = Array.from({ length: 25 }, (_, i) => ({
  sessionId: `sidebar-${i}`,
  provider: 'codex' as const,
  cwd: '/tmp/sidebar-preview',
  summary: i === 0 ? 'Improve image functionality' : `Session ${i}`,
  lastModified: Date.now() - (i + 1) * 3600_000,
}))
const entries: SidebarEntry[] = [
  { type: 'project', key: 'project:brumby', projectName: 'BRUMBY', count: 25, collapsible: true },
  { type: 'project', key: 'date:today', projectName: 'Today', count: 25, dateGroup: true },
  ...sessions.map((session, absoluteIndex) => ({ type: 'session' as const, key: sessionKey(session), session, absoluteIndex, indented: true })),
]
const mixed = [sessions[0], { ...sessions[1], cwd: '/tmp/other' }, sessions[2]]
const sorted = (sort: 'time' | 'project') =>
  activitySidebarEntries(buildSidebarEntries(mixed, sort), new Set(), new Set(), true, true, false).flatMap((entry) =>
    entry.type === 'session' ? [entry.session.sessionId] : [],
  )
assert.deepEqual(sorted('time'), ['sidebar-0', 'sidebar-1', 'sidebar-2'])
assert.deepEqual(sorted('project'), ['sidebar-0', 'sidebar-2', 'sidebar-1'])

const history = buildSidebarEntries([sessions[0], sessions[1], { ...sessions[2], inbox: { settledAt: Date.now() } }], 'time')
const active = new Set([sessionKey(sessions[0])])
const grouped = (searching: boolean, toggled = new Set<string>()) => activitySidebarEntries(history, active, toggled, false, true, searching)
assert.deepEqual(
  grouped(false).map((row) => row.key),
  ['session:' + sessionKey(sessions[0]), 'history:Recent', 'history:Settled', 'session:' + sessionKey(sessions[2])],
)
assert.deepEqual(
  grouped(false, new Set(['history:Recent', 'history:Settled'])).map((row) => row.key),
  ['session:' + sessionKey(sessions[0]), 'history:Recent', 'session:' + sessionKey(sessions[1]), 'history:Settled'],
)
assert.equal(grouped(true).filter((row) => row.type === 'session').length, 3)
for (const density of ['comfortable', 'balanced', 'dense'] as const satisfies readonly TuiDensity[])
  for (const [width, edges] of [
    [28, 'drawn'],
    [44, 'drawn'],
    [64, 'drawn'],
    [44, 'flush'],
    [28, 'inset'],
  ] as const)
    for (const theme of [DARK_THEME, LIGHT_THEME]) {
      let created = 0
      let scopeChanged = 0
      let collapsed = ''
      let sortToggled = 0
      let chosen = ''
      let providerPicked = 0
      const scroll = React.createRef<ScrollBoxRenderable>()
      const context: BuildSidebarRowContext = {
        openSessionMarks: new Map(),
        sessionInsightsOn: false,
        toggleDateGroup: (key) => {
          collapsed = key
        },
        coordinatorRunGoals: new Map(),
        sidebarEntries: entries,
        sidebarInnerWidth: width - 5,
        firstSidebarEntryKey: entries[0].key,
        theme,
        sidebarSessionActivity: new Map([[sessionKey(sessions[1]), 'needs-input']]),
        showProviderInSessionRows: false,
        isLiftedFromOtherSpace: () => false,
        selectSidebarSession: (session) => {
          chosen = session.sessionId
        },
        setSidebarSubagentCursor: () => {},
        setSubagentTranscriptSelection: () => {},
        setPluginOverlay: () => {},
        recentlyWrittenKeys: new Set(),
        teamAttention: new Map(),
        density,
        renameSessionKey: null,
        childrenByParentId: new Map(),
        splitPaneActions: { close: () => {}, promote: () => {}, openLayout: () => {}, fullscreen: () => {}, sessionMenu: () => {} },
        sessionDragHandlers: { press: (_session, _pane, _event, onClick) => onClick?.(), move: () => {}, release: () => {} },
        renameDraft: '',
        setRenameDraft: () => {},
        commitRename: async () => {},
        toggleSidebarSubagents: () => {},
        collapsedSubagentSet: new Set(),
      }
      if (width === 44 && theme === DARK_THEME) {
        for (const [cardMetadata, height] of [
          ['all', 3],
          ['project', 2],
          ['title', 1],
        ] as const) {
          const card = await testRender(
            <box width={width}>{runBuildSidebarRow({ ...context, activitySidebar: true, sessionCards: true, cardMetadata }, entries[2], true)}</box>,
            { width, height: 6 },
          )
          try {
            await act(async () => {
              await card.flush()
            })
            assert.equal(card.renderer.root.findDescendantById('sidebar:' + entries[2].key)?.height, height)
          } finally {
            await act(async () => {
              card.renderer.destroy()
            })
          }
        }
      }
      function Fixture() {
        const [view, setView] = useState<'sessions' | 'coordinator'>('sessions')
        return (
          <box width={width} height={24}>
            <SessionRail
              actions="all"
              onViewChange={setView}
              showRail
              sidebarWidth={width}
              sidebarExtraRows={0}
              mainContentHeight={22}
              sidebarView={view}
              effectiveFocus="sessions"
              theme={theme}
              coordinatorSidebarHeader="Coordinator"
              sidebarHeaderBaseText="SESSIONS · CODEX"
              status={<SidebarStatus theme={theme} count="25 of 26" note="1 hidden" onClearNote={() => {}} />}
              toggleSidebarSort={() => {
                sortToggled++
              }}
              showToggleOutcome={() => {}}
              sidebarSort="project"
              sidebarHeaderPrefixWidth={11}
              sidebarProviderBadgeText="CODEX"
              sidebarProviderAccent={theme.cyan}
              workspacesEnabled={false}
              openSpaces={() => {}}
              fullScreenPopoverOpen={false}
              setAllProjects={() => {
                scopeChanged++
              }}
              allProjects={false}
              sidebarInnerWidth={width - 5}
              sidebarRowBudget={20}
              density={density}
              sidebarScrollbarOptions={{ trackOptions: { foregroundColor: theme.dim, backgroundColor: theme.surface } }}
              loadingSessions={false}
              sessions={sessions}
              sidebarEntries={entries}
              sidebarScrollRef={scroll}
              sidebarRowElements={entries.map((entry, i) => runBuildSidebarRow(context, entry, i === 2))}
              onNewSession={() => {
                created++
              }}
              onProviderPress={() => {
                providerPicked++
              }}
            />
          </box>
        )
      }
      const setup = await testRender(
        <BordersContext.Provider value={edges}>
          <Fixture />
        </BordersContext.Provider>,
        { width, height: 24 },
      )
      try {
        await act(async () => {
          await setup.flush()
        })
        const frame = setup.captureCharFrame()
        if (edges !== 'drawn') {
          assert.equal(frame.split('\n')[10][0], '│', 'focused edge uses a thin line')
          const lines = setup.captureSpans().lines
          for (const y of [0, 10, 23]) {
            const expected: string = edges === 'flush' ? theme.surface : theme.surface2
            for (const span of [lines[y].spans[0], lines[y].spans.at(-1)!]) {
              const rgb = span.bg.toInts().slice(0, 3)
              assert.equal('#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join(''), expected.toLowerCase(), edges + ' rail edge at row ' + y)
            }
          }
        }
        assert.match(frame, width < 34 ? /Sessions\s+Coordinator\s+\+ / : /Sessions\s+Coordinator\s+\+ New/, 'New sits at the end of the tabs row')
        assert.match(frame, /This project/)
        assert.match(frame, /Today\s+25/)
        assert.ok(!frame.includes('Today /'), 'Counts have their own trailing column')
        const row = setup.renderer.root.findDescendantById(`sidebar:${entries[2].key}`)!
        assert.equal(row.height, density === 'comfortable' ? 2 : 1, `${density}: session row height`)
        const nextRow = setup.renderer.root.findDescendantById(`sidebar:${entries[3].key}`)!
        assert.equal(nextRow.y - row.y, density === 'comfortable' ? 3 : 1, `${density}: session spacing`)
        assert.equal(setup.renderer.root.findDescendantById('sidebar-new-session')!.height, 1, `${density}: button height`)
        assert.equal(
          setup.renderer.root.findDescendantById('sidebar-new-session')!.y,
          setup.renderer.root.findDescendantById('sidebar-tabs')!.y,
          `${density}: New shares the tabs row`,
        )
        const group = setup.renderer.root.findDescendantById('sidebar:project:brumby')!
        const date = setup.renderer.root.findDescendantById('sidebar:date:today')!
        assert.equal(date.y - group.y, 1, `${density}: a date header sits right under its project`)
        const click = async (id: string) => {
          const node = setup.renderer.root.findDescendantById(id)!
          assert.ok(node, id)
          await act(async () => {
            await setup.mockMouse.click(node.x + 1, node.y + Math.floor(node.height / 2))
          })
        }
        await click('sidebar-new-session')
        assert.equal(created, 1, 'Compose action opens session creation')
        // The sort is painted into the bottom border, on its last row, and toggles on click.
        const sortLine = frame.split('\n').findLast((line) => line.includes('└'))!
        assert.match(sortLine, width < 40 ? /└─ ↕ / : /└─ ↕ by project ─/, `${density}: sort sits in the bottom border\n${frame}`)
        assert.ok(!/SESSIONS \d/.test(frame), `${density}: the title carries no count`)
        assert.match(sortLine, width < 34 ? /25 of 26/ : /─ 25 of 26 · 1 hidden ─┘/, `${density}: count and hidden note sit at the bottom border's right end`)
        await click('sidebar-sort-toggle')
        assert.equal(sortToggled, 1, 'Clicking the border sort toggles it')
        await click('sidebar-provider-badge')
        assert.equal(providerPicked, 1, 'Clicking the provider chip opens the picker')
        assert.equal(sortToggled, 1, 'The chip does not toggle the sort')
        await click('sidebar-project-scope')
        assert.equal(scopeChanged, 1)
        await click('sidebar:date:today')
        assert.equal(collapsed, 'date:today')
        await click(`sidebar:${entries[2].key}`)
        assert.equal(chosen, sessions[0].sessionId)
        if (setup.renderer.root.findDescendantById('sidebar-title-detail')) {
          await act(async () => {
            setup.mockInput.pressEscape()
            await new Promise((resolve) => setTimeout(resolve, 60))
          })
          await setup.flush()
          assert.ok(!setup.renderer.root.findDescendantById('sidebar-title-detail'), 'Escape dismisses the shared full-title preview')
        }
        const composeY = setup.renderer.root.findDescendantById('sidebar-new-session')!.y
        await act(async () => {
          scroll.current!.scrollTo(1000)
          await setup.flush()
        })
        assert.match(setup.captureCharFrame(), /Session 24/, 'Last session is reachable')
        assert.equal(setup.renderer.root.findDescendantById('sidebar-new-session')!.y, composeY, 'Compose stays fixed while the list scrolls')
        const offset = scroll.current!.scrollTop
        const frameNode = setup.renderer.root.findDescendantById('session-rail')
        await click('sidebar-action:new')
        assert.equal(created, 2)
        await click('sidebar-action:sort')
        assert.equal(sortToggled, 2)
        const lastAction = setup.renderer.root.findDescendantById('sidebar-action:coordinator')!
        assert.ok(lastAction.x + lastAction.width < width)
        await click('sidebar-action:coordinator')
        assert.equal(scroll.current, null)
        await click('sidebar-tab:sessions')
        await click('sidebar-tab:coordinator')
        assert.equal(scroll.current, null, 'Session content unmounts when Coordinator is selected')
        await click('sidebar-tab:sessions')
        assert.equal(setup.renderer.root.findDescendantById('session-rail'), frameNode, 'Tabs keep the same border frame')
        assert.equal(scroll.current!.scrollTop, offset, 'Returning to Sessions restores its scroll position')
        if (width === 44 && theme === DARK_THEME) console.log(`${density}: row height ${row.height}, spacing ${nextRow.y - row.y}`)
      } finally {
        await act(async () => {
          setup.renderer.destroy()
        })
      }
    }
console.log('Sidebar redesign: narrow/wide, dark/light, all three densities, creation, scope, folding, selection and scroll passed')
process.exit(0)
