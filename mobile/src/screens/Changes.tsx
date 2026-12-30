import { useNavigation, useRoute } from 'nitro-ui-navigation'
import { List, useSafeAreaInsets, View, type ListItem, type ListRenderers } from 'nitro-ui-renderer'
import { useMemo, useState } from 'react'
import { codeLanguageFromPath } from '../../../lib/codeLanguages'
import { pathBasename } from '../../../lib/projectPaths'
import type { GitReviewData } from '../../../lib/gitProvider'
import type { Client } from '../api/client'
import { patchLines, pieces, type DiffLines } from '../api/diff'
import type { Routes } from '../routes'
import { clientFor, machines } from '../state/machines'
import { useStore } from '../state/store'
import { useRemote } from '../state/useRemote'
import { Pressable } from '../ui/Button'
import { Code } from '../ui/Code'
import { Header } from '../ui/Header'
import { Icon } from '../ui/Icon'
import { Notice } from '../ui/Notice'
import { Screen } from '../ui/Screen'
import { Text } from '../ui/Text'
import { useTheme } from '../ui/theme'
import { estimated, useRows } from '../ui/useRows'

type FileRow = { path: string; status: string; additions: number; deletions: number; open: boolean; toggle: () => void }
type Hunk = DiffLines & { client: Client; language?: string | undefined }
type Rows = { file: FileRow; hunk: Hunk; note: string }
/** Lines drawn at once. */
const PIECE = 40
const MAX_LINES = 600

function FileView({ file }: { file: FileRow }) {
  const theme = useTheme()
  const folder = file.path.slice(0, -pathBasename(file.path).length)
  return (
    <Pressable
      onPress={file.toggle}
      value={file.open ? 'Expanded' : 'Collapsed'}
      layout={{ minHeight: 62, paddingVertical: 8, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', gap: 10 }}
    >
      <View layout={{ flex: 1, gap: 2 }}>
        <Text fontSize={16} fontWeight="medium" color={theme.text} numberOfLines={1} iosRenderer="core-text">
          {pathBasename(file.path)}
        </Text>
        <Text fontSize={13} color={theme.muted} numberOfLines={1} iosRenderer="core-text">
          {[file.status, folder].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Text fontSize={14} fontWeight="semibold" color={theme.good}>{`+${file.additions}`}</Text>
      <Text fontSize={14} fontWeight="semibold" color={theme.bad}>{`−${file.deletions}`}</Text>
      <Icon name={file.open ? 'down' : 'right'} size={16} color={theme.muted} />
    </Pressable>
  )
}
function NoteView({ text }: { text: string }) {
  const theme = useTheme()
  return (
    <Text fontSize={14} color={theme.muted} layout={{ paddingHorizontal: 20, paddingVertical: 10 }}>
      {text}
    </Text>
  )
}
const renderers: ListRenderers<Rows> = {
  file: ({ item }) => <FileView file={item.data} />,
  hunk: ({ item }) => <Code {...item.data} fontSize={12} inset={10} />,
  note: ({ item }) => <NoteView text={item.data} />,
}

export function Changes() {
  const { params } = useRoute() as { params: Routes['Changes'] }
  const machine = useStore(machines).list.find((held) => held.id === params.machine)
  const navigation = useNavigation()
  if (!machine) return null
  return (
    <Screen>
      <Header title="Changed files" detail={pathBasename(params.cwd)} onBack={() => navigation.goBack()} />
      <ChangedFiles client={clientFor(machine)} cwd={params.cwd} />
    </Screen>
  )
}

/** What has changed in a folder since its last commit. */
export function ChangedFiles({ client, cwd }: { client: Client; cwd: string }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const { data, error, loading, reload } = useRemote<{ review: GitReviewData }>(client, `/api/git?action=review&cwd=${encodeURIComponent(cwd)}`)
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  const review = data?.review
  const items = useMemo(() => {
    const rows: ListItem<Rows>[] = []
    for (const file of review?.files ?? []) {
      const shown = open.has(file.path)
      const toggle = () =>
        setOpen((held) => {
          const next = new Set(held)
          if (!next.delete(file.path)) next.add(file.path)
          return next
        })
      rows.push({
        type: 'file',
        key: `file:${file.path}`,
        data: { path: file.path, status: file.status, additions: file.additions, deletions: file.deletions, open: shown, toggle },
      })
      if (!shown) continue
      const lines = patchLines(file.patch)
      if (!lines.kinds.length) {
        rows.push({ type: 'note', key: `note:${file.path}`, data: 'There is no text to compare in this file.' })
        continue
      }
      const language = codeLanguageFromPath(file.path)
      pieces(lines, PIECE)
        .slice(0, MAX_LINES / PIECE)
        .forEach((piece, index) => rows.push({ type: 'hunk', key: `${file.path}:${index}:${piece.text}`, data: { ...piece, client, language } }))
      if (lines.kinds.length > MAX_LINES)
        rows.push({ type: 'note', key: `more:${file.path}`, data: `${lines.kinds.length - MAX_LINES} more lines. Open them on your computer.` })
    }
    if (review?.omittedFiles) rows.push({ type: 'note', key: 'omitted', data: `${review.omittedFiles} more files are not shown.` })
    return rows
  }, [review, open, client])
  const rows = useRows<Rows>(items, ['file', 'hunk', 'note'])
  const count = (review?.files.length ?? 0) + (review?.omittedFiles ?? 0)
  const total = (review?.files ?? []).reduce((sum, file) => ({ add: sum.add + file.additions, del: sum.del + file.deletions }), { add: 0, del: 0 })
  return (
    <View layout={{ flex: 1 }}>
      {review?.files.length ? (
        <Text
          fontSize={14}
          color={theme.muted}
          textAlign="center"
          layout={{ paddingBottom: 6 }}
        >{`${count} ${count === 1 ? 'file' : 'files'} · +${total.add} −${total.del}`}</Text>
      ) : null}
      {error ? <Notice text={`Changes could not be read. ${error}`} tone="warn" /> : null}
      {!review && loading ? <Notice text="Loading…" /> : null}
      {review && !review.files.length ? (
        <Text fontSize={16} color={theme.muted} textAlign="center" layout={{ paddingTop: 60, paddingHorizontal: 36 }}>
          No uncommitted changes.
        </Text>
      ) : null}
      <List
        dataSource={rows}
        renderers={renderers}
        estimatedItemSize={estimated(62)}
        layout={{ flex: 1 }}
        contentPadding={{ top: 4, bottom: insets.bottom + 16 }}
        refreshControl={{ refreshing: loading && review !== undefined, onRefresh: reload, tintColor: theme.muted }}
      />
    </View>
  )
}
