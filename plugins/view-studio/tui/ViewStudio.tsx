/** @jsxImportSource @opentui/react */
// The View Studio: compose a transcript view from every choice a built-in
// makes (tui/viewSpec.ts). It is a panel, not a modal: the transcript behind it
// is drawn with the draft, so every change is seen on the real conversation,
// and the specimen at the bottom shows the style fields on a fixed sample even
// when the open session has no prompt, thinking or tool call to show them on.
import { fitText, SpanText } from '../../../tui/opentui/shell/sdk'
import { KeyHints } from '../../../tui/opentui/shell/sdk'
import {
  isStripStat,
  orderStripGroups,
  shapeStripSegments,
  stripBadgeSegment,
  stripFolderLabel,
  stripSeparatorText,
  type ComposerStripPart,
} from '../../../tui/opentui/shell/sdkViews'
import { SubagentRosterList, SubagentStrip, WaitingForAgents } from '../../../tui/opentui/shell/sdkViews'
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { BoxRenderable, MouseEvent } from '@opentui/core'
import { TextAttributes } from '@opentui/core'
import { useViewStudioPlugins } from '../../../lib/plugins/useViewStudioPlugins'
import {
  BUILTIN_VIEW_SPECS,
  CUSTOM_VIEW_NAME_MAX,
  EMPTY_EXPANDED_KEYS,
  IDLE_TICKER_PHRASES,
  ScrollbarThumb,
  TRANSCRIPT_VIEW_LABELS,
  TranscriptCard,
  VIEW_SPEC_BASES,
  ComposerWaitingStatus,
  historicalTurnSummaries,
  VIEW_SPEC_FIELDS,
  VIEW_SPEC_SECTIONS,
  WEB_VIEW_FIELDS,
  WindowButton,
  buildThreadedMessages,
  computeAllLandmarks,
  customViewSpec,
  cycleViewSpecValue,
  densityConfig,
  formatTranscriptCards,
  railFillColor,
  registerTabPaintOccluder,
  renderedBodyLines,
  streamCompletedTurnHint,
  streamLandmarkText,
  transcriptAccent,
  composerPlaceholderText,
  railTitleText,
  tuiGlyph,
  transcriptThemeFor,
  viewTabDisplay,
  tabSlotWidth,
  tabStripPalette,
  tabClosable,
  tabStripName,
  tabPaintWidth,
  TAB_STRIP_BUTTON_WIDTH,
  horizontalTabBarHeight,
  getProviderAccent,
  mixHexColor,
  scrollMarkerGlyph,
  tabSegmentCaps,
  tuiIcon,
  iconSetSegmentCaps,
  usesAgentCardPresentation,
  viewCardStyle,
  viewPlainTurnSummary,
  viewQuietTurns,
  viewSpecField,
  viewSpecDisabledReason,
  viewSpecValueLabel,
  visibleCardsForTranscriptView,
  type CustomView,
  type ScrollMarkerKind,
  type SessionMessage,
  type TabPaintOccluder,
  type TranscriptCardProps,
  type TuiDensity,
  type TuiThemePalette,
  type ViewSpec,
  type ViewSpecField,
  type ViewSpecKey,
} from '../../../tui/opentui/shell/sdkViews'

export type ViewStudioKey = { name: string; sequence: string; ctrl: boolean; meta: boolean; shift: boolean }
export type ViewStudioKeyHandler = (key: ViewStudioKey) => boolean

type Props = {
  theme: TuiThemePalette
  top: number
  width: number
  height: number
  draft: CustomView
  /** The stored view this draft edits, or null for a new one. */
  saved: CustomView | null
  globalDensity: TuiDensity
  onChange: (next: CustomView) => void
  onSave: (asNew: boolean) => void
  onDiscard: () => void
  onDelete: () => void
  runCommand: (id: string) => boolean
  keyHandlerRef: React.MutableRefObject<ViewStudioKeyHandler | null>
}

const FIELDS_BY_SECTION = new Map(VIEW_SPEC_SECTIONS.map((section) => [section, VIEW_SPEC_FIELDS.filter((field) => field.section === section)]))
const SPECIMEN_MIN_ROWS = 12
const SPECIMEN_MAX_ROWS = 26
const MOST_FIELDS = Math.max(...[...FIELDS_BY_SECTION.values()].map((fields) => fields.length))
const PLUGINS_SECTION = VIEW_SPEC_SECTIONS.length

function setField(draft: CustomView, key: ViewSpecKey, value: ViewSpec[ViewSpecKey]): CustomView {
  const overrides: Record<string, unknown> = { ...draft.overrides }
  if (value === BUILTIN_VIEW_SPECS[draft.base][key]) delete overrides[key]
  else overrides[key] = value
  return { ...draft, overrides }
}

function sameView(a: CustomView | null, b: CustomView): boolean {
  if (!a) return false
  return a.name === b.name && a.base === b.base && JSON.stringify(a.overrides) === JSON.stringify(b.overrides)
}

