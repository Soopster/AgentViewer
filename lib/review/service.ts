// A review as a screen needs it. The store keeps every line of every hunk; a screen has the patch itself, and polls.
import { refreshReview } from './refresh'
import { listReviews, mutateReview, readReviewIfChanged } from './store'
import type { ReviewRequest, ReviewSnapshot } from './types'

/** One line of each hunk is enough to scroll to it. */
function forScreen(state: ReviewSnapshot): ReviewSnapshot {
  return {
    ...state,
    receipts: [],
    document: {
      ...state.document,
      hunks: state.document.hunks.map((hunk) => {
        const line = hunk.lines.find((item) => item.newLine != null) ?? hunk.lines[0]
        return { ...hunk, lines: line ? [{ ...line, text: '' }] : [] }
      }),
    },
  }
}

export const list = (cwd: string) => listReviews(cwd)

export async function read(cwd: string, source: string, after?: number): Promise<ReviewSnapshot | null> {
  const state = await readReviewIfChanged(cwd, source, after)
  return state && forScreen(state)
}

export async function mutate(request: ReviewRequest): Promise<ReviewSnapshot> {
  const { publish } = request
  return forScreen(
    publish?.refresh
      ? await refreshReview({ cwd: request.cwd, source: request.source, requestId: request.requestId, viewId: publish.viewId })
      : await mutateReview(request),
  )
}
