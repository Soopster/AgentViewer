'use client'

import { LEGACY_SESSION_PROVIDER } from '@/lib/extensions/providers/catalog'
import { useIndexedMessageSearch } from './command-palette/useIndexedMessageSearch'
import { usePaletteActions } from './command-palette/paletteActions'

import { type CommandPaletteProps, type PaletteItem, type IndexedMessageItem } from './command-palette/types'
import { MESSAGE_SEARCH_RESULT_LIMIT, sessionTabKey, getSessionTitle, getSessionKeywords, getSessionSortMs, sessionFromPersistedRecord, bestScore, highlightTermsForQuery, highlightedSnippetParts } from './command-palette/searchModel'
import { providerStyle, providerIconLabel, messageTypeLabel, formatMessageMatchTime } from './command-palette/presentation'

import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { FolderOpen, Search } from 'lucide-react'

import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command'
import { normalizeProjectPath, pathBasename, sameProjectPath } from '@/lib/projectPaths'
import { applyTheme, getCurrentTheme, subscribeTheme, THEME_GROUPS, THEME_META } from '@/lib/themes'

import type { Session } from '@/lib/types'

function ActiveDot() {
  return (
    <span
      title="Active"
      aria-label="Active"
      className="ml-auto inline-flex size-2.5 shrink-0 rounded-full bg-[var(--violet)] shadow-[0_0_0_3px_var(--violet-glow)]"
    />
  )
}

function PaletteMetaChip({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className="ml-auto inline-flex min-w-6 max-w-16 shrink-0 items-center justify-center truncate rounded-full border border-[var(--border)] bg-[var(--surface-3)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--text-3)]"
    >
      {children}
    </span>
  )
}

function ShortcutChip({ value }: { value: string }) {
  const compact = value
    .replace(/^Ctrl\s+/i, '^')
    .replace(/^Project$/i, 'Prj')
    .replace(/^All$/i, 'All')
    .replace(/^On$/i, 'On')
    .replace(/^Off$/i, 'Off')
  return <PaletteMetaChip title={value}>{compact}</PaletteMetaChip>
}