export function ViewStudioOverlay(props: Props) {
  const { theme, top, width, height, draft, saved, keyHandlerRef } = props
  const [sectionIndex, setSectionIndex] = useState(0)
  const [rowIndex, setRowIndex] = useState(0)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [changedOnly, setChangedOnly] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null)
  const plugins = useViewStudioPlugins('tui')
  const sectionCount = VIEW_SPEC_SECTIONS.length + Number(plugins.length > 0)
  // The tab strip's outline is painted after the frame; tell it where the panel is.
  const boxRef = useRef<BoxRenderable | null>(null)
  useLayoutEffect(
    () =>
      registerTabPaintOccluder((): TabPaintOccluder | null => {
        const box = boxRef.current
        return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null
      }),
    [],
  )
  const spec = customViewSpec(draft)
  const base = BUILTIN_VIEW_SPECS[draft.base]
  const activeSection = sectionIndex < sectionCount ? sectionIndex : 0
  const showingPlugins = activeSection === PLUGINS_SECTION
  const changes = VIEW_SPEC_FIELDS.filter((field) => spec[field.key] !== base[field.key])
  const filtering = searching || Boolean(query) || changedOnly
  const terms = query.trim().toLowerCase().split(/\s+/)
  const fields = showingPlugins
    ? []
    : filtering
      ? (changedOnly ? changes : VIEW_SPEC_FIELDS).filter((field) => {
          const text = [field.section, field.label, field.key, field.help].join(' ').toLowerCase()
          return terms.every((term) => text.includes(term))
        })
      : (FIELDS_BY_SECTION.get(VIEW_SPEC_SECTIONS[activeSection]!) ?? [])
  const row = Math.max(0, Math.min(rowIndex, fields.length - 1))
  const focused = fields[row]
  const reason = focused && viewSpecDisabledReason(spec, focused.key)
  // A new view with nothing changed has nothing to lose.
  const dirty = saved ? !sameView(saved, draft) : Object.keys(draft.overrides).length > 0
  const changedCount = changes.length
  const startSearch = () => {
    setSearching(true)
    setRenaming(false)
    setRowIndex(0)
    setConfirm(null)
  }
  const toggleChanges = () => {
    setSearching(false)
    setRenaming(false)
    setQuery('')
    setChangedOnly(!changedOnly)
    setRowIndex(0)
    setConfirm(null)
  }

  const cycle = (field: ViewSpecField, step: 1 | -1) => {
    if (!viewSpecDisabledReason(spec, field.key)) props.onChange(setField(draft, field.key, cycleViewSpecValue(spec, field.key, step)))
  }
  const cycleBase = (step: 1 | -1) => {
    const index = VIEW_SPEC_BASES.indexOf(draft.base)
    props.onChange({ ...draft, base: VIEW_SPEC_BASES[(index + step + VIEW_SPEC_BASES.length) % VIEW_SPEC_BASES.length]! })
  }
  const switchSection = (index: number) => {
    setSearching(false)
    setRenaming(false)
    setChangedOnly(false)
    setQuery('')
    setSectionIndex((index + sectionCount) % sectionCount)
    setRowIndex(0)
    setConfirm(null)
  }
  const resetField = () => {
    if (focused && !reason) props.onChange(setField(draft, focused.key, base[focused.key]))
  }
  const resetAll = () => props.onChange({ ...draft, overrides: {} })
  const requestDiscard = () => {
    if (dirty && confirm !== 'discard') setConfirm('discard')
    else props.onDiscard()
  }
  const requestDelete = () => {
    if (!saved) return
    if (confirm === 'delete') props.onDelete()
    else setConfirm('delete')
  }

  keyHandlerRef.current = (key) => {
    if (searching) {
      if (key.name === 'escape') {
        switchSection(activeSection)
        return true
      }
      if (key.name === 'return') {
        setSearching(false)
        return true
      }
      if (key.name === 'backspace') {
        setQuery(query.slice(0, -1))
        setRowIndex(0)
        return true
      }
      if (key.sequence?.length === 1 && key.sequence >= ' ' && !key.ctrl && !key.meta) {
        setQuery((query + key.sequence).slice(0, 64))
        setRowIndex(0)
        return true
      }
      if (key.name !== 'up' && key.name !== 'down' && key.name !== 'tab') return true
      setSearching(false)
    }
    if (renaming) {
      if (key.name === 'return' || key.name === 'escape') {
        setRenaming(false)
        return true
      }
      if (key.name === 'backspace') {
        props.onChange({ ...draft, name: draft.name.slice(0, -1) })
        return true
      }
      const text = key.sequence
      if (text && text.length === 1 && text >= ' ' && !key.ctrl && !key.meta && draft.name.length < CUSTOM_VIEW_NAME_MAX) {
        props.onChange({ ...draft, name: draft.name + text })
      }
      return true
    }
    const wasConfirm = confirm
    if (wasConfirm) setConfirm(null)
    if (key.name === 'tab') {
      switchSection(activeSection + (key.shift ? -1 : 1))
      return true
    }
    if (/^[1-9]$/.test(key.sequence) && Number(key.sequence) <= sectionCount) {
      switchSection(Number(key.sequence) - 1)
      return true
    }
    if (showingPlugins) {
      const selected = Math.min(rowIndex, plugins.length - 1)
      if (key.name === 'escape') switchSection(0)
      if (key.name === 'up' || key.sequence === 'k') setRowIndex(Math.max(0, selected - 1))
      if (key.name === 'down' || key.sequence === 'j') setRowIndex(Math.min(plugins.length - 1, selected + 1))
      if (key.name === 'return' || key.name === 'space') props.runCommand(plugins[selected]!.id)
      return true
    }
    if (key.sequence === '/') {
      startSearch()
      return true
    }
    if (key.sequence === 'c') {
      toggleChanges()
      return true
    }
    if (key.name === 'pageup' || key.name === 'pagedown') {
      const next = row + (key.name === 'pageup' ? -listRows : listRows)
      setRowIndex(Math.max(0, Math.min(fields.length - 1, next)))
      return true
    }
    if (key.name === 'escape' && filtering && !wasConfirm) {
      switchSection(activeSection)
      return true
    }
    if (key.name === 'escape') {
      if (wasConfirm === 'discard') props.onDiscard()
      else requestDiscard()
      return true
    }
    if (key.name === 's' && !key.ctrl) {
      props.onSave(key.shift || key.sequence === 'S')
      return true
    }
    if (key.sequence === 'x') {
      if (wasConfirm === 'delete') props.onDelete()
      else requestDelete()
      return true
    }
    if (key.name === 'up' || key.sequence === 'k') {
      setRowIndex(Math.max(row - 1, 0))
      return true
    }
    if (key.name === 'down' || key.sequence === 'j') {
      setRowIndex(Math.min(row + 1, fields.length - 1))
      return true
    }
    if (key.name === 'left' || key.sequence === 'h') {
      if (focused) cycle(focused, -1)
      return true
    }
    if (key.name === 'right' || key.sequence === 'l' || key.name === 'space' || key.name === 'return') {
      if (focused) cycle(focused, 1)
      return true
    }
    // A built-in keeps its name and is its own base.
    if (key.sequence === 'r') {
      if (!draft.builtin) setRenaming(true)
      return true
    }
    if (key.sequence === 'b') {
      if (!draft.builtin) cycleBase(1)
      return true
    }
    if (key.sequence === 'B') {
      if (!draft.builtin) cycleBase(-1)
      return true
    }
    if (key.sequence === 'u') {
      resetField()
      return true
    }
    if (key.sequence === 'R') {
      resetAll()
      return true
    }
    if (key.name === 'q' && key.ctrl) return false
    return true
  }

  const inner = width - 2
  const sidebar = width >= 74 && height >= 30
  const beside = sidebar && width >= 126
  // Budget the same padding and inter-tab margins as the wrapping tab bar.
  let tabRows = 1
  let used = 0
  for (const [index, name] of VIEW_SPEC_SECTIONS.entries()) {
    const cells = name.length + Number(index < VIEW_SPEC_SECTIONS.length - 1)
    if (used && used + cells > inner - 2) {
      tabRows++
      used = 0
    }
    used += cells
  }
  const panelHeight = Math.min(height, beside ? MOST_FIELDS + 14 : MOST_FIELDS + SPECIMEN_MAX_ROWS + 14)
  const footerRows = width < (saved ? 54 : 36) ? 2 : 1
  const navRows = sidebar ? 0 : tabRows + 1
  // The navigation rail spans the list and the preview in stacked layouts.
  const bodyRows = panelHeight - 2 - 4 - navRows - 1 - footerRows
  const bodyWidth = inner - (sidebar ? 18 : 0)
  const editorWidth = beside ? 54 : bodyWidth
  const previewWidth = beside ? bodyWidth - editorWidth - 1 : bodyWidth
  // Use spare list space for nearby choices without displacing any settings.
  const options = focused?.options ?? []
  const choiceRows = beside ? Math.max(1, Math.min(6, Math.ceil(options.length / 2), bodyRows - fields.length - 6)) : 0
  const helpRows = beside ? 4 + choiceRows : bodyRows >= 15 ? 3 : reason && bodyRows >= 6 ? 2 : 1
  const available = bodyRows - helpRows - 2
  const previewTarget = spec.paddedPrompts ? 19 : spec.terminalComposer ? 17 : SPECIMEN_MIN_ROWS
  const listRows = Math.max(
    1,
    beside || available < 12 ? available : Math.min(Math.max(6, available - previewTarget - 1), Math.max(6, fields.length, available - SPECIMEN_MAX_ROWS - 1)),
  )
  const specimenRows = beside ? bodyRows - 1 : Math.max(0, available - listRows - 1)
  const labelWidth = Math.min(26, Math.max(10, Math.floor((editorWidth - 8) * 0.57)))
  const valueWidth = Math.max(3, editorWidth - labelWidth - 10)
  const scope = focused?.webOnly ? 'Web only' : focused && WEB_VIEW_FIELDS.has(focused.key) ? 'TUI + Web' : 'TUI only'
  const optionIndex = focused?.options.findIndex((option) => option.value === spec[focused.key]) ?? -1
  const choiceStart = Math.max(0, Math.min(optionIndex - choiceRows, options.length - 2 * choiceRows))
  const listStart = Math.min(Math.max(row - listRows + 1, 0), Math.max(fields.length - listRows, 0))
  const visibleFields = fields.slice(listStart, listStart + listRows)
  const footerHint =
    confirm === 'discard'
      ? 'Discard changes? esc again · s save'
      : confirm === 'delete'
        ? draft.builtin
          ? `Reset ${draft.name} to its defaults? x again · esc keeps`
          : `Delete "${draft.name}"? x again deletes · esc keeps`
        : null

  const pluginRow = Math.min(rowIndex, plugins.length - 1)
  const pluginHeight = beside ? 4 : bodyRows >= 19 ? 3 : 1
  const pluginRows = Math.max(1, Math.floor((bodyRows - 1 - (pluginHeight === 1 ? 2 : 0)) / pluginHeight))
  const pluginStart = Math.max(0, pluginRow - pluginRows + 1)
  const changeRows = beside && specimenRows >= SPECIMEN_MAX_ROWS + 2 ? Math.min(6, specimenRows - SPECIMEN_MAX_ROWS) : 0
  const preview =
    specimenRows > 0 ? (
      <box width={previewWidth} flexDirection="column" overflow="hidden">
        <SpanText fg={theme.muted} wrapMode="none" height={1}>
          {focused ? ` preview · ${focused.label.toLowerCase()}  ` : ' preview'}
          {focused && spec[focused.key] !== base[focused.key] && <span fg={theme.muted}>{viewSpecValueLabel(base, focused.key)} → </span>}
          {focused && <span fg={theme.cyan}>{viewSpecValueLabel(spec, focused.key)}</span>}
          {focused?.webOnly && ' · Web only'}
        </SpanText>
        <box id="view-studio-specimen" height={specimenRows - changeRows} overflow="hidden" flexDirection="column" paddingX={1}>
          <ViewMockup
            base={base}
            height={specimenRows - changeRows}
            spec={spec}
            theme={theme}
            width={previewWidth - 2}
            name={draft.name}
            focus={focused?.key ?? null}
            density={spec.density ?? props.globalDensity}
          />
        </box>
        {changeRows > 0 && (
          <box id="view-studio-changes" height={changeRows} overflow="hidden">
            <Rule theme={theme} width={previewWidth} label={draft.builtin ? 'changes from defaults' : `changes from ${TRANSCRIPT_VIEW_LABELS[draft.base]}`} />
            {!changes.length && <text fg={theme.muted}> No changes yet</text>}
            {changes.slice(0, changeRows - 1).map((field) => (
              <box
                key={field.key}
                height={1}
                paddingX={1}
                onMouseDown={() => {
                  switchSection(VIEW_SPEC_SECTIONS.indexOf(field.section))
                  setRowIndex(FIELDS_BY_SECTION.get(field.section)!.indexOf(field))
                }}
              >
                <SpanText fg={theme.text} wrapMode="none">
                  {field.label}
                  {'  '}
                  <span fg={theme.muted}>{viewSpecValueLabel(base, field.key)}</span> → <span fg={theme.cyan}>{viewSpecValueLabel(spec, field.key)}</span>
                </SpanText>
              </box>
            ))}
          </box>
        )}
      </box>
    ) : null
  const sections = (
    <box
      id="view-studio-tabs"
      width={sidebar ? 18 : inner}
      height={sidebar ? bodyRows : tabRows}
      {...(sidebar ? { border: ['right'] as ['right'], borderColor: theme.border2 } : {})}
      paddingX={sidebar ? 0 : 1}
      flexDirection={sidebar ? 'column' : 'row'}
      flexWrap={sidebar ? 'no-wrap' : 'wrap'}
    >
      {sidebar && (
        <text fg={theme.dim} height={1}>
          {' CATEGORY      #'}
        </text>
      )}
      {VIEW_SPEC_SECTIONS.map((name, index) => {
        const active = !filtering && index === activeSection
        const group = FIELDS_BY_SECTION.get(name)!
        const changed = group.some((field) => spec[field.key] !== base[field.key])
        return (
          <box
            key={name}
            id={`view-studio-tab:${name}`}
            height={1}
            flexDirection="row"
            backgroundColor={active ? theme.surface3 : undefined}
            marginRight={sidebar || index === VIEW_SPEC_SECTIONS.length - 1 ? 0 : 1}
            onMouseDown={() => switchSection(index)}
          >
            {sidebar && <text fg={active ? theme.cyan : theme.dim}>{active ? '▸ ' : index < 9 ? `${index + 1} ` : '  '}</text>}
            <text fg={active ? theme.cyan : theme.muted} width={sidebar ? 11 : undefined} wrapMode="none">
              {name}
            </text>
            {sidebar && (
              <text fg={changed ? theme.amber : theme.dim}>
                {String(group.length).padStart(2)}
                {changed ? '•' : ' '}
              </text>
            )}
          </box>
        )
      })}
    </box>
  )
  return (
    <box
      ref={boxRef}
      id="view-studio"
      position="absolute"
      top={top}
      right={1}
      width={width}
      height={panelHeight}
      border
      borderStyle="rounded"
      borderColor={theme.cyan}
      backgroundColor={theme.surface}
      zIndex={22}
      flexDirection="column"
      title=" VIEW STUDIO "
      titleColor={theme.cyan}
      onMouseScroll={(event: MouseEvent) => {
        const direction = event.scroll?.direction
        const selected = showingPlugins ? pluginRow : row
        const count = showingPlugins ? plugins.length : fields.length
        if (!count) return
        if (direction === 'up') setRowIndex(Math.max(selected - 1, 0))
        else if (direction === 'down') setRowIndex(Math.min(selected + 1, count - 1))
      }}
    >
      <box id="view-studio-name" height={1} paddingX={1} flexDirection="row">
        <text fg={theme.muted} width={6} wrapMode="none">
          Name
        </text>
        <box
          flexGrow={1}
          minWidth={0}
          overflow="hidden"
          flexDirection="row"
          onMouseDown={() => {
            if (!draft.builtin && !showingPlugins) setRenaming(true)
          }}
        >
          <text fg={renaming ? theme.text : theme.cyan} bg={renaming ? theme.surface3 : undefined} wrapMode="none">
            {renaming ? `${draft.name}▏` : draft.name}
          </text>
          <text fg={theme.dim} wrapMode="none">
            {draft.builtin ? '  built-in view' : renaming ? '  ⏎ done' : '  r rename'}
          </text>
        </box>
        {plugins.length ? (
          <WindowButton
            id="view-studio-tab:Plugins"
            label="Plugins"
            theme={theme}
            background={showingPlugins ? theme.surface3 : theme.surface}
            foreground={showingPlugins ? theme.cyan : theme.muted}
            onPress={() => {
              setRenaming(false)
              switchSection(PLUGINS_SECTION)
            }}
          />
        ) : null}
      </box>
      <box id="view-studio-base" height={1} paddingX={1} flexDirection="row">
        {draft.builtin ? (
          <text fg={theme.dim} wrapMode="none">
            {changedCount ? `${changedCount} changed from the defaults · x resets` : 'as it ships · change anything, s saves'}
          </text>
        ) : (
          <>
            <text fg={theme.muted} width={6} wrapMode="none">
              Base
            </text>
            <WindowButton
              id="view-studio-base-prev"
              label="‹"
              theme={theme}
              background={theme.surface}
              foreground={theme.muted}
              onPress={() => cycleBase(-1)}
            />
            <text fg={theme.text} wrapMode="none">{` ${TRANSCRIPT_VIEW_LABELS[draft.base]} `}</text>
            <WindowButton id="view-studio-base-next" label="›" theme={theme} background={theme.surface} foreground={theme.muted} onPress={() => cycleBase(1)} />
            <text fg={theme.dim} wrapMode="none">{`  b base · ${changedCount} changed`}</text>
          </>
        )}
      </box>
      <Rule theme={theme} width={inner} />
      {!sidebar && (
        <>
          {sections}
          <Rule theme={theme} width={inner} />
        </>
      )}
      {showingPlugins ? (
        <box height={1} paddingX={1} flexDirection="row">
          <WindowButton
            id="view-studio-back"
            label="‹ Settings"
            theme={theme}
            background={theme.surface}
            foreground={theme.cyan}
            onPress={() => switchSection(0)}
          />
          <text fg={theme.muted} wrapMode="none">
            {'   ↑↓ select · Enter open · Esc back'}
          </text>
        </box>
      ) : (
        <box height={1} paddingX={1} flexDirection="row">
          <box id="view-studio-search" flexGrow={1} minWidth={0} overflow="hidden" onMouseDown={startSearch}>
            <text fg={searching || query ? theme.cyan : theme.muted} wrapMode="none">
              {searching || query
                ? `/ ${query.slice(-Math.max(4, inner - 25))}${searching ? '▏' : ''}`
                : inner >= 48
                  ? `/ Search ${VIEW_SPEC_FIELDS.length} settings`
                  : '/ Search'}
            </text>
          </box>
          {inner >= 66 && <text fg={theme.dim}>{searching ? 'Enter results · Esc clear   ' : 'Tab category · ↑↓ move · ←→ edit   '}</text>}
          <WindowButton
            id="view-studio-changed"
            label={` c Changed ${changedCount} `}
            theme={theme}
            foreground={changedOnly ? theme.cyan : theme.muted}
            background={changedOnly ? theme.surface3 : theme.surface}
            onPress={toggleChanges}
          />
        </box>
      )}
      <box height={bodyRows} flexDirection="row" overflow="hidden">
        {sidebar && sections}
        <box width={editorWidth} flexDirection="column" overflow="hidden">
          {showingPlugins ? (
            <box id="view-studio-plugins" height={bodyRows} overflow="hidden" flexDirection="column">
              <box height={1} paddingX={1} flexDirection="row" backgroundColor={theme.bg}>
                <text fg={theme.cyan} flexGrow={1}>
                  Plugin settings
                </text>
                <text fg={theme.muted}>{`${pluginRow + 1} / ${plugins.length}`}</text>
              </box>
              {plugins.slice(pluginStart, pluginStart + pluginRows).map((plugin, offset) => {
                const selected = pluginRow === pluginStart + offset
                return (
                  <box
                    key={plugin.id}
                    id={`view-studio-plugin:${plugin.id}`}
                    height={pluginHeight}
                    flexShrink={0}
                    paddingX={1}
                    backgroundColor={selected ? theme.surface3 : undefined}
                    onMouseDown={(event: MouseEvent) => {
                      if (event.button !== 0) return
                      setRowIndex(pluginStart + offset)
                      props.runCommand(plugin.id)
                    }}
                  >
                    <box height={1} flexDirection="row">
                      <text fg={selected ? theme.cyan : theme.text} flexGrow={1} wrapMode="none">{`${selected ? '▸' : ' '} ${plugin.label}`}</text>
                      <text fg={selected ? theme.cyan : theme.dim}>Open ›</text>
                    </box>
                    {pluginHeight > 1 && (
                      <box paddingLeft={2} height={pluginHeight - 1} overflow="hidden">
                        <text fg={theme.muted} wrapMode="word">
                          {plugin.description}
                        </text>
                      </box>
                    )}
                  </box>
                )
              })}
              {pluginHeight === 1 && (
                <text fg={theme.muted} height={2} wrapMode="word">
                  {plugins[pluginRow]?.description}
                </text>
              )}
            </box>
          ) : (
            <>
              <box height={1} paddingX={1} flexDirection="row" backgroundColor={theme.bg}>
                <text fg={theme.cyan} wrapMode="none" flexGrow={1}>
                  {filtering ? (focused?.section ?? 'Results') : VIEW_SPEC_SECTIONS[activeSection]}
                </text>
                <text fg={theme.muted}>{fields.length ? `${row + 1} / ${fields.length}` : '0 matches'}</text>
              </box>
              <box id="view-studio-fields" height={listRows} flexDirection="column" overflow="hidden">
                {!fields.length && <text fg={theme.muted}>{query ? ' No matches · Esc clears search' : ' No changes · c shows all'}</text>}
                {visibleFields.map((field, offset) => {
                  const index = listStart + offset
                  const disabled = !!viewSpecDisabledReason(spec, field.key)
                  const active = index === row
                  const changed = spec[field.key] !== base[field.key]
                  const value = viewSpecValueLabel(spec, field.key)
                  return (
                    <box
                      key={field.key}
                      id={`view-studio-field:${field.key}`}
                      height={1}
                      paddingX={1}
                      flexDirection="row"
                      backgroundColor={active ? theme.surface3 : undefined}
                      onMouseDown={(event: MouseEvent) => {
                        setSearching(false)
                        setConfirm(null)
                        setRowIndex(index)
                        if (event.button === 0 || event.button === 2) cycle(field, event.button === 2 ? -1 : 1)
                      }}
                    >
                      <text fg={active ? theme.cyan : theme.dim} width={2}>
                        {active ? '▸' : ' '}
                      </text>
                      <text fg={disabled ? theme.dim : active ? theme.text : theme.muted} width={labelWidth} wrapMode="none">
                        {fitText(field.label, labelWidth - 1)}
                      </text>
                      <text fg={active ? theme.cyan : theme.dim}>{disabled ? '× ' : '‹ '}</text>
                      <text fg={disabled ? theme.dim : changed ? theme.cyan : theme.text} wrapMode="none">
                        {fitText(value, valueWidth).trimEnd()}
                      </text>
                      <text fg={active ? theme.cyan : theme.dim}>{disabled ? '  ' : ' ›'}</text>
                      <text fg={theme.amber}>{changed ? ' •' : ''}</text>
                      {editorWidth >= 48 && value.length + 4 <= valueWidth && (field.webOnly || !WEB_VIEW_FIELDS.has(field.key)) && (
                        <>
                          <box flexGrow={1} />
                          <text fg={theme.dim} wrapMode="none">
                            {field.webOnly ? 'Web' : 'TUI'}
                          </text>
                        </>
                      )}
                    </box>
                  )
                })}
              </box>
              <Rule theme={theme} width={editorWidth} />
              <box height={helpRows} paddingX={1} overflow="hidden">
                {focused && beside && (
                  <text fg={theme.text} wrapMode="none" height={1}>
                    {fitText(focused.label + ' · ' + viewSpecValueLabel(spec, focused.key), editorWidth - 2)}
                  </text>
                )}
                {reason && (
                  <text fg={theme.amber} wrapMode="word">
                    {reason}
                  </text>
                )}
                {focused && !reason && (
                  <SpanText fg={theme.muted} wrapMode="none">
                    <span fg={theme.cyan}>{scope}</span>
                    {` · ${draft.builtin ? 'Default' : 'Base'} ${viewSpecValueLabel(base, focused.key)} · ${focused.options.length} ${focused.options.length === 1 ? 'choice' : 'choices'}`}
                  </SpanText>
                )}
                {focused && !reason && helpRows > 1 && (
                  <text fg={theme.text} height={2} wrapMode="word">
                    {focused.help}
                  </text>
                )}
                {focused && !reason && beside && options.length > 1 && (
                  <box height={choiceRows} flexDirection="row" flexWrap="wrap" overflow="hidden">
                    {options.slice(choiceStart, choiceStart + 2 * choiceRows).map((option) => {
                      const selected = spec[focused.key] === option.value
                      const cells = Math.floor((editorWidth - 2) / 2)
                      return (
                        <box
                          key={String(option.value)}
                          id={`view-studio-choice:${focused.key}:${String(option.value)}`}
                          height={1}
                          width={cells}
                          backgroundColor={selected ? theme.surface3 : theme.surface}
                          onMouseDown={() => {
                            setSearching(false)
                            setConfirm(null)
                            props.onChange(setField(draft, focused.key, option.value))
                          }}
                        >
                          <text fg={selected ? theme.cyan : theme.muted} wrapMode="none">
                            {fitText((selected ? '✓ ' : '  ') + option.label, cells)}
                          </text>
                        </box>
                      )
                    })}
                  </box>
                )}
              </box>
              {!beside && preview}
            </>
          )}
        </box>
        {beside && <box width={1} border={['left']} borderColor={theme.border2} />}
        {beside && preview}
      </box>
      <Rule theme={theme} width={inner} />
      <box height={footerRows} paddingX={1} flexDirection="row" flexWrap="wrap">
        {showingPlugins ? (
          <KeyHints hint="Open a plugin editor · Esc returns to this draft" theme={theme} fg={theme.muted} width={inner - 2} />
        ) : footerHint ? (
          <KeyHints hint={footerHint} theme={theme} fg={theme.amber} width={inner - 2} />
        ) : (
          <>
            <WindowButton
              id="view-studio-save"
              label={dirty || !saved ? ' s save ' : ' s saved '}
              theme={theme}
              background={theme.surface}
              foreground={dirty || !saved ? theme.cyan : theme.muted}
              onPress={() => props.onSave(false)}
            />
            {saved ? (
              <WindowButton
                id="view-studio-save-as"
                label=" S copy "
                theme={theme}
                background={theme.surface}
                foreground={theme.muted}
                onPress={() => props.onSave(true)}
              />
            ) : null}
            <WindowButton
              id="view-studio-reset"
              label=" u reset "
              theme={theme}
              background={theme.surface}
              foreground={reason ? theme.dim : theme.muted}
              onPress={resetField}
            />
            <WindowButton id="view-studio-reset-all" label=" R all " theme={theme} background={theme.surface} foreground={theme.muted} onPress={resetAll} />
            {saved ? (
              <WindowButton
                id="view-studio-delete"
                label={draft.builtin ? ' x defaults ' : ' x delete '}
                theme={theme}
                tone="danger"
                background={theme.surface}
                foreground={theme.muted}
                onPress={requestDelete}
              />
            ) : null}
            <WindowButton id="view-studio-close" label=" esc " theme={theme} background={theme.surface} foreground={theme.muted} onPress={requestDiscard} />
          </>
        )}
      </box>
    </box>
  )
}

