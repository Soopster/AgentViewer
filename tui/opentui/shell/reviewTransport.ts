import type { ReviewTransport } from '../../../lib/review/useReview'
import { pluginService } from '../pluginServices'

/** The review of a comparison is every line of its patch, parsed and stored: none of that is the app's. */
export const localReviewTransport: ReviewTransport = {
  read: (cwd, source, after) => pluginService('review').read(cwd, source, after),
  mutate: (request) => pluginService('review').mutate(request),
}
