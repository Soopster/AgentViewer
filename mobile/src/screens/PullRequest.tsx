import { Linking } from 'nitro-links'
import { useRoute } from 'nitro-ui-navigation'
import { View } from 'nitro-ui-renderer'
import { pathBasename } from '../../../lib/projectPaths'
import type { Machine } from '../api/pairing'
import type { Routes } from '../routes'
import { clientFor, machines } from '../state/machines'
import { useStore } from '../state/store'
import { useRemote } from '../state/useRemote'
import { GlassButton } from '../ui/Glass'
import { Group, GroupRow, Page } from '../ui/Group'
import { Icon } from '../ui/Icon'
import { ago } from '../ui/labels'
import { Markdown } from '../ui/Markdown'
import { Notice } from '../ui/Notice'
import { Text } from '../ui/Text'
import { useTheme } from '../ui/theme'

/** The part of lib/github/types.ts's GithubPrDetail read here. */
type Detail = {
  title: string
  state: string
  isDraft: boolean
  author: string
  headRefName: string
  baseRefName: string
  reviewDecision: string
  body: string
  additions: number
  deletions: number
  changedFiles: number
  mergeable: string
  reviews: Array<{ author: string; state: string; body: string; submittedAt: string }>
  checkRuns: Array<{ name: string; state: 'success' | 'failure' | 'pending' | 'neutral' }>
  files: Array<{ path: string; additions: number; deletions: number }>
  comments: Array<{ id: string; author: string; body: string; createdAt: string }>
}
const REVIEW: Record<string, string> = {
  APPROVED: 'Approved',
  CHANGES_REQUESTED: 'Changes requested',
  REVIEW_REQUIRED: 'Review required',
  COMMENTED: 'Commented',
  DISMISSED: 'Dismissed',
}
const MAX_FILES = 60

/** GitHub text may hold HTML, which a label would show as written. */
const withoutHtml = (text: string) =>
  text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<li>/gi, '• ')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

export function PullRequest() {
  const { params } = useRoute() as { params: Routes['PullRequest'] }
  const machine = useStore(machines).list.find((held) => held.id === params.machine)
  return machine ? <Open {...params} machine={machine} /> : null
}

function Said({ author, time, text }: { author: string; time: string; text: string }) {
  const theme = useTheme()
  return (
    <View layout={{ paddingHorizontal: 18, paddingVertical: 12, gap: 4 }}>
      <Text fontSize={13} fontWeight="semibold" color={theme.muted}>
        {[author, ago(Date.parse(time) || undefined)].filter(Boolean).join(' · ')}
      </Text>
      <Markdown source={withoutHtml(text)} />
    </View>
  )
}

function Open({ machine, cwd, repo, number, title, url }: Omit<Routes['PullRequest'], 'machine'> & { machine: Machine }) {
  const theme = useTheme()
  const { data, error, loading } = useRemote<{ pr: Detail }>(
    clientFor(machine),
    `/api/github/prs?cwd=${encodeURIComponent(cwd)}&number=${number}&repo=${encodeURIComponent(repo)}`,
  )
  const pr = data?.pr
  const open = () => {
    if (url.startsWith('https://github.com/')) void Linking.openURL(url).catch(() => {})
  }
  const failed = pr?.checkRuns.filter((check) => check.state === 'failure') ?? []
  const pending = pr?.checkRuns.filter((check) => check.state === 'pending') ?? []
  const passed = pr?.checkRuns.filter((check) => check.state === 'success') ?? []
  const said = [
    ...(pr?.reviews.map((review, index) => ({
      key: `review:${index}`,
      author: `${review.author} ${(REVIEW[review.state] ?? review.state).toLowerCase()}`,
      time: review.submittedAt,
      text: review.body,
    })) ?? []),
    ...(pr?.comments.map((comment) => ({ key: comment.id, author: comment.author, time: comment.createdAt, text: comment.body })) ?? []),
  ]
    .filter((item) => withoutHtml(item.text))
    .sort((a, b) => a.time.localeCompare(b.time))
    .slice(-30)
  return (
    <Page title={`#${number}`} action={<GlassButton icon="external" label="Open on GitHub" onPress={open} />}>
      <View layout={{ paddingHorizontal: 22, paddingTop: 8, gap: 6, flexShrink: 0 }}>
        <Text heading fontSize={22} fontWeight="bold" color={theme.text}>
          {pr?.title ?? title}
        </Text>
        <Text fontSize={14} color={theme.muted}>
          {pr ? `${repo} · ${pr.author} wants to merge ${pr.headRefName} into ${pr.baseRefName}` : repo}
        </Text>
      </View>
      {error ? <Notice text={`This pull request could not be read. ${error}`} tone="warn" /> : null}
      {!pr && loading ? <Notice text="Loading…" /> : null}
      {pr ? (
        <>
          <Group>
            <GroupRow icon="pull" label="Status" value={pr.isDraft ? 'Draft' : pr.state.slice(0, 1) + pr.state.slice(1).toLowerCase()} />
            <GroupRow icon="agents" label="Review" value={REVIEW[pr.reviewDecision] ?? 'None required'} />
            <GroupRow
              icon={failed.length ? 'alert' : 'check'}
              label="Checks"
              value={
                !pr.checkRuns.length
                  ? 'None'
                  : failed.length
                    ? `${failed.length} failing`
                    : pending.length
                      ? `${pending.length} running`
                      : `${passed.length} passed`
              }
            />
            {pr.mergeable === 'CONFLICTING' ? <GroupRow icon="alert" label="Has conflicts with the base branch" /> : null}
          </Group>
          {failed.length || pending.length ? (
            <Group title="Checks">
              {[...failed, ...pending].map((check, index) => (
                <GroupRow
                  key={`${check.name}:${index}`}
                  label={check.name}
                  right={<Icon name={check.state === 'failure' ? 'close' : 'clock'} size={18} color={check.state === 'failure' ? theme.bad : theme.warn} />}
                />
              ))}
            </Group>
          ) : null}
          <Group title="Description">
            <View layout={{ paddingHorizontal: 18, paddingVertical: 12, gap: 8 }}>
              {withoutHtml(pr.body) ? (
                <Markdown source={withoutHtml(pr.body)} />
              ) : (
                <Text fontSize={15} color={theme.muted}>
                  No description.
                </Text>
              )}
            </View>
          </Group>
          <Group
            title={`${pr.changedFiles} changed ${pr.changedFiles === 1 ? 'file' : 'files'} · +${pr.additions} −${pr.deletions}`}
            {...(pr.files.length > MAX_FILES ? { footer: `The first ${MAX_FILES} are shown.` } : {})}
          >
            {pr.files.slice(0, MAX_FILES).map((file) => (
              <GroupRow key={file.path} label={pathBasename(file.path)} text={file.path} value={`+${file.additions} −${file.deletions}`} />
            ))}
          </Group>
          {said.length ? (
            <Group title="Conversation">
              {said.map(({ key, ...item }) => (
                <Said key={key} {...item} />
              ))}
            </Group>
          ) : null}
        </>
      ) : null}
    </Page>
  )
}