function Rule({ theme, width, label }: { theme: TuiThemePalette; width: number; label?: string }) {
  const text = label ? `─ ${label} ${'─'.repeat(Math.max(width - label.length - 3, 0))}` : '─'.repeat(width)
  return (
    <text fg={theme.border2} height={1} wrapMode="none">
      {text}
    </text>
  )
}

// ── specimen ───────────────────────────────────────────────────────────────

const specimens = new Map<boolean, ReturnType<typeof formatTranscriptCards>>()
function specimenSource(activity = false) {
  const cached = specimens.get(activity)
  if (cached) return cached
  const at = (minute: number) => `2026-01-01T09:${String(minute).padStart(2, '0')}:00.000Z`
  let n = 0
  const message = (type: 'user' | 'assistant', content: unknown, minute: number): SessionMessage => ({
    type,
    uuid: `view-specimen-${(n += 1)}`,
    session_id: 'view-specimen',
    parent_tool_use_id: null,
    timestamp: at(minute),
    message: { role: type, content } as SessionMessage['message'],
  })
  const specimenCards = formatTranscriptCards(
    buildThreadedMessages([
      message('user', 'Why is the build slow?', 0),
      ...(activity ? [] : [message('assistant', [{ type: 'thinking', thinking: 'Check the bundler cache first.' }], 1)]),
      message('assistant', [{ type: 'tool_use', id: 'specimen-tool', name: 'Bash', input: { command: 'npm run build' } }], 1),
      message('user', [{ type: 'tool_result', tool_use_id: 'specimen-tool', content: 'built in 41s' }], 2),
      ...(activity
        ? [
            message('assistant', [{ type: 'tool_use', id: 'specimen-read', name: 'Read', input: { file_path: '/app/README.md' } }], 1),
            message('user', [{ type: 'tool_result', tool_use_id: 'specimen-read', content: 'Cache resets on install.' }], 2),
            message('assistant', 'The **build cache** resets on install.\n\n- Keep `dist` between runs.\n- Check [README.md](README.md).', 2),
          ]
        : [message('assistant', 'The cache is **cold** after every install.', 2)]),
    ]),
  )
  specimens.set(activity, specimenCards)
  return specimenCards
}

