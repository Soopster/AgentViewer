/** @jsxImportSource @opentui/react */
// TUI entry for the Skill picker: loaded on first open, never at boot.
import { WindowedRows } from '../../../tui/opentui/shell/sdk'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BoxRenderable, ScrollBoxRenderable } from '@opentui/core'
import { useTuiIcons, KeyHints, rowMouse } from '../../../tui/opentui/shell/sdk'
import { PLUGIN_API_VERSION, type PluginViewModule } from '../../../lib/plugins/types'
import type { SkillsSnapshot } from '../../../lib/plugins/skillsManager'
import { composerSkillsFromSnapshot } from '../../../lib/skillPicker/list'
import { planSkillInsert } from '../../../lib/skillPicker/insert'
import type { ComposerSkill } from '../../../lib/skillPicker/types'
import { frecencyKey, readFrecencyScores, recordFrecencyUse } from '../../../lib/tuiFrecency'
import { fitText, type TuiPluginView, type TuiPluginViewProps, type TuiThemePalette } from '../../../tui/opentui/shell/sdk'
import { installTarget, pickerRows, skillPreviewLines, selectedSkillPreview } from '../model'
import { addSkillChip } from '../chips'
import { subscribeSkillQuery, takeSkillQuery } from '../seed'

type Mode =
  | { kind: 'browse' }
  | { kind: 'choose'; skill: ComposerSkill }
  | { kind: 'install'; skill: ComposerSkill; summary: string; previewId?: string; targetId?: string; blocked: boolean }

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

function pickerDimensions(width: number, height: number, placement: TuiPluginViewProps['placement']) {
  const docked = placement !== 'overlay'
  const totalW = docked ? width : Math.min(width - 6, 124)
  const totalH = docked ? height : Math.min(height - 4, 34)
  const inner = totalW - (docked ? 0 : 2)
  const narrow = inner < 76
  const leftW = narrow ? inner : clamp(Math.floor(inner * 0.38), 31, 48)
  return { docked, totalW, totalH, inner, narrow, leftW, rightW: narrow ? inner : inner - leftW }
}

function SkillPreview({ skill, lines, theme }: { skill: ComposerSkill; lines: string[]; theme: TuiThemePalette }) {
  const files = skill.files.filter((file) => file !== 'SKILL.md' && !file.endsWith('.DS_Store'))
  return (
    <box paddingX={1} flexShrink={0}>
      <text fg={theme.text} wrapMode="word">
        {skill.description}
      </text>
      {skill.loadedBy.length ? <text fg={theme.dim} wrapMode="word">{`Loaded by ${skill.loadedBy.join(', ')}`}</text> : null}
      {skill.path ? (
        <text fg={theme.dim} wrapMode="word">
          {skill.path}
        </text>
      ) : null}
      {skill.skillId ? (
        <>
          {files.length ? (
            <text fg={theme.dim} wrapMode="word">{`Related files (${files.length}) · ${files.slice(0, 3).join(', ')}${files.length > 3 ? '…' : ''}`}</text>
          ) : null}
          <text marginTop={1} fg={theme.cyan}>
            SKILL.md
          </text>
          <text fg={theme.muted} wrapMode="word">
            {lines.join('\n').trim()}
          </text>
        </>
      ) : null}
    </box>
  )
}

