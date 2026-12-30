import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { homedir } from 'node:os'
import { createHash } from 'node:crypto'
import { createRepositoryDatabases, writeTransaction, type RepositoryDatabase as DB } from '../repositoryDatabase'
import { latestPlan, restorePlanAnchor, type PlanReview, type PlanSource } from '../plugins/planReview'
const databases = createRepositoryDatabases((db) =>
  db.exec(
    'CREATE TABLE IF NOT EXISTS plans(id TEXT PRIMARY KEY, snapshot TEXT NOT NULL); CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, review_id TEXT NOT NULL)',
  ),
)
export const digest = (text: string) => createHash('sha256').update(text).digest('hex')
async function withDatabase<T>(cwd: string, run: (db: DB) => T, absent?: () => T): Promise<T> {
  const root = process.env.BRUMBY_PLAN_REVIEW_DIR || path.join(homedir(), '.brumby', 'plan-reviews')
  return databases.use(path.join(root, `${digest(await realpath(cwd))}.sqlite`), run, absent)
}
/** What each open database last answered, while somebody still holds it. */
const lastRead = new WeakMap<DB, { version: number; reviews: WeakRef<PlanReview[]> }>()
function get(db: DB, id: string): PlanReview {
  const row = db.prepare('SELECT snapshot FROM plans WHERE id=?').get(id) as { snapshot: string } | undefined
  if (!row) throw new Error('Plan review not found')
  return JSON.parse(row.snapshot)
}
function put(db: DB, review: PlanReview) {
  lastRead.delete(db)
  db.prepare('INSERT INTO plans(id,snapshot) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot').run(review.id, JSON.stringify(review))
}
/** The same array until a plan changes, for as long as somebody holds it: this is polled, and a plan is up to 500KB a revision. */
export function readPlans(cwd: string): Promise<PlanReview[]> {
  return withDatabase(
    cwd,
    (db) => {
      // Moves only for another connection's writes; put() forgets the array for this one's.
      const { data_version: version } = db.prepare('PRAGMA data_version').get() as { data_version: number }
      const last = lastRead.get(db),
        held = last?.version === version ? last.reviews.deref() : undefined
      if (held) return held
      const reviews = (db.prepare('SELECT snapshot FROM plans ORDER BY rowid DESC').all() as { snapshot: string }[]).map(
        (row) => JSON.parse(row.snapshot) as PlanReview,
      )
      lastRead.set(db, { version, reviews: new WeakRef(reviews) })
      return reviews
    },
    () => [],
  )
}
export function readPlan(cwd: string, id: string): Promise<PlanReview> {
  return withDatabase(
    cwd,
    (db) => get(db, id),
    () => {
      throw new Error('Plan review not found')
    },
  )
}
export function findPlan(cwd: string, id: string): Promise<PlanReview | undefined> {
  return withDatabase<PlanReview | undefined>(
    cwd,
    (db) => {
      const row = db.prepare('SELECT snapshot FROM plans WHERE id=?').get(id) as { snapshot: string } | undefined
      return row && JSON.parse(row.snapshot)
    },
    () => undefined,
  )
}
export function planSourceKey(source: PlanSource) {
  const target = [source.target.provider, source.target.providerInstanceId ?? source.target.provider, source.target.sessionId]
  return JSON.stringify(
    source.kind === 'file'
      ? ['file', source.path, ...target]
      : [...target, ...(source.automatic || source.kind === 'native' ? ['plan'] : ['message', source.messageId])],
  )
}
export async function publishPlan(cwd: string, source: PlanSource, text: string): Promise<PlanReview> {
  if (!text.trim() || text.length > 500_000) throw new Error('Plan must contain between 1 and 500,000 characters')
  const id = digest(planSourceKey(source))
  return withDatabase(cwd, (db) =>
    writeTransaction(db, () => {
      const row = db.prepare('SELECT snapshot FROM plans WHERE id=?').get(id) as { snapshot: string } | undefined
      const review: PlanReview = row
        ? JSON.parse(row.snapshot)
        : { id, title: '', sequence: 0, revisions: [], annotations: [], decisions: [], drafts: {}, deliveries: [] }
      const previous = review.revisions.at(-1)
      if (previous?.text !== text || previous.source.permissionToken !== source.permissionToken) {
        const hash = digest(`${review.revisions.length}\n${text}\n${source.permissionToken ?? ''}`)
        review.revisions.push({ hash, text, source, createdAt: Date.now() })
        if (previous)
          review.annotations.push(
            ...review.annotations
              .filter((note) => note.revision === previous.hash)
              .map((note) => ({
                ...note,
                id: digest(`${hash}:${note.id}`),
                revision: hash,
                ...(note.anchor ? { anchor: restorePlanAnchor(note.anchor, text) } : {}),
              })),
          )
        review.title =
          text.match(/^#\s+(.+)$/m)?.[1] ??
          text
            .split('\n')
            .find((line) => line.trim())
            ?.slice(0, 100) ??
          'Plan'
        review.sequence++
        put(db, review)
      }
      return review
    }),
  )
}
/** Optimistic, transactional, idempotent mutation shared by both renderer processes. */
export async function changePlan(
  cwd: string,
  id: string,
  revision: string | undefined,
  sequence: number | undefined,
  requestId: string,
  change: (review: PlanReview) => void,
): Promise<PlanReview> {
  return withDatabase(cwd, (db) =>
    writeTransaction(db, () => {
      const receipt = db.prepare('SELECT review_id FROM receipts WHERE id=?').get(requestId) as { review_id: string } | undefined
      if (receipt && receipt.review_id !== id) throw new Error('Request ID belongs to another review')
      const review = get(db, id)
      if (!receipt) {
        if ((revision !== undefined && latestPlan(review).hash !== revision) || (sequence !== undefined && review.sequence !== sequence))
          throw new Error('Review changed. Refresh before retrying.')
        change(review)
        review.sequence++
        put(db, review)
        db.prepare('INSERT INTO receipts(id,review_id) VALUES (?,?)').run(requestId, id)
      }
      return review
    }),
  )
}