const NOOP = () => {}
const NO_SET = new Set<string>()

const visibilitySample = formatTranscriptCards(
  buildThreadedMessages([
    {
      type: 'assistant',
      uuid: 'summary',
      session_id: 'sample',
      provider: 'claude',
      parent_tool_use_id: null,
      message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'Checking the build cache.' }] },
    },
    {
      type: 'user',
      uuid: 'notice',
      session_id: 'sample',
      provider: 'claude',
      parent_tool_use_id: null,
      message: { role: 'user', content: '<task-notification><task-id>build</task-id><summary>Background build finished</summary></task-notification>' },
    },
    {
      type: 'assistant',
      uuid: 'thought',
      session_id: 'sample',
      provider: 'codex',
      parent_tool_use_id: null,
      message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'Compare build times.' }] },
    },
  ]),
)

function ViewSpecimen({
  spec,
  theme,
  width,
  density,
  cursor,
  visibility,
}: {
  visibility: boolean
  spec: ViewSpec
  theme: TuiThemePalette
  width: number
  density: TuiDensity
  cursor: boolean
}) {
  const cards = useMemo(
    () => visibleCardsForTranscriptView(visibility ? visibilitySample : specimenSource(spec.toolRows === 'activity-log'), spec),
    [spec, visibility],
  )
  const landmarks = useMemo(
    () =>
      computeAllLandmarks(
        cards,
        -1,
        -1,
        0,
        null,
        spec.flow === 'stream',
        viewQuietTurns(spec),
        spec.timeMarkers,
        undefined,
        viewPlainTurnSummary(spec)
          ? historicalTurnSummaries(cards, spec.turnBoundaries === 'varied-line' ? 'varied' : spec.turnBoundaries === 'timed-line', spec.timeFormat)
          : undefined,
      ),
    [cards, spec],
  )
  const densityState = densityConfig(density)
  const stream = spec.flow === 'stream'
  return (
    <>
      {cards.map((card, index) => {
        const expanded = spec.foldDefault === 'expand-all' || (stream && (card.category === 'conversation' || card.category === 'insight'))
        const agentsMode = usesAgentCardPresentation(card, spec)
        const bodyLines = renderedBodyLines(card, expanded, densityState.bodyLines, false, agentsMode, stream && card.category === 'conversation')
        const props: TranscriptCardProps = {
          card,
          display: {
            landmarks: landmarks[index] ?? [],
            bodyLines,
            diffView: null,
            codeBlockLineCounts: [],
            headerMeta: card.timestamp ?? '',
            accent: transcriptAccent(card.role, card.provider ?? 'claude'),
            isThinkingCard: card.lines.some((line) => line.tone === 'thinking'),
            categoryEmoji: card.category === 'technical' ? '⚒ ' : '',
            isInsight: false,
            markdownFallbackLines: null,
          },
          theme,
          densityState,
          syntaxStyle: null,
          rightPaneWidth: width + 4,
          isExpanded: expanded,
          hasCursor: cursor && index === cards.length - 1,
          isSelected: cursor && index === cards.length - 1,
          isSearchHit: false,
          isActiveMatch: false,
          bookmarked: false,
          onSelectCard: NOOP,
          thinkingMode: false,
          diffLayout: spec.diffLayout ?? 'stack',
          imessageStyle: false,
          transcriptWidth: 'full',
          streamMode: stream,
          viewStyle: viewCardStyle(spec),
          turnFooter: null,
          agentsMode,
          agentToolCursorKey: null,
          agentToolExpandedKeys: EMPTY_EXPANDED_KEYS,
          agentToolCollapsedKeys: EMPTY_EXPANDED_KEYS,
          onSelectAgentTool: NOOP,
          noteNamespace: 'view-specimen',
          diffNotes: new Map(),
          diffDraft: null,
          hoveredDiffAnchor: null,
          activateDiffHover: NOOP,
          openDiffNote: NOOP,
          sendDiffNoteToComposer: NOOP,
          diffPlain: false,
          diffShowLineNumbers: true,
          diffShowHunkHeaders: true,
          diffRowCursor: 0,
          diffSelectionAnchor: null,
          diffPlainCardKeys: NO_SET,
          diffHiddenLineNumberCardKeys: NO_SET,
          diffHiddenHunkHeaderCardKeys: NO_SET,
          diffRowCursorByCardKey: {},
          diffSelectionAnchorByCardKey: {},
          setDiffRowCursor: NOOP,
          setDiffSelectionAnchor: NOOP,
        }
        return <TranscriptCard key={card.key} {...props} />
      })}
    </>
  )
}