function SkillPickerFooter({
  mode,
  provider,
  theme,
  width,
  preview,
  native,
}: {
  mode: Mode
  provider: string
  theme: TuiThemePalette
  width: number
  preview: boolean
  native?: boolean
}) {
  const action = native ? 'add' : 'options'
  const hint =
    mode.kind === 'choose'
      ? 'a attach SKILL.md · i install · esc back'
      : mode.kind === 'install'
        ? mode.blocked
          ? 'esc back'
          : 'y install · esc back'
        : width < 58
          ? `tab ${preview ? 'list' : 'preview'} · enter ${action} · esc back`
          : `↑/↓ ${preview ? 'scroll' : 'move'} · tab ${preview ? 'list' : 'preview'} · enter ${action} · esc clear/close${width >= 92 ? ' · PgUp/PgDn page · Home/End' : ''}`
  const message = mode.kind === 'choose' ? `${provider} does not load "${mode.skill.name}"` : mode.kind === 'install' ? mode.summary : ''
  return (
    <box paddingX={1} flexShrink={0} backgroundColor={theme.surface2}>
      {message ? (
        <text fg={theme.amber} wrapMode="word" maxHeight={3}>
          {message}
        </text>
      ) : null}
      <KeyHints hint={hint} theme={theme} fg={theme.muted} width={width - 2} />
    </box>
  )
}