export default function CommandPalette({
  open,
  onOpenChange,
  sessions,
  selectedSession,
  selectedProject,
  provider,
  providerInstanceId,
  providerInstances,
  scopeMode,
  scopeProjectName,
  includeWorktrees,
  messagePaneCollapsed,
  messageViewMaximized,
  messageViewFullscreen,
  canMaximizeMessageView,
  canOpenGit,
  onSelectSession,
  onSelectProject,
  onChangeProvider,
  onChangeScope,
  onToggleWorktrees,
  onToggleMessagePane,
  rightPanelOpen,
  rightPanelAvailability,
  onToggleRightPanel,
  onOpenRightPanelSurface,
  onToggleMessageViewMaximized,
  onEnterMessageViewFullscreen,
  onOpenPlugins,
  spacesCommands,
}: CommandPaletteProps) {
  const props = { selectedSession, selectedProject, provider, providerInstanceId, providerInstances, scopeMode, scopeProjectName, includeWorktrees, messagePaneCollapsed, messageViewMaximized, messageViewFullscreen, canMaximizeMessageView, canOpenGit, onChangeProvider, onChangeScope, onToggleWorktrees, onToggleMessagePane, rightPanelOpen, rightPanelAvailability, onToggleRightPanel, onOpenRightPanelSurface, onToggleMessageViewMaximized, onEnterMessageViewFullscreen, onOpenPlugins, spacesCommands }
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Map<string, HTMLButtonElement> | null>(null)
  if (itemRefs.current === null) itemRefs.current = new Map<string, HTMLButtonElement>()
  const activeIdRef = useRef<string | null>(null)
  const lastKeyboardMoveAtRef = useRef(0)
  const theme = useSyncExternalStore(subscribeTheme, getCurrentTheme, () => 'dark')
  const deferredQuery = useDeferredValue(query)
  const normalizedQuery = deferredQuery.trim().toLowerCase()
  const { indexedResults, indexedLoading, indexRebuild, rebuildSearchIndex } = useIndexedMessageSearch({
    open, query: deferredQuery, includeWorktrees, scopeMode,
    selectedProjectDir: selectedProject?.dir, selectedSessionCwd: selectedSession?.cwd,
  })

  useEffect(() => {
    if (!open) return
    setQuery('')
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [open])

  const actions = usePaletteActions(props, { indexRebuild, rebuildSearchIndex })

  const projectItems = useMemo(() => {
    const groups = new Map<string, {
      projectDir: string
      projectName: string
      sessions: Session[]
      keywords: string[]
      score: number
      active: boolean
    }>()

    for (const session of sessions) {
      const normalizedDir = normalizeProjectPath(session.cwd) || '—'
      const projectName = pathBasename(normalizedDir) || '—'
      const current = groups.get(normalizedDir)
      const keywords = getSessionKeywords(session)
      if (current) {
        current.sessions.push(session)
        current.keywords.push(...keywords)
        current.score = Math.max(current.score, getSessionSortMs(session))
        continue
      }
      groups.set(normalizedDir, {
        projectDir: normalizedDir,
        projectName,
        sessions: [session],
        keywords,
        score: getSessionSortMs(session),
        active: sameProjectPath(selectedProject?.dir, normalizedDir),
      })
    }

    return [...groups.values()]
      .map((group) => {
        const score = normalizedQuery
          ? bestScore([group.projectName, group.projectDir, ...group.keywords], normalizedQuery)
          : group.score
        return {
          id: `project:${group.projectDir}`,
          label: group.projectName,
          description: group.projectDir === '—' ? 'Unknown project path' : group.projectDir,
          icon: <FolderOpen size={16} />,
          shortcut: `${group.sessions.length}`,
          active: group.active,
          group: 'projects' as const,
          keywords: [group.projectName, group.projectDir, ...group.keywords],
          score,
          run: () => onSelectProject(group.projectDir, group.projectName, group.sessions),
        }
      })
      .filter((item) => normalizedQuery ? item.score >= 0 : true)
      .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
      .slice(0, 8)
  }, [onSelectProject, normalizedQuery, selectedProject?.dir, sessions])

  const sessionItems = useMemo(() => {
    return sessions
      .map((session) => {
        const title = getSessionTitle(session)
        const project = session.cwd ? pathBasename(session.cwd) || session.cwd : 'No project'
        const keywords = getSessionKeywords(session)
        const score = normalizedQuery
          ? bestScore(keywords, normalizedQuery)
          : getSessionSortMs(session)
        return {
          id: `session:${sessionTabKey(session)}`,
          label: title,
          description: session.cwd ? `${project} · ${session.provider ?? LEGACY_SESSION_PROVIDER}` : (session.provider ?? LEGACY_SESSION_PROVIDER),
          icon: <Search size={16} />,
          shortcut: session.sessionId.slice(-6),
          active: sessionTabKey(session) === sessionTabKey(selectedSession ?? { sessionId: '', provider: 'claude' }),
          group: 'sessions' as const,
          keywords,
          score,
          run: () => onSelectSession(session),
        }
      })
      .filter((item) => normalizedQuery ? item.score >= 0 : true)
      .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
      .slice(0, 12)
  }, [onSelectSession, normalizedQuery, selectedSession, sessions])

  const indexedMessageItems = useMemo((): IndexedMessageItem[] => {
    if (normalizedQuery.length < 2) return []
    const highlightTerms = highlightTermsForQuery(deferredQuery)
    return indexedResults
      .filter((result) => result.matches.length > 0)
      .flatMap((result) => {
        const session = sessionFromPersistedRecord(result.session)
        const project = result.session.cwd ? pathBasename(result.session.cwd) || result.session.cwd : 'No project'
        return result.matches.map((match, matchIndex) => {
          const matchTime = formatMessageMatchTime(match.timestampMs)
          const metaParts = [messageTypeLabel(match.type), project, matchTime]
            .filter((part): part is string => Boolean(part))
          const meta = metaParts.join(' · ')
          return {
            id: `message:${result.session.key}:${match.messageKey}`,
            label: result.session.title,
            description: match.snippet,
            icon: <Search size={16} />,
            shortcut: result.matches.length > 1 ? `${result.matches.length}` : undefined,
            active: sessionTabKey(session) === sessionTabKey(selectedSession ?? { sessionId: '', provider: 'claude' }),
            group: 'messages' as const,
            keywords: [result.session.title, result.session.cwd ?? '', project, meta, match.snippet],
            score: match.score + result.score / 1000 - matchIndex / 100,
            provider: result.session.provider,
            meta,
            matchCount: result.matches.length,
            snippetParts: highlightedSnippetParts(match.snippet, highlightTerms),
            timestampMs: match.timestampMs,
            run: () => onSelectSession(session, match.uuid),
          }
        })
      })
      .sort((a, b) => b.score - a.score || (b.timestampMs ?? 0) - (a.timestampMs ?? 0) || a.label.localeCompare(b.label))
      .slice(0, MESSAGE_SEARCH_RESULT_LIMIT)
  }, [deferredQuery, indexedResults, normalizedQuery.length, onSelectSession, selectedSession])

  const themeItems = useMemo(() => THEME_GROUPS.map((group) => {
    const items = group.themes
      .map((themeName) => {
        const meta = THEME_META[themeName]
        const score = normalizedQuery
          ? bestScore([meta.label, themeName, meta.category, 'theme'], normalizedQuery)
          : 0
        return {
          id: `theme:${themeName}`,
          label: meta.label,
          description: `${group.label} theme`,
          icon: meta.icon,
          shortcut: theme === themeName ? 'Active' : undefined,
          active: theme === themeName,
          group: 'themes' as const,
          keywords: [meta.label, themeName, meta.category, 'theme'],
          score,
          run: () => {
            applyTheme(themeName)
          },
        }
      })
      .filter((item) => normalizedQuery ? item.score >= 0 : true)
      .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))

    return { ...group, items }
  }).filter((group) => group.items.length > 0), [normalizedQuery, theme])

  const filteredActions = useMemo(
    () => actions.filter((item) => (normalizedQuery ? item.keywords.join(' ').toLowerCase().includes(normalizedQuery) || item.label.toLowerCase().includes(normalizedQuery) : true)),
    [actions, normalizedQuery],
  )

  const themeFlatItems = useMemo(() => themeItems.flatMap((group) => group.items), [themeItems])

  const visibleItems = useMemo(
    () => [...filteredActions, ...projectItems, ...sessionItems, ...indexedMessageItems, ...themeFlatItems],
    [filteredActions, indexedMessageItems, projectItems, sessionItems, themeFlatItems],
  )

  useEffect(() => {
    if (!open) {
      activeIdRef.current = null
      setActiveId(null)
      return
    }
    if (activeId && visibleItems.some((item) => item.id === activeId)) return
    const nextId = visibleItems[0]?.id ?? null
    activeIdRef.current = nextId
    setActiveId(nextId)
  }, [activeId, open, visibleItems])

  const activeIndex = visibleItems.findIndex((item) => item.id === activeId)
  const activeItem = activeIndex >= 0 ? visibleItems[activeIndex] : null

  useEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])

  function scrollItemIntoView(id: string) {
    const list = listRef.current
    const item = itemRefs.current?.get(id)
    if (!list || !item) return

    const buffer = 12
    const listRect = list.getBoundingClientRect()
    const itemRect = item.getBoundingClientRect()
    const itemTop = itemRect.top - listRect.top + list.scrollTop
    const itemBottom = itemTop + item.offsetHeight
    const viewTop = list.scrollTop
    const viewBottom = viewTop + list.clientHeight

    if (visibleItems[0]?.id === id) {
      list.scrollTop = 0
      return
    }

    if (itemTop < viewTop + buffer) {
      list.scrollTop = Math.max(0, itemTop - buffer)
      return
    }

    if (itemBottom > viewBottom - buffer) {
      list.scrollTop = itemBottom - list.clientHeight + buffer
    }
  }

  function moveActive(delta: number) {
    if (visibleItems.length === 0) return
    const currentId = activeIdRef.current
    const currentIndex = currentId ? visibleItems.findIndex((item) => item.id === currentId) : -1
    const nextIndex = currentIndex < 0
      ? 0
      : Math.max(0, Math.min(visibleItems.length - 1, currentIndex + delta))
    const nextId = visibleItems[nextIndex]?.id ?? null
    activeIdRef.current = nextId
    lastKeyboardMoveAtRef.current = Date.now()
    setActiveId(nextId)
    if (nextId) requestAnimationFrame(() => scrollItemIntoView(nextId))
  }

  function runItem(item: PaletteItem) {
    void item.run()
    if (item.closeOnRun !== false) onOpenChange(false)
  }

  function captureItemRef(id: string) {
    return (node: HTMLButtonElement | null) => {
      if (node) itemRefs.current?.set(id, node)
      else itemRefs.current?.delete(id)
    }
  }

  function activateFromPointer(id: string, event: React.PointerEvent<HTMLButtonElement>) {
    if (event.type === 'pointerenter' && Date.now() - lastKeyboardMoveAtRef.current < 250) return
    activeIdRef.current = id
    setActiveId((current) => current === id ? current : id)
  }

  const hasResults = visibleItems.length > 0
  const showIndexedLoading = indexedLoading && normalizedQuery.length >= 2 && indexedMessageItems.length === 0

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} className="max-w-[760px]">
      <Command>
        <div
          className="flex shrink-0 items-center justify-between gap-5 rounded-[12px] border border-[var(--border)] bg-[var(--surface)]"
          style={{ padding: '14px 16px' }}
        >
          <div className="min-w-0">
            <div className="font-sans text-[12px] font-semibold text-[var(--text)]">
              Command Palette
            </div>
            <div className="mt-1 truncate font-mono text-[11px] text-[var(--text-3)]">
              Search sessions, projects, message text, providers, and view controls.
            </div>
          </div>
          <div className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1 font-mono text-[9px] text-[var(--text-3)]">
            Ctrl K
          </div>
        </div>
        <CommandInput
          ref={inputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActiveId(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              moveActive(1)
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault()
              moveActive(-1)
            }
            if (event.key === 'Enter' && activeItem) {
              event.preventDefault()
              runItem(activeItem)
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              onOpenChange(false)
            }
          }}
          placeholder="Search messages, sessions, projects, commands, or providers..."
        />
        <CommandList ref={listRef}>
          {!hasResults && normalizedQuery && !showIndexedLoading ? (
            <CommandEmpty>{indexedLoading ? 'Searching indexed messages...' : 'No matches found.'}</CommandEmpty>
          ) : null}

          {filteredActions.length > 0 && (
            <CommandGroup heading="Actions">
              {filteredActions.map((item) => (
                  <CommandItem
                    ref={captureItemRef(item.id)}
                    key={item.id}
                    active={item.id === activeId}
                    onPointerEnter={(event) => activateFromPointer(item.id, event)}
                    onPointerMove={(event) => activateFromPointer(item.id, event)}
                    onClick={() => runItem(item)}
                    title={item.description}
                  >
                    <span className="flex size-6 shrink-0 items-center justify-center text-[var(--cyan)]">
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-[13px] text-[var(--text)]">{item.label}</span>
                      <span className="block truncate font-mono text-[11px] text-[var(--text-3)]">{item.description}</span>
                    </span>
                    {item.active ? (
                      <ActiveDot />
                    ) : item.shortcut ? (
                      <ShortcutChip value={item.shortcut} />
                    ) : null}
                  </CommandItem>
                ))}
            </CommandGroup>
          )}

          {projectItems.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Projects">
                {projectItems.map((item) => (
                  <CommandItem
                    ref={captureItemRef(item.id)}
                    key={item.id}
                    active={item.id === activeId}
                    onPointerEnter={(event) => activateFromPointer(item.id, event)}
                    onPointerMove={(event) => activateFromPointer(item.id, event)}
                    onClick={() => runItem(item)}
                    title={item.description}
                  >
                    <span className="flex size-6 shrink-0 items-center justify-center text-[var(--violet)]">
                      {item.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-[13px] text-[var(--text)]">{item.label}</span>
                      <span className="block truncate font-mono text-[11px] text-[var(--text-3)]">{item.description}</span>
                    </span>
                    <ShortcutChip value={item.shortcut ?? ''} />
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}

          {sessionItems.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Sessions">
                {sessionItems.map((item) => {
                  const provider = sessions.find((session) => sessionTabKey(session) === item.id.slice('session:'.length))?.provider ?? LEGACY_SESSION_PROVIDER
                  const style = providerStyle(provider)
                  return (
                    <CommandItem
                      ref={captureItemRef(item.id)}
                      key={item.id}
                      active={item.id === activeId}
                      onPointerEnter={(event) => activateFromPointer(item.id, event)}
                      onPointerMove={(event) => activateFromPointer(item.id, event)}
                      onClick={() => runItem(item)}
                      title={item.description}
                    >
                      <span
                        className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border font-mono text-[9px] font-semibold"
                        style={{ color: style.color, background: style.background, borderColor: style.border }}
                        title={provider}
                      >
                        {providerIconLabel(provider)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-[13px] text-[var(--text)]">{item.label}</span>
                        <span className="block truncate font-mono text-[11px] text-[var(--text-3)]">{item.description} · {provider}</span>
                      </span>
                      <PaletteMetaChip title={item.shortcut}>{item.shortcut}</PaletteMetaChip>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            </>
          )}

          {showIndexedLoading && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Messages">
                <div className="px-3 py-3 font-mono text-[11px] text-[var(--text-3)]">
                  Searching indexed messages...
                </div>
              </CommandGroup>
            </>
          )}

          {indexedMessageItems.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Messages">
                {indexedMessageItems.map((item) => {
                  const style = providerStyle(item.provider)
                  return (
                    <CommandItem
                      ref={captureItemRef(item.id)}
                      key={item.id}
                      active={item.id === activeId}
                      onPointerEnter={(event) => activateFromPointer(item.id, event)}
                      onPointerMove={(event) => activateFromPointer(item.id, event)}
                      onClick={() => runItem(item)}
                      title={`${item.label} · ${item.meta}\n${item.description}`}
                    >
                      <span
                        className="inline-flex size-7 shrink-0 items-center justify-center rounded-full border font-mono text-[9px] font-semibold"
                        style={{ color: style.color, background: style.background, borderColor: style.border }}
                        title={item.provider}
                      >
                        {providerIconLabel(item.provider)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium text-[13px] text-[var(--text)]">{item.label}</span>
                          <span className="max-w-[45%] shrink-0 truncate font-mono text-[10px] text-[var(--text-3)]">
                            {item.meta}
                          </span>
                        </span>
                        <span
                          className="mt-0.5 block font-mono text-[11px] leading-[1.45] text-[var(--text-3)]"
                          style={{
                            display: '-webkit-box',
                            overflow: 'hidden',
                            WebkitBoxOrient: 'vertical',
                            WebkitLineClamp: 2,
                          }}
                        >
                          {item.snippetParts.map((part, index) => part.highlight ? (
                            <mark
                              key={`${item.id}:hit:${index}`}
                              className="rounded-[3px] px-0.5 text-[var(--text)]"
                              style={{ background: 'color-mix(in_srgb,var(--cyan)_24%,transparent)' }}
                            >
                              {part.text}
                            </mark>
                          ) : (
                            <span key={`${item.id}:text:${index}`}>{part.text}</span>
                          ))}
                        </span>
                      </span>
                      <PaletteMetaChip title={`${item.matchCount} matches in this session`}>{item.matchCount}</PaletteMetaChip>
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            </>
          )}

          {themeItems.length > 0 && (
            <>
              <CommandSeparator />
              {themeItems.map((group) => (
                <CommandGroup key={group.category} heading={`${group.label} themes`}>
                  {group.items.map((item) => (
                    <CommandItem
                      ref={captureItemRef(item.id)}
                      key={item.id}
                      active={item.id === activeId}
                      onPointerEnter={(event) => activateFromPointer(item.id, event)}
                      onPointerMove={(event) => activateFromPointer(item.id, event)}
                      onClick={() => runItem(item)}
                      title={item.description}
                    >
                      <span className="inline-flex size-6 shrink-0 items-center justify-center text-[var(--cyan)]">
                        {item.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-[13px] text-[var(--text)]">{item.label}</span>
                        <span className="block truncate font-mono text-[11px] text-[var(--text-3)]">{item.description}</span>
                      </span>
                      {item.active ? (
                        <ActiveDot />
                      ) : item.shortcut ? (
                        <ShortcutChip value={item.shortcut} />
                      ) : null}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