// ── the mock window ────────────────────────────────────────────────────────
// A miniature reader drawn from the draft: every Layout field has a place in
// it, the sample cards carry the Content and Style fields, and whatever the
// focused field changes is marked, or shown as a dim placeholder when it is
// turned off, so a value with nothing on screen to change still says where it
// would be.

type MockRegion =
  | 'agents'
  | 'icons'
  | 'popup'
  | 'window'
  | 'workspace'
  | 'tabs'
  | 'header'
  | 'cards'
  | 'hint'
  | 'reasoning'
  | 'ticker'
  | 'composer'
  | 'sidebar'
  | 'keys'
  | 'rail'
  | 'tabstrip'
  | 'frame'
  | 'fleet'
  | 'taskpanel'
  | 'sidepanel'
  | 'scrollbar'
  | 'status'
  | 'livetext'
  | 'strip'
const FIELD_REGION: Partial<Record<ViewSpecKey, MockRegion>> = {
  iconSet: 'icons',
  agentList: 'agents',
  agentWaiting: 'agents',
  subagentGlyphs: 'agents',
  toolbarIconSet: 'icons',
  railIconSet: 'rail',
  composerIconSet: 'composer',
  tabIconSet: 'tabstrip',
  popupIconSet: 'popup',
  windowIconSet: 'window',
  workspaceIconSet: 'workspace',
  workspaceTabStyle: 'workspace',
  workspaceSwitcher: 'workspace',
  appTabs: 'tabs',
  readerHeader: 'header',
  completedTurnHint: 'hint',
  liveReasoning: 'reasoning',
  idleTicker: 'ticker',
  composer: 'composer',
  contextSidebar: 'sidebar',
  scrollbar: 'scrollbar',
  scrollMarkerJump: 'scrollbar',
  scrollbarStyle: 'scrollbar',
  scrollbarIconSet: 'scrollbar',
  liveText: 'livetext',
  hideIdleStatus: 'status',
  composerStatusMarker: 'status',
  composerStatus: 'status',
  railTitle: 'rail',
  composerPlaceholder: 'composer',
  terminalSessionTitle: 'strip',
  workingAnimation: 'status',
  stripBadge: 'strip',
  stripSeparator: 'strip',
  stripColor: 'strip',
  stripLabels: 'strip',
  stripContextStyle: 'strip',
  stripOrder: 'strip',
  stripFolderStyle: 'strip',
  stripLimits: 'strip',
  stripPr: 'strip',
  stripTokens: 'strip',
  stripCache: 'strip',
  stripLines: 'strip',
  stripDuration: 'strip',
  stripPlugins: 'strip',
  stripRows: 'strip',
  stripModel: 'strip',
  stripEffort: 'strip',
  stripContext: 'strip',
  stripCost: 'strip',
  stripFolder: 'strip',
  stripGit: 'strip',
  stripHints: 'strip',
  stripLayout: 'strip',
  composerTitle: 'composer',
  composerBorder: 'composer',
  composerSize: 'composer',
  composerWidth: 'composer',
  composerFill: 'composer',
  cursor: 'keys',
  stickyHeaders: 'header',
  sessionRail: 'rail',
  sidebarView: 'rail',
  railStyle: 'rail',
  railSections: 'rail',
  railFill: 'rail',
  transcriptFill: 'cards',
  tabs: 'tabstrip',
  tabOrientation: 'tabstrip',
  tabStyle: 'tabstrip',
  tabWidth: 'tabstrip',
  tabClose: 'tabstrip',
  tabNumbers: 'tabstrip',
  tabIcons: 'tabstrip',
  tabSeparators: 'tabstrip',
  tabTitle: 'tabstrip',
  tabStripFill: 'tabstrip',
  tabHover: 'tabstrip',
  tabAccent: 'tabstrip',
  tabActivity: 'tabstrip',
  tabOverflow: 'tabstrip',
  tabTruncate: 'tabstrip',
  focusMode: 'header',
  borders: 'frame',
  focusStripe: 'frame',
  insetPanels: 'frame',
  fleetStrip: 'fleet',
  taskPanel: 'taskpanel',
  sidePanel: 'sidepanel',
  sidePanelPlacement: 'sidepanel',
}
function regionOf(key: ViewSpecKey | null): MockRegion | null {
  if (!key) return null
  const field = viewSpecField(key)
  if (key === 'viewTheme' || field?.webOnly || field?.section === 'Behaviour') return null
  if (FIELD_REGION[key]) return FIELD_REGION[key]
  switch (field?.section) {
    case 'Tabs':
      return 'tabstrip'
    case 'Rail':
      return 'rail'
    case 'Composer':
      return 'composer'
    case 'Strip':
    case 'Stats':
      return 'strip'
    case 'Panels':
      return 'frame'
    default:
      return 'cards'
  }
}

/** A row of the mock, marked with an amber rule when the focused field changes it. */
function MockRow({ theme, marked, children }: { theme: TuiThemePalette; marked: boolean; children: React.ReactNode }) {
  return (
    <box flexDirection="column" flexShrink={0} border={marked ? ['left'] : []} borderStyle="heavy" borderColor={theme.amber} paddingLeft={marked ? 0 : 1}>
      {children}
    </box>
  )
}

function Placeholder({ theme, text }: { theme: TuiThemePalette; text: string }) {
  return (
    <MockRow theme={theme} marked>
      <text fg={theme.dim} wrapMode="none">{`┄ ${text}`}</text>
    </MockRow>
  )
}

const SCROLLBAR_SAMPLE_MARKERS = { 0: 'prompt', 1: 'edit', 3: 'error', 5: 'prompt' } as const satisfies Record<number, ScrollMarkerKind>