function SkillPickerSurface({ services, theme, width, height, placement, zIndex, registerKeys, close }: TuiPluginViewProps) {
  const icons = useTuiIcons()
  const manager = services['skills-manager']!
  const composer = services.composer
  const cwd = services.repository!.cwd
  const provider = services.session?.session?.provider ?? 'claude'
  const [snapshot, setSnapshot] = useState<SkillsSnapshot | null>(null)
  const [query, setQuery] = useState(() => takeSkillQuery() ?? '')
  const [index, setIndex] = useState(0)
  const { docked, totalW, totalH, inner, narrow, leftW, rightW } = pickerDimensions(width, height, placement)
  const [preview, setPreview] = useState(false)
  const list = useRef<ScrollBoxRenderable>(null)
  const reader = useRef<ScrollBoxRenderable>(null)
  const scrollbarOptions = useMemo(() => ({ trackOptions: { foregroundColor: theme.muted, backgroundColor: theme.surface3 } }), [theme])
  const [mode, setMode] = useState<Mode>({ kind: 'browse' })
  const [previews, setPreviews] = useState<Record<string, string[]>>({})

  const draft = useMemo(() => composer?.readDraft?.() ?? '', [composer])

  // `/skill <words>` while the picker is already open searches for those words.
  useEffect(
    () =>
      subscribeSkillQuery((next) => {
        setQuery(next)
        setIndex(0)
        setPreview(false)
        setMode({ kind: 'browse' })
      }),
    [],
  )
  const sessionId = services.session?.session?.sessionId
  const [liveCommands, setLiveCommands] = useState(() => composer?.liveCommands?.() ?? [])
  useEffect(() => {
    setLiveCommands(composer?.liveCommands?.() ?? [])
  }, [composer, snapshot])

  const load = useCallback(
    (signal?: AbortSignal) => {
      manager
        .scan(cwd, signal)
        .then((value) => {
          if (!signal?.aborted) setSnapshot(value)
        })
        .catch((err: unknown) => {
          if (!signal?.aborted) {
            services.notices?.show('error', err instanceof Error ? err.message : 'Could not read skills')
            setSnapshot({ roots: [], skills: [], diagnostics: [], receipts: [] })
          }
        })
    },
    [manager, cwd, services.notices],
  )
  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal)
    return () => controller.abort()
  }, [load])

  const skills = useMemo(() => (snapshot ? composerSkillsFromSnapshot(snapshot, liveCommands, provider) : []), [snapshot, liveCommands, provider])
  const rows = useMemo(() => {
    const scores = readFrecencyScores()
    return pickerRows(skills, query, draft, (skill) => scores.get(frecencyKey(cwd, `skill:${skill.name}`)) ?? 0)
  }, [skills, query, draft, cwd])
  const selectable = useMemo(() => rows.flatMap((row, at) => (row.kind === 'skill' ? [at] : [])), [rows])
  const cursor = clamp(index, 0, Math.max(selectable.length - 1, 0))
  const selectedRow = rows[selectable[cursor] ?? -1]
  const selected = selectedRow?.kind === 'skill' ? selectedRow.skill : undefined

  const duplicates = useMemo(() => {
    const seen = new Set<string>(),
      repeated = new Set<string>()
    for (const skill of skills) {
      if (seen.has(skill.name)) repeated.add(skill.name)
      seen.add(skill.name)
    }
    return repeated
  }, [skills])
  const showList = !narrow || !preview
  const showPreview = !narrow || preview
  useEffect(() => {
    if (cursor === 0) list.current?.scrollTo(0)
  }, [cursor, showList, rows, totalH])
  useEffect(() => {
    reader.current?.scrollTo(0)
  }, [selected?.key])

  // Cancelled reads must remain retryable when moving quickly through the list.
  const cached = selected && previews[selected.key]
  useEffect(() => {
    if (!selected?.skillId || cached) return
    const controller = new AbortController()
    const save = (lines: string[]) => {
      if (!controller.signal.aborted) setPreviews((current) => ({ ...current, [selected.key]: lines }))
    }
    manager
      .file(cwd, selected.skillId, 'SKILL.md', controller.signal)
      .then((file) => save(file.binary ? ['(binary file)'] : skillPreviewLines(file.text)))
      .catch(() => save(['(could not read SKILL.md)']))
    return () => controller.abort()
  }, [selected, cached, manager, cwd])

  const use = useCallback(
    (skill: ComposerSkill, text: string, notice: string) => {
      recordFrecencyUse(frecencyKey(cwd, `skill:${skill.name}`))
      composer?.insertText?.(text, notice)
      if (sessionId) addSkillChip(sessionId, skill.name, text)
      close()
    },
    [composer, cwd, close, sessionId],
  )

  const choose = useCallback(() => {
    if (!selected) return
    const plan = planSkillInsert(selected, provider)
    if (plan.kind === 'native') {
      use(selected, plan.text, `Added ${plan.text.trim()}`)
      return
    }
    setMode({ kind: 'choose', skill: selected })
  }, [selected, provider, use])

  const previewInstall = useCallback(
    async (skill: ComposerSkill) => {
      const target = snapshot ? installTarget(snapshot, provider) : null
      if (!skill.skillId || !target) {
        setMode({ kind: 'install', skill, summary: `No writable ${provider} skills folder to install into`, blocked: true })
        return
      }
      try {
        const preview = await manager.preview(cwd, { sourceId: skill.skillId, targetIds: [target.id] })
        const result = preview.targets[0]
        const blocked = !result || result.status !== 'add'
        const summary = !result
          ? 'Nothing to install'
          : result.status === 'add'
            ? `Install ${result.files.length} file(s) into ${target.label} (${result.path})`
            : result.status === 'same'
              ? `Already installed in ${target.label}`
              : (result.reason ?? `Cannot install: ${result.status}`)
        setMode({ kind: 'install', skill, summary, previewId: preview.id, targetId: target.id, blocked })
      } catch (err) {
        setMode({ kind: 'install', skill, summary: err instanceof Error ? err.message : 'Preview failed', blocked: true })
      }
    },
    [snapshot, provider, manager, cwd],
  )

  const applyInstall = useCallback(
    async (state: Extract<Mode, { kind: 'install' }>) => {
      if (state.blocked || !state.previewId || !state.targetId || !state.skill.skillId) return
      try {
        const receipt = await manager.apply(cwd, {
          sourceId: state.skill.skillId,
          targetIds: [state.targetId],
          previewId: state.previewId,
          replaceIds: [],
          requestId: crypto.randomUUID(),
        })
        if (receipt.status === 'applied') {
          services.notices?.show('info', `Installed ${state.skill.name} for ${provider}`)
          load()
        } else services.notices?.show('error', receipt.error ?? `Install ${receipt.status}`)
      } catch (err) {
        services.notices?.show('error', err instanceof Error ? err.message : 'Install failed')
      }
      setMode({ kind: 'browse' })
    },
    [manager, cwd, provider, services.notices, load],
  )

  useEffect(() => {
    registerKeys((key) => {
      if (mode.kind === 'choose') {
        if (key.name === 'escape') {
          setMode({ kind: 'browse' })
          return true
        }
        if (key.sequence === 'a') {
          const plan = planSkillInsert(mode.skill, provider)
          if (plan.kind === 'unavailable' && plan.attach?.path) use(mode.skill, `@${plan.attach.path} `, `Attached ${mode.skill.name}`)
          else services.notices?.show('error', 'This skill has no file to attach')
          return true
        }
        if (key.sequence === 'i') {
          void previewInstall(mode.skill)
          return true
        }
        return true
      }
      if (mode.kind === 'install') {
        if (key.name === 'escape') {
          setMode({ kind: 'choose', skill: mode.skill })
          return true
        }
        if (key.sequence === 'y') {
          void applyInstall(mode)
          return true
        }
        return true
      }
      if (key.name === 'tab') {
        if (selected) setPreview((value) => !value)
        return true
      }
      if (key.name === 'escape') {
        if (preview) setPreview(false)
        else if (query) {
          setQuery('')
          setIndex(0)
        } else close()
        return true
      }
      if (key.ctrl && key.name === 'c') {
        close()
        return true
      }
      const page = Math.max(1, ((preview ? reader : list).current?.height ?? 1) - 1)
      const delta =
        key.name === 'pagedown'
          ? page
          : key.name === 'pageup'
            ? -page
            : key.name === 'down' || (key.ctrl && ['n', 'j'].includes(key.name))
              ? 1
              : key.name === 'up' || (key.ctrl && ['p', 'k'].includes(key.name))
                ? -1
                : 0
      if (delta || key.name === 'home' || key.name === 'end') {
        if (preview) {
          if (delta) reader.current?.scrollBy(delta)
          else reader.current?.scrollTo(key.name === 'home' ? 0 : reader.current.scrollHeight)
        } else {
          const last = Math.max(0, selectable.length - 1)
          setIndex(delta ? clamp(cursor + delta, 0, last) : key.name === 'home' ? 0 : last)
        }
        return true
      }
      if (key.name === 'return') {
        choose()
        return true
      }
      if (key.name === 'backspace') {
        setPreview(false)
        setQuery((q) => q.slice(0, -1))
        setIndex(0)
        return true
      }
      if (!key.ctrl && !key.meta && key.sequence && key.sequence.length === 1 && key.sequence >= ' ') {
        setPreview(false)
        setQuery((q) => q + key.sequence)
        setIndex(0)
        return true
      }
      return true
    })
    return () => registerKeys(null)
  }, [registerKeys, mode, query, preview, cursor, selectable.length, choose, close, provider, services.notices, use, previewInstall, applyInstall])

  const count = !snapshot ? 'loading…' : query ? `${rows.length} of ${skills.length}` : `${skills.length} found`
  const toggle = () => {
    if (selected && mode.kind === 'browse') setPreview((value) => !value)
  }
  const title = narrow ? `Skills · ${provider} · ${count}` : `✦ SKILLS · ${provider} · ${count}`
  const legend = narrow ? (preview ? '‹ List' : 'Preview ›') : '● Ready   ○ Attach or install'
  // The cursor counts skills, not the headings between them.
  const positionOf = useMemo(() => {
    let position = -1
    return rows.map((row) => (row.kind === 'header' ? -1 : ++position))
  }, [rows])
  return (
    <box
      {...(docked
        ? { width, height }
        : {
            position: 'absolute' as const,
            top: 2,
            left: Math.max(Math.floor((width - totalW) / 2), 2),
            width: totalW,
            height: totalH,
            zIndex,
            border: true,
            borderStyle: 'single' as const,
            borderColor: theme.cyan,
          })}
      backgroundColor={theme.surface}
      flexDirection="column"
    >
      <box height={1} flexShrink={0} flexDirection="row" paddingX={1} backgroundColor={theme.surface2} justifyContent="space-between">
        <text fg={theme.cyan} wrapMode="none">
          {fitText(title, inner - legend.length - 3).trimEnd()}
        </text>
        <text fg={narrow ? theme.cyan : theme.muted} wrapMode="none" onMouseDown={narrow ? toggle : undefined}>
          {legend}
        </text>
      </box>
      <box flexDirection="row" flexGrow={1} minHeight={1}>
        {showList ? (
          <box width={leftW} backgroundColor={theme.surface2}>
            <box height={1} flexShrink={0} paddingX={1} backgroundColor={preview ? theme.surface : theme.surface3} onMouseDown={() => setPreview(false)}>
              <text fg={query ? theme.text : theme.muted} wrapMode="none">
                {fitText(`› ${query ? query.slice(-Math.max(1, leftW - 6)) : 'Search skills'}${preview ? '' : '▏'}`, leftW - 2)}
              </text>
            </box>
            <scrollbox ref={list} flexGrow={1} minHeight={1} scrollbarOptions={scrollbarOptions}>
              {snapshot && !rows.length ? <text fg={theme.muted}>{query ? ' No matching skills' : ' No skills installed'}</text> : null}
              <WindowedRows rows={rows} scrollRef={list} reveal={cursor === 0 ? undefined : selectable[cursor]}>
                {(row, index) => {
                  if (row.kind === 'header') return <text key={row.label} height={1} fg={theme.amber}>{` ${row.label}`}</text>
                  const at = positionOf[index]!
                  const on = at === cursor
                  const skill = row.skill
                  const tag = icons.g(skill.nativeForProvider ? '●' : '○')
                  const label = duplicates.has(skill.name) ? `${skill.name} · ${skill.key}` : skill.name
                  return (
                    <box
                      key={`${row.suggested ? 'suggested' : 'skill'}:${skill.key}`}
                      height={1}
                      flexShrink={0}
                      backgroundColor={on ? theme.surface3 : theme.surface2}
                      flexDirection="row"
                      {...(mode.kind === 'browse'
                        ? rowMouse({
                            index: at,
                            selected: on && !preview,
                            select: (i) => {
                              setIndex(i)
                              setPreview(false)
                            },
                            activate: choose,
                          })
                        : {})}
                    >
                      <text fg={skill.nativeForProvider ? theme.green : theme.dim} wrapMode="none">{`${on ? '›' : ' '}${tag} `}</text>
                      <text fg={on ? theme.text : theme.muted} wrapMode="none">
                        {fitText(label, leftW - 6)}
                      </text>
                    </box>
                  )
                }}
              </WindowedRows>
            </scrollbox>
          </box>
        ) : null}
        {showPreview && selected ? (
          <box width={rightW}>
            <box height={1} flexShrink={0} paddingX={1} backgroundColor={preview ? theme.surface3 : theme.surface2} onMouseDown={() => setPreview(true)}>
              <text fg={theme.cyan} wrapMode="none">
                {fitText(`${selected.name} · ${selected.source} · ${selected.nativeForProvider ? 'Ready' : 'Attach or install'}`, rightW - 2)}
              </text>
            </box>
            <scrollbox ref={reader} flexGrow={1} minHeight={1} scrollbarOptions={scrollbarOptions} onMouseDown={() => setPreview(true)}>
              <SkillPreview skill={selected} lines={selectedSkillPreview(selected, previews)} theme={theme} />
            </scrollbox>
          </box>
        ) : null}
      </box>
      <SkillPickerFooter mode={mode} provider={provider} theme={theme} width={inner} preview={preview} native={selected?.nativeForProvider} />
    </box>
  )
}

export const module: PluginViewModule<TuiPluginView> = {
  apiVersion: PLUGIN_API_VERSION,
  pluginId: 'skill-picker',
  views: { 'skill-picker': SkillPickerSurface },
}