function ViewMockup({
  base,
  height,
  spec,
  theme,
  width,
  name,
  focus,
  density,
}: {
  base: ViewSpec
  height: number
  spec: ViewSpec
  theme: TuiThemePalette
  width: number
  name: string
  focus: ViewSpecKey | null
  density: TuiDensity
}) {
  const region = regionOf(focus)
  const marked = (r: MockRegion) => region === r
  // A pin left at "global" is drawn the way the app starts; focus mode hides the rail and header.
  const borders = spec.borders !== false && spec.borderTheme !== 'none'
  const railFill = railFillColor(theme, spec.railFill)
  const readerTheme = useMemo(() => transcriptThemeFor(theme, spec.transcriptFill), [theme, spec.transcriptFill])
  const transcriptFill = readerTheme.surface
  const focusMode = spec.focusMode === true
  const showRail = spec.sessionRail !== false && !focusMode
  const tabsOn = spec.tabs !== false
  const sideTabs = tabsOn && spec.tabOrientation === 'vertical'
  const sidePanel = spec.sidePanel && spec.sidePanel !== 'closed' ? spec.sidePanel : null
  const panelBeside = sidePanel !== null && spec.sidePanelPlacement !== 'bottom'
  const taskPanel = spec.taskPanel === 'open'
  const railWidth = showRail ? 11 : 0
  const verticalTabsWidth = sideTabs ? 7 : 0
  const rightWidth = (panelBeside || taskPanel ? 12 : 0) + (spec.contextSidebar ? 12 : 0)
  // Frame border 2 and a row's marker column 1.
  const scrollbarOn = spec.scrollbar !== 'hidden' || focus === 'scrollbarIconSet'
  const scrollbarMarkersOn = spec.scrollbar === 'markers' || focus === 'scrollbarIconSet'
  const scrollbarWidth = scrollbarOn ? (scrollbarMarkersOn ? 2 : 1) : 0
  const columnWidth = Math.max(width - railWidth - verticalTabsWidth - rightWidth - 3 - scrollbarWidth, 16)
  const hint = useMemo(
    () =>
      spec.completedTurnHint
        ? streamCompletedTurnHint(
            visibleCardsForTranscriptView(specimenSource(spec.toolRows === 'activity-log'), spec),
            viewPlainTurnSummary(spec),
            spec.timeFormat,
          )
        : null,
    [spec],
  )
  const sideLabel = sidePanel ? (viewSpecField('sidePanel')?.options.find((option) => option.value === sidePanel)?.label ?? sidePanel) : ''
  const toolbarIcons = spec.toolbarIconSet ?? spec.iconSet
  const toolbarCaps = iconSetSegmentCaps(toolbarIcons)
  const railIcons = spec.railIconSet ?? spec.iconSet
  const composerIcons = spec.composerIconSet ?? spec.iconSet
  const prompt = spec.composerPrompt === 'auto' ? tuiIcon(composerIcons, 'prompt', '') : tuiGlyph(composerIcons, spec.composerPrompt)
  const showStatus = !spec.hideIdleStatus || (marked('status') && focus !== 'hideIdleStatus')
  const placeholder = composerPlaceholderText(
    focus === 'composerPlaceholder' ? 'Ask about this session…' : showStatus ? 'Follow-up…' : '',
    spec.composerPlaceholder,
  )
  const composerRow = (
    <SpanText id="view-studio-prompt" fg={theme.cyan} wrapMode="none">
      {prompt && prompt + ' '}
      <span fg={theme.muted}>{placeholder}</span>
    </SpanText>
  )
  const tabWidth = width - railWidth
  const compareTabs =
    focus && marked('tabstrip') && spec[focus] !== base[focus] && height >= 17 && tabsOn && !sideTabs && focus !== 'tabs' && focus !== 'tabOrientation'
  const dockFocus = marked('composer') || marked('status') || marked('keys') || marked('agents')
  const readerLimit = dockFocus && spec.composer === 'docked' ? Math.max(3, height - (spec.composerSize === 'tall' ? 11 : 9)) : undefined
  const column = (title: string, lines: string[], r: MockRegion, w: number) => (
    <box flexDirection="column" width={w} border={['left']} borderColor={marked(r) ? theme.amber : theme.border2} paddingLeft={1}>
      <text fg={theme.cyan} wrapMode="none">
        {title}
      </text>
      {lines.map((line) => (
        <text key={line} fg={theme.muted} wrapMode="none">
          {line}
        </text>
      ))}
    </box>
  )
  return (
    <box flexDirection="column" flexShrink={0}>
      {marked('icons') ? (
        <MockRow theme={theme} marked>
          <SpanText id="view-studio-icon-sample" fg={theme.text} wrapMode="none">
            <span bg={toolbarCaps ? theme.surface3 : undefined}>{` ${tuiIcon(toolbarIcons, 'repository', '⎇')} Git `}</span>
            {toolbarCaps ? <span fg={theme.surface3}>{toolbarCaps.right}</span> : null}
            {` ${tuiIcon(toolbarIcons, 'files', '▤')} Files`}
          </SpanText>
        </MockRow>
      ) : null}
      {marked('popup') || marked('window') ? (
        <MockRow theme={theme} marked>
          <text fg={theme.text} wrapMode="none">
            {marked('popup')
              ? `${tuiIcon(spec.popupIconSet ?? spec.iconSet, 'index-search', '⌕')} Search  ${tuiIcon(spec.popupIconSet ?? spec.iconSet, 'detach', '⧉')} Window`
              : `${tuiIcon(spec.windowIconSet ?? spec.iconSet, 'layout', '⊞')} Layout  ${tuiIcon(spec.windowIconSet ?? spec.iconSet, 'expand', '↗')} Expand  ${tuiIcon(spec.windowIconSet ?? spec.iconSet, 'error', '×')} Close`}
          </text>
        </MockRow>
      ) : null}
      {marked('strip') ? (
        <MockRow theme={theme} marked>
          <MockStrip spec={spec} theme={theme} width={width - 1} />
        </MockRow>
      ) : null}
      {marked('workspace') && spec.workspaceSwitcher ? (
        <MockRow theme={theme} marked>
          <WorkspaceSwitcherSample spec={spec} theme={theme} />
        </MockRow>
      ) : marked('workspace') ? (
        <Placeholder theme={theme} text="workspace switcher hidden" />
      ) : null}
      {spec.fleetStrip ? (
        <MockRow theme={theme} marked={marked('fleet')}>
          <SpanText fg={theme.green} wrapMode="none">
            ● 2 running <span fg={theme.dim}>· build · docs</span>
          </SpanText>
        </MockRow>
      ) : marked('fleet') ? (
        <Placeholder theme={theme} text={spec.fleetStrip === false ? 'fleet strip hidden' : 'fleet strip: global'} />
      ) : null}
      {tabsOn && !sideTabs ? (
        <box marginLeft={railWidth} width={tabWidth} flexShrink={0}>
          {compareTabs && (
            <>
              <text fg={theme.muted} wrapMode="none">{`Default · ${viewSpecValueLabel(base, focus)}`}</text>
              <MockTabStrip spec={{ ...spec, [focus]: base[focus] }} theme={theme} width={tabWidth} focus={focus} />
              <text fg={theme.cyan} wrapMode="none">{`Draft · ${viewSpecValueLabel(spec, focus)}`}</text>
            </>
          )}
          <MockTabStrip spec={spec} theme={theme} width={tabWidth} focus={focus} />
        </box>
      ) : marked('tabstrip') && !sideTabs ? (
        <Placeholder theme={theme} text="session tabs off" />
      ) : null}
      <box flexDirection="row" maxHeight={readerLimit} overflow="hidden">
        {showRail ? (
          <box
            flexDirection="column"
            width={railWidth}
            border={borders ? true : []}
            paddingX={borders ? 0 : 1}
            borderStyle="single"
            borderColor={borders ? (marked('rail') ? theme.amber : theme.border2) : spec.insetPanels ? theme.bg : railFill}
            backgroundColor={railFill}
          >
            <text fg={theme.cyan} wrapMode="none">
              {spec.sidebarView === 'coordinator' ? 'TEAM' : railTitleText(spec.railTitle)}
            </text>
            {spec.railSections === 'top' ? (
              <text fg={theme.muted} wrapMode="none">
                ▤ ⌕ ▣ ●
              </text>
            ) : null}
            {focus === 'railIconSet' ? (
              <text fg={theme.muted} wrapMode="none">{`${tuiIcon(railIcons, 'index-search', '⌕')}  ${tuiIcon(railIcons, 'new-session', '+')} New`}</text>
            ) : null}
            {spec.railStyle === 'explorer' ? (
              <>
                <text fg={theme.text} wrapMode="none">
                  ▾ app
                </text>
                <SpanText fg={theme.text} wrapMode="none">
                  │ <span fg={theme.amber}>CC </span>build
                </SpanText>
                <SpanText fg={theme.muted} wrapMode="none">
                  │ <span fg={theme.cyan}>CX </span>docs
                </SpanText>
              </>
            ) : (
              <>
                <SpanText fg={theme.text} wrapMode="none">
                  <span fg={theme.cyan}>{spec.railSelectedMarker}</span> build
                </SpanText>
                <text fg={theme.muted} wrapMode="none">
                  {'  docs'}
                </text>
              </>
            )}
            {spec.railSections === 'bottom' ? (
              <text fg={theme.muted} wrapMode="none">
                ▤ ⌕ ▣ ●
              </text>
            ) : null}
          </box>
        ) : null}
        {sideTabs ? (
          <box flexDirection="column" width={verticalTabsWidth} border={['right']} borderColor={marked('tabstrip') ? theme.amber : theme.border2}>
            <text fg={theme.cyan} wrapMode="none">
              build
            </text>
            <text fg={theme.muted} wrapMode="none">
              docs
            </text>
            <text fg={theme.muted} wrapMode="none">
              fix
            </text>
          </box>
        ) : null}
        <box flexDirection="column" flexGrow={1}>
          <box
            border={borders ? true : []}
            paddingX={borders ? 0 : 1}
            borderStyle="single"
            backgroundColor={transcriptFill}
            borderColor={borders ? (region === 'cards' || marked('frame') ? theme.amber : theme.border2) : spec.insetPanels ? theme.bg : transcriptFill}
            title={borders && !focusMode ? ` ${name} ` : undefined}
            titleColor={theme.cyan}
            flexDirection="row"
          >
            {!borders && spec.focusStripe && (
              <box
                position="absolute"
                left={-1}
                top={0}
                bottom={0}
                width={1}
                border={['left']}
                borderColor={mixHexColor(theme.cyan, theme.surface, 0.52) ?? theme.dim}
              />
            )}
            <box flexDirection="column" width={columnWidth + 1} backgroundColor={transcriptFill}>
              {spec.appTabs ? (
                <MockRow theme={theme} marked={marked('tabs')}>
                  <SpanText fg={theme.muted} wrapMode="none">
                    <span fg={theme.text} bg={theme.surface3}>
                      {' '}
                      Current{' '}
                    </span>
                    {'  Sessions  Agents'}
                  </SpanText>
                </MockRow>
              ) : marked('tabs') ? (
                <Placeholder theme={theme} text="app tabs off" />
              ) : null}
              {spec.readerHeader && !focusMode ? (
                <MockRow theme={theme} marked={marked('header')}>
                  <SpanText fg={theme.cyan} wrapMode="none">
                    {name.toUpperCase()}
                    <span fg={theme.text}>{'  Why is the build slow?'}</span>
                  </SpanText>
                  <text fg={theme.dim} wrapMode="none">
                    ctx 12% · 4 messages · claude
                  </text>
                </MockRow>
              ) : marked('header') ? (
                <Placeholder theme={theme} text={focusMode ? 'focus mode hides the header' : 'reader header off'} />
              ) : null}
              <MockRow theme={theme} marked={marked('cards')}>
                {focus === 'transcriptIconSet' ? (
                  <text
                    fg={theme.muted}
                    wrapMode="none"
                  >{`${tuiIcon(spec.transcriptIconSet ?? spec.iconSet, 'success', '●')} Result  ${tuiIcon(spec.transcriptIconSet ?? spec.iconSet, 'error', '×')} Error`}</text>
                ) : null}
                <ViewSpecimen
                  visibility={focus === 'showClaudeSummaries' || focus === 'showBackgroundNotifications' || focus === 'showThinking'}
                  spec={spec}
                  theme={readerTheme}
                  width={columnWidth}
                  density={density}
                  cursor={spec.cursor === 'card'}
                />
              </MockRow>
              {hint ? (
                <MockRow theme={theme} marked={marked('hint')}>
                  <text fg={theme.dim} wrapMode="none">
                    {streamLandmarkText(hint, columnWidth, viewPlainTurnSummary(spec))}
                  </text>
                </MockRow>
              ) : marked('hint') ? (
                <Placeholder theme={theme} text="turn-done hint off" />
              ) : null}
              {spec.liveReasoning ? (
                <MockRow theme={theme} marked={marked('reasoning')}>
                  <SpanText fg={theme.muted} attributes={TextAttributes.ITALIC} wrapMode="none">
                    ∴ checking lockfile hashes… <span fg={theme.dim}>(thinking)</span>
                  </SpanText>
                </MockRow>
              ) : marked('reasoning') ? (
                <Placeholder theme={theme} text="live reasoning off" />
              ) : null}
              {spec.idleTicker ? (
                <MockRow theme={theme} marked={marked('ticker')}>
                  <text fg={theme.dim} wrapMode="none">{`◦ ${IDLE_TICKER_PHRASES[2]} (idle)`}</text>
                </MockRow>
              ) : marked('ticker') ? (
                <Placeholder theme={theme} text="idle ticker off" />
              ) : null}
              {spec.composer === 'inline' ? (
                <MockRow theme={theme} marked={marked('composer')}>
                  <text fg={theme.border2} wrapMode="none">
                    {'─'.repeat(columnWidth)}
                  </text>
                  {composerRow}
                </MockRow>
              ) : null}
            </box>
            {scrollbarOn ? (
              <>
                <box width={1} flexShrink={0} backgroundColor={theme.surface2}>
                  <ScrollbarThumb
                    id="view-studio-scrollbar-thumb"
                    top={4}
                    size={3}
                    style={spec.scrollbarStyle}
                    color={marked('scrollbar') ? theme.amber : theme.cyan}
                  />
                </box>
                {scrollbarMarkersOn ? (
                  <box width={1} flexShrink={0}>
                    {Object.entries(SCROLLBAR_SAMPLE_MARKERS).map(([row, kind]) => (
                      <box key={row} position="absolute" top={Number(row)} width={1} height={1}>
                        <text fg={kind === 'prompt' ? theme.cyan : kind === 'edit' ? theme.green : theme.red} wrapMode="none">
                          {scrollMarkerGlyph(kind, spec.scrollbarIconSet ?? spec.iconSet)}
                        </text>
                      </box>
                    ))}
                  </box>
                ) : null}
              </>
            ) : null}
            {spec.contextSidebar ? column('CONTEXT', ['12% used', '2 files'], 'sidebar', 12) : null}
          </box>
          {sidePanel && !panelBeside ? (
            <box
              border
              borderStyle="rounded"
              borderColor={marked('sidepanel') ? theme.amber : theme.border2}
              title={` ${sideLabel} `}
              titleColor={theme.cyan}
              height={3}
            >
              <text fg={theme.muted} wrapMode="none">
                the side panel, under the reader
              </text>
            </box>
          ) : null}
        </box>
        {panelBeside
          ? column(sideLabel.toUpperCase().slice(0, 10), ['side panel'], 'sidepanel', 12)
          : taskPanel
            ? column('TASKS', ['▢ fix cache', '▣ profile'], 'taskpanel', 12)
            : null}
      </box>
      {!showRail && marked('rail') ? <Placeholder theme={theme} text={focusMode ? 'focus mode hides the rail' : 'session rail hidden'} /> : null}
      {!scrollbarOn && marked('scrollbar') ? <Placeholder theme={theme} text="scrollbar hidden" /> : null}
      {marked('sidepanel') && !sidePanel ? (
        <Placeholder theme={theme} text={spec.sidePanel === 'closed' ? 'side panel closed on entering' : 'side panel left as is'} />
      ) : null}
      {marked('taskpanel') && !taskPanel ? (
        <Placeholder theme={theme} text={spec.taskPanel === 'closed' ? 'task panel closed on entering' : 'task panel left as is'} />
      ) : null}
      {marked('agents') ? (
        <MockRow theme={theme} marked>
          {spec.agentWaiting ? <WaitingForAgents count={MOCK_AGENTS.length} theme={theme} /> : null}
          {spec.agentList === 'strip' ? (
            <SubagentStrip
              entries={MOCK_AGENTS.map((agent) => ({ id: agent.id, name: agent.type, state: 'running', durationMs: null, threadId: null }))}
              width={width - 1}
              theme={theme}
              onOpen={() => {}}
              glyphs={spec.subagentGlyphs}
              iconSet={spec.iconSet}
            />
          ) : spec.agentList === 'none' && !spec.agentWaiting ? (
            <text fg={theme.dim} wrapMode="none">
              ┄ subagents at work hidden
            </text>
          ) : null}
        </MockRow>
      ) : null}
      {spec.liveText ? (
        <MockRow theme={theme} marked={marked('livetext')}>
          <SpanText fg={theme.text} wrapMode="none">
            The cache is cold after… <span fg={theme.dim}>(streaming)</span>
          </SpanText>
        </MockRow>
      ) : marked('livetext') ? (
        <Placeholder theme={theme} text="live reply drawn in the transcript" />
      ) : null}
      {showStatus && (
        <MockRow theme={theme} marked={marked('status')}>
          <box backgroundColor={spec.composerStatus === 'rail' ? theme.surface2 : undefined}>
            <ComposerWaitingStatus
              startedAt={null}
              seed="view-studio"
              suffix={null}
              theme={theme}
              width={Math.max(1, width - 3)}
              animation={spec.workingAnimation}
              marker={spec.composerStatusMarker !== 'auto' ? tuiGlyph(composerIcons, spec.composerStatusMarker) : spec.composerStatus === 'dot' ? '●' : '▌'}
              preview
            />
          </box>
        </MockRow>
      )}
      {spec.composer === 'docked' ? (
        <box
          backgroundColor={railFillColor(theme, spec.composerFill)}
          paddingY={spec.terminalComposer && spec.composerBorder !== 'rules' ? 1 : 0}
          border={spec.terminalComposer && spec.composerBorder !== 'rules' ? [] : spec.composerBorder === 'rules' ? ['top', 'bottom'] : true}
          borderStyle={spec.composerBorder === 'square' || spec.composerBorder === 'rules' ? 'single' : spec.composerBorder}
          borderColor={marked('composer') ? theme.amber : theme.border2}
          title={spec.composerTitle ? ' To: build · CLAUDE ' : undefined}
          titleColor={theme.dim}
          height={spec.composerSize === 'tall' ? 5 : 3}
          marginLeft={spec.composerWidth === 'reader' ? railWidth : 0}
          paddingX={1}
        >
          {composerRow}
        </box>
      ) : null}
      {marked('agents') && spec.agentList === 'list' ? (
        <MockRow theme={theme} marked>
          <SubagentRosterList agents={MOCK_AGENTS} width={width - 1} height={height} theme={theme} glyphs={spec.subagentGlyphs} iconSet={composerIcons} />
        </MockRow>
      ) : null}
      {focus === 'composerIconSet' ? (
        <text fg={theme.dim} wrapMode="none">
          {`${tuiIcon(composerIcons, 'model', '')} model:auto  ${tuiIcon(composerIcons, 'effort', '')} effort:auto  ${tuiIcon(composerIcons, 'repository', '')} main`}
        </text>
      ) : null}
      {height >= 16 && !marked('strip') && !marked('keys') && (
        <MockRow theme={theme} marked={false}>
          <MockStrip spec={spec} theme={theme} width={width - 1} compact />
        </MockRow>
      )}
      {marked('keys') && (
        <MockRow theme={theme} marked>
          <text fg={theme.dim} wrapMode="none">
            {spec.cursor === 'card' ? 'j/k move · e fold · cursor card lit' : 'j/k scroll · e expand all · no cursor'}
          </text>
        </MockRow>
      )}
    </box>
  )
}

const MOCK_AGENTS = [
  { id: 'a', type: 'general-purpose', activity: 'Reading the lockfile' },
  { id: 'b', type: 'Explore', activity: 'Searching for cache keys' },
]

type MockSegment = { text: string; fg: string; bg?: string; attributes?: number; part?: ComposerStripPart; percent?: number; tightest?: boolean }

/** The composer's bottom strip on sample values, shaped as the dock shapes it. Drawn first so it is never clipped. */
function MockStrip({ spec, theme, width, compact = false }: { spec: ViewSpec; theme: TuiThemePalette; width: number; compact?: boolean }) {
  const entries = shapeStripSegments<MockSegment>(
    [
      { text: spec.permissionGlyphs === 'none' ? 'auto' : spec.permissionGlyphs === 'arrows' ? '» auto' : '▶▶ auto', fg: theme.amber },
      { text: spec.terminalComposer ? 'model:Gemini Helium' : 'model:auto', fg: theme.cyan, part: 'model' },
      { text: 'ctx:42%', fg: theme.green, part: 'context', percent: 42 },
      { text: 'cost:~$1.20', fg: theme.dim, part: 'cost' },
      { text: spec.terminalComposer ? 'effort:high' : 'effort:auto', fg: theme.dim, part: 'effort' },
      { text: 'limit:5h 40%', fg: theme.dim, part: 'limit', tightest: true },
      { text: 'limit:7d 12%', fg: theme.dim, part: 'limit' },
      { text: 'PR #12 Approved', fg: theme.green, part: 'pr' },
      { text: 'tokens:↑42.0k ↓1.2k', fg: theme.dim, part: 'tokens' },
      { text: 'cache:91% hit', fg: theme.dim, part: 'cache' },
      { text: 'lines:~+120 -18', fg: theme.dim, part: 'lines' },
      { text: 'active:4m 10s', fg: theme.dim, part: 'duration' },
    ],
    spec,
    { muted: theme.dim, accent: theme.cyan, bright: theme.text },
  )
  const location = shapeStripSegments<MockSegment>(
    [
      { text: `${stripFolderLabel('/code/app/web', spec.stripFolderStyle, 'web')}  `, fg: theme.dim, part: 'folder' },
      spec.terminalComposer && spec.detailedStrip && spec.stripColor === 'default'
        ? { text: '(main)', fg: theme.violet, part: 'branch', attributes: TextAttributes.BOLD }
        : { text: 'main', fg: theme.green, part: 'branch' },
      { text: '  ~3', fg: theme.amber, part: 'git-count' },
      { text: '  ?1', fg: theme.dim, part: 'git-count' },
    ],
    spec,
    { muted: theme.dim, accent: theme.cyan, bright: theme.text },
  )
  const separator = stripSeparatorText(spec.stripSeparator)
  const badge = stripBadgeSegment(spec.stripBadge, 'Claude', theme.amber, theme.bg)
  const statRow = spec.stripRows === 'two' ? entries.filter(isStripStat) : []
  const [first, middle, last] = orderStripGroups<MockSegment>(
    spec.stripOrder,
    statRow.length ? entries.filter((entry) => !isStripStat(entry)) : entries,
    location,
  )
  const groups = [...(badge ? [[badge]] : []), ...first.map((entry) => [entry]), ...(middle.length ? [middle] : []), ...last.map((entry) => [entry])]
  const segments: MockSegment[] = groups.flatMap((group, index) => (index ? [{ text: separator, fg: theme.dim }, ...group] : group))
  if (spec.terminalComposer && spec.terminalSessionTitle) {
    if (segments.length) segments.push({ text: separator, fg: theme.dim })
    segments.push({ text: 'build', fg: theme.cyan })
  }
  if (spec.terminalComposer && spec.stripHost) segments.unshift({ text: 'dev@host' + separator, fg: theme.cyan })
  if (spec.terminalComposer && spec.stripClock && (!compact || width >= 64)) segments.unshift({ text: '20:02:00' + separator, fg: theme.amber })
  const hintsLeft = spec.stripLayout === 'hints-left'
  const hints = !spec.stripHints ? '' : hintsLeft && spec.briefHints ? '? for shortcuts' : '⏎ send · ⌃R search'
  const statWidth = Math.max(1, width - (hintsLeft && hints ? hints.length + 1 : 0))
  const pad = hintsLeft ? Math.max(0, statWidth - segments.reduce((sum, segment) => sum + segment.text.length, 0)) : 0
  return (
    <box flexDirection="column">
      <box flexDirection="row">
        {hintsLeft && hints && <text fg={theme.muted}>{hints + ' '}</text>}
        <SpanText id="view-studio-strip-sample" wrapMode="char" width={statWidth} maxHeight={compact ? 2 : 4}>
          {' '.repeat(pad)}
          {segments.map((segment, index) => (
            <span key={index} fg={segment.fg} bg={segment.bg} attributes={segment.attributes}>
              {segment.text}
            </span>
          ))}
        </SpanText>
      </box>
      {spec.stripRows === 'two' ? (
        <SpanText wrapMode="char" width={width} height={2}>
          {statRow.map((segment, index) => (
            <span key={index} fg={segment.fg}>{`${index ? separator : ''}${segment.text}`}</span>
          ))}
        </SpanText>
      ) : null}
      {!hintsLeft && (hints || !compact) && (
        <text fg={theme.muted} wrapMode="none">
          {hints || '┄ idle key hints hidden'}
        </text>
      )}
    </box>
  )
}

const MOCK_TABS = [
  { title: 'Why is the build slow?', folder: 'web', provider: 'C', glyph: '', icon: null },
  { title: 'Docs pass', folder: 'docs', provider: 'X', glyph: '✓', icon: 'success' },
  { title: 'Fix flaky test', folder: 'api', provider: 'C', glyph: '◌', icon: 'waiting' },
] as const

function WorkspaceSwitcherSample({ spec, theme }: { spec: ViewSpec; theme: TuiThemePalette }) {
  const caps = tabSegmentCaps(spec.workspaceTabStyle ?? spec.tabStyle)
  const icons = spec.workspaceIconSet ?? spec.iconSet
  const close = tuiIcon(icons, 'error', '×')
  const active = mixHexColor(theme.cyan, theme.surface, 0.32) ?? theme.surface3
  const inactive = theme.surface2
  return (
    <SpanText fg={theme.text} wrapMode="none">
      {caps ? (
        <>
          <span fg={active}>{caps.left}</span>
          <span bg={active}>{` Build ${close} `}</span>
          <span fg={active} bg={caps.joined ? inactive : undefined}>
            {caps.right}
          </span>
          {caps.joined ? <span bg={inactive}> </span> : <span fg={inactive}>{caps.left}</span>}
          <span bg={inactive}>{` Docs ${close} `}</span>
          <span fg={inactive}>{caps.right}</span>
        </>
      ) : (
        `[ Build ${close} ] [ Docs ${close} ]`
      )}
      {`  ${tuiIcon(icons, 'new-session', '+')}`}
    </SpanText>
  )
}

/** The tab strip as the view's Tabs fields draw it, on three sample sessions. */
function MockTabStrip({ spec, theme, width, focus }: { spec: ViewSpec; theme: TuiThemePalette; width: number; focus: ViewSpecKey | null }) {
  const display = viewTabDisplay(spec)
  const { tabStyle: style, iconSet } = display
  const fill = railFillColor(theme, display.tabStripFill)
  const accent = display.tabAccent === 'off' ? theme.cyan : getProviderAccent('claude')
  const palette = tabStripPalette(theme, display, accent, fill)
  const caps = tabSegmentCaps(style)
  const hover = focus === 'tabHover' ? display.tabHover : 'none'
  const titles = MOCK_TABS.map((tab) =>
    display.tabTitle === 'folder' ? tab.folder : display.tabTitle === 'folder-title' ? `${tab.folder} · ${tab.title}` : tab.title,
  )
  // The miniature has just the list and new-tab buttons, without the window controls.
  const available = width - 2 * TAB_STRIP_BUTTON_WIDTH
  // Use fewer sessions to expose width caps, and enough sessions to overflow when requested.
  const count = focus === 'tabOverflow' ? Math.max(6, Math.ceil(width / 10)) : focus === 'tabWidth' ? 1 : titles.length
  const slot = tabSlotWidth(display, available, count, () => Math.max(...titles.map((title) => title.length)))
  const visible = Math.min(count, Math.floor(available / slot))
  const paint = tabPaintWidth(style, slot)
  const parts = Array.from({ length: visible }, (_, i) => {
    const index = i % MOCK_TABS.length
    const tab = MOCK_TABS[index]!
    const active = i === 0
    const over = i === 1
    const glyph =
      index === 2
        ? display.tabActivity === 'off'
          ? ''
          : display.tabActivity === 'dot'
            ? '●'
            : '⠹'
        : tab.icon
          ? tuiIcon(iconSet, tab.icon, tab.glyph)
          : tab.glyph
    const label =
      (display.tabNumbers ? `${i + 1} ` : '') +
      (display.tabIcons === 'provider' ? `${tab.provider} ` : '') +
      (display.tabIcons !== 'none' && glyph ? glyph + ' ' : '') +
      titles[index]
    const text = tabStripName(label, paint, '', tabClosable(display, active), display.tabTruncate, tuiIcon(iconSet, 'error', '×'))
    const bg = active
      ? caps || style === 'pills'
        ? palette.activePillFill
        : (palette.selectedFill ?? (style === 'chrome' || style === 'boxed' || style === 'windows' ? theme.surface : fill))
      : over && (hover === 'tint' || hover === 'pill')
        ? palette.hoverFill
        : style === 'windows' || (caps?.joined && i % 2)
          ? palette.alternateTabFill
          : caps
            ? palette.segmentFill
            : fill
    return { text, bg, active, over }
  })
  const more = display.tabOverflow === 'more' && count > visible
  return (
    <box backgroundColor={fill} width={width} flexShrink={0}>
      {horizontalTabBarHeight(style, hover) === 2 && (
        <SpanText wrapMode="none" fg={theme.border2}>
          {parts.map(({ active, over }, i) => {
            const raised = (active && (style === 'chrome' || style === 'windows')) || style === 'boxed' || (over && hover === 'raise')
            return (
              <span key={i} fg={active ? accent : theme.border2}>
                {raised ? (style === 'boxed' ? '┌' : '╭') + '─'.repeat(slot - 2) + (style === 'boxed' ? '┐' : '╮') : ' '.repeat(slot)}
              </span>
            )
          })}
        </SpanText>
      )}
      <SpanText fg={theme.muted} wrapMode="none">
        {parts.map(({ text, active, over, bg }, i) => {
          const fg = active ? (caps || style === 'pills' ? theme.text : accent) : over && hover === 'accent' ? accent : theme.muted
          const edge = style === 'boxed' || (active && style === 'chrome') || (over && hover === 'raise')
          const separator = display.tabSeparators && i > 0 && style !== 'windows' && !(i === 1 && style === 'chrome')
          return (
            <span key={i}>
              {caps ? (
                <span fg={bg} bg={fill}>
                  {caps.joined && i ? ' ' : caps.left}
                </span>
              ) : (
                <span fg={active ? accent : theme.border2} bg={bg}>
                  {edge || separator ? '│' : ' '}
                </span>
              )}
              <span fg={fg} bg={bg} attributes={(active && style === 'minimal') || (over && hover === 'text') ? TextAttributes.BOLD : undefined}>
                {text}
              </span>
              {caps ? (
                <span fg={bg} bg={caps.joined ? parts[i + 1]?.bg : fill}>
                  {caps.right}
                </span>
              ) : (
                <span fg={active ? accent : theme.border2} bg={bg}>
                  {edge ? '│' : ' '}
                </span>
              )}
              {' '.repeat(slot - paint)}
            </span>
          )
        })}
        <span fg={theme.muted}>{more ? ` +${count - visible} ▾` : ' +  ▾ '}</span>
      </SpanText>
      {(style === 'underline' || hover === 'underline') && (
        <SpanText fg={accent} wrapMode="none">
          {parts.map(({ active, over }, i) => (
            <span key={i} fg={active ? accent : theme.muted}>
              {((active && style === 'underline') || (over && hover === 'underline') ? '━' : ' ').repeat(slot)}
            </span>
          ))}
        </SpanText>
      )}
    </box>
  )
}
