// Search by meaning over user and assistant messages, using an
// OpenAI-compatible embeddings endpoint the user configures (Ollama, LM Studio,
// a hosted API). Nothing is sent anywhere until one is set.
import { createHash } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { redactText } from '../archive/secrets'
import { readArchive } from '../archive/store'
import type { ArchiveRecord } from '../archive/types'
import type { SessionMessage } from '../types'
import { readImports } from './chatImport'
import { panelPath, readJson, writeJson } from './jsonFile'
import { readTrash } from './trashStore'
import type { PanelModule, PanelRow } from './types'

export type EmbeddingConfig = { url: string; model: string }
type Chunk = { uuid: string; role: string; text: string; vector: string }
type SessionVectors = { key: string; modified: number; model: string; chunks: Chunk[] }

const CHUNK_CHARS = 1500
const MAX_CHUNKS = 300
const BATCH = 32
const configFile = () => panelPath('embeddings.json')
const vectorDirectory = () => panelPath('vectors')
const vectorFile = (key: string) => path.join(vectorDirectory(), `${createHash('sha1').update(key).digest('hex')}.json`)

export async function embeddingConfig(): Promise<EmbeddingConfig | null> {
  const url = process.env.BRUMBY_EMBEDDINGS_URL
  const model = process.env.BRUMBY_EMBEDDINGS_MODEL
  if (url && model) return { url, model }
  return readJson<EmbeddingConfig | null>(configFile(), null)
}

export async function configureEmbeddings(value: string): Promise<string> {
  const [url, model] = value.trim().split(/\s+/)
  if (!url || !model || !/^https?:\/\//.test(url)) throw new Error('Give a URL and a model, e.g. http://localhost:11434/v1 nomic-embed-text')
  await writeJson(configFile(), { url: url.replace(/\/+$/, ''), model })
  return `Using ${model} at ${new URL(url).host}`
}

export const isLocalEndpoint = (url: string) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)

const encode = (vector: number[]) => {
  const length = Math.hypot(...vector) || 1
  return Buffer.from(Float32Array.from(vector, (value) => value / length).buffer).toString('base64')
}
const decode = (text: string) => {
  const bytes = Buffer.from(text, 'base64')
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
}

async function embed(config: EmbeddingConfig, input: string[]): Promise<number[][]> {
  const key = process.env.BRUMBY_EMBEDDINGS_API_KEY
  const response = await fetch(`${config.url}/embeddings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ model: config.model, input }),
    signal: AbortSignal.timeout(120_000),
  })
  if (!response.ok) throw new Error(`The embeddings endpoint answered ${response.status}: ${(await response.text()).slice(0, 200)}`)
  const body = (await response.json()) as { data?: { embedding: number[] }[] }
  if (body.data?.length !== input.length) throw new Error('The embeddings endpoint returned an unexpected shape.')
  return body.data.map((entry) => entry.embedding)
}

type Piece = { uuid: string; role: string; text: string }

function pieces(uuid: string, role: string, text: string): Piece[] {
  const clean = redactText(text).text.trim()
  return clean.length < 20
    ? []
    : Array.from({ length: Math.ceil(clean.length / CHUNK_CHARS) }, (_, at) => ({ uuid, role, text: clean.slice(at * CHUNK_CHARS, (at + 1) * CHUNK_CHARS) }))
}

export function messagePieces(messages: SessionMessage[]): Piece[] {
  return messages
    .flatMap((message) => {
      if (message.type !== 'user' && message.type !== 'assistant') return []
      const content = (message.message as { content?: unknown })?.content
      const text =
        typeof content === 'string'
          ? content
          : Array.isArray(content)
            ? content
                .filter((block) => block?.type === 'text')
                .map((block) => block.text)
                .join('\n')
            : ''
      return text.startsWith('<') ? [] : pieces(message.uuid, message.type, text)
    })
    .slice(-MAX_CHUNKS)
}

type Source = { key: string; modified: number; load: () => Promise<Piece[]> }

async function sources(): Promise<Source[]> {
  const records = Object.values((await readArchive()).records)
  const { listViewSessionMessages } = await import('../sessionReads')
  return [
    ...records.map((record): Source => ({
      key: record.key,
      modified: record.modified,
      load: async () =>
        messagePieces(await listViewSessionMessages(record.sessionId, { offset: 0, limit: 10_000 }, record.provider, record.providerInstanceId)),
    })),
    ...(await readImports()).map((chat): Source => ({
      key: `import:${chat.id}`,
      modified: chat.updatedAt,
      load: async () => chat.messages.flatMap((message, at) => pieces(String(at), message.role, message.text)).slice(-MAX_CHUNKS),
    })),
  ]
}

export type BuildProgress = { running: boolean; done: number; total: number; failed: number; error?: string; at: number }
const progressFile = () => panelPath('embeddings-progress.json')

let building: Promise<BuildProgress> | null = null

/** Embeds every session that changed since it was last embedded. */
export function buildIndex(onProgress?: (progress: BuildProgress) => void): Promise<BuildProgress> {
  building ??= build(onProgress).finally(() => {
    building = null
  })
  return building
}

async function build(onProgress?: (progress: BuildProgress) => void): Promise<BuildProgress> {
  const config = await embeddingConfig()
  if (!config) throw new Error('Set an embeddings endpoint first.')
  const due: Source[] = []
  for (const source of await sources()) {
    const have = await readJson<SessionVectors | null>(vectorFile(source.key), null).catch(() => null)
    if (have?.modified !== source.modified || have.model !== config.model) due.push(source)
  }
  const progress: BuildProgress = { running: true, done: 0, total: due.length, failed: 0, at: Date.now() }
  const report = async () => {
    progress.at = Date.now()
    await writeJson(progressFile(), progress)
    onProgress?.(progress)
  }
  await report()
  for (const source of due) {
    let parts: Piece[]
    try {
      parts = await source.load()
    } catch {
      progress.failed += 1
      progress.done += 1
      continue
    }
    const chunks: Chunk[] = []
    try {
      for (let at = 0; at < parts.length; at += BATCH) {
        const batch = parts.slice(at, at + BATCH)
        const vectors = await embed(
          config,
          batch.map((part) => part.text),
        )
        chunks.push(...batch.map((part, index) => ({ ...part, vector: encode(vectors[index]) })))
      }
    } catch (error) {
      // The endpoint is down or refusing: stop rather than fail every session.
      Object.assign(progress, { running: false, error: error instanceof Error ? error.message : String(error) })
      await report()
      throw error
    }
    await writeJson(vectorFile(source.key), { key: source.key, modified: source.modified, model: config.model, chunks } satisfies SessionVectors)
    progress.done += 1
    await report()
  }
  progress.running = false
  await report()
  return progress
}

export type SemanticHit = { key: string; score: number; uuid: string; role: string; text: string }

/** The best chunk of each session, closest in meaning first. */
export async function semanticSearch(query: string, limit = 30): Promise<SemanticHit[]> {
  const config = await embeddingConfig()
  if (!config) throw new Error('Set an embeddings endpoint first.')
  const wanted = decode(encode((await embed(config, [query]))[0]))
  const hits: SemanticHit[] = []
  for (const name of await readdir(vectorDirectory()).catch(() => [] as string[])) {
    if (!name.endsWith('.json')) continue
    const session = await readJson<SessionVectors | null>(path.join(vectorDirectory(), name), null).catch(() => null)
    if (!session || session.model !== config.model) continue
    let best: SemanticHit | null = null
    for (const chunk of session.chunks) {
      const vector = decode(chunk.vector)
      if (vector.length !== wanted.length) continue
      let score = 0
      for (let at = 0; at < vector.length; at += 1) score += vector[at] * wanted[at]
      if (!best || score > best.score) best = { key: session.key, score, uuid: chunk.uuid, role: chunk.role, text: chunk.text }
    }
    if (best) hits.push(best)
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit)
}

/** Reciprocal rank fusion: a session ranked well by either list rises, by both rises most. */
export function fuseHits(meaning: SemanticHit[], words: SemanticHit[], limit = 30): SemanticHit[] {
  const fused = new Map<string, SemanticHit>()
  for (const list of [meaning, words]) {
    list.forEach((hit, rank) => {
      const before = fused.get(hit.key)
      fused.set(hit.key, { ...(before ?? hit), score: (before?.score ?? 0) + 1 / (60 + rank) })
    })
  }
  return [...fused.values()].sort((a, b) => b.score - a.score).slice(0, limit)
}

async function wordSearch(query: string, limit = 60): Promise<SemanticHit[]> {
  const { searchPersistedSessions } = await import('../sessionPersistence')
  const keys = new Map(Object.values((await readArchive()).records).map((record) => [`${record.provider}:${record.sessionId}`, record.key]))
  const { results } = await searchPersistedSessions({ query, limit })
  return results.flatMap((result): SemanticHit[] => {
    const key = keys.get(`${result.session.provider}:${result.session.sessionId}`)
    const match = result.matches[0]
    return key && match ? [{ key, score: result.score, uuid: match.uuid, role: match.type, text: redactText(match.snippet).text }] : []
  })
}

export type SearchMode = 'words' | 'hybrid' | 'meaning'
const MODES: Record<SearchMode, string> = { words: 'full text', hybrid: 'hybrid', meaning: 'semantic' }
type Settings = { mode?: SearchMode; sort?: 'relevance' | 'recency' }
const settingsFile = () => panelPath('search-mode.json')

/** Without an embeddings endpoint there is only full text. */
async function searchSettings(configured: boolean): Promise<Required<Settings>> {
  const saved = await readJson<Settings>(settingsFile(), {})
  const mode = saved.mode && saved.mode in MODES ? saved.mode : 'hybrid'
  return { mode: configured ? mode : 'words', sort: saved.sort === 'recency' ? 'recency' : 'relevance' }
}

/** `project:name` and `since:7d` (or a date) narrow a search; the rest is searched for. */
export function parseSearch(input: string, now = Date.now()): { text: string; project: string; since: number } {
  let project = ''
  let since = 0
  const text = input
    .split(/\s+/)
    .filter((word) => {
      const own = /^project:(.+)$/i.exec(word)
      const days = /^since:(\d+)d$/i.exec(word)
      const day = /^since:(\d{4}-\d{2}-\d{2})$/i.exec(word)
      if (own) project = own[1].toLowerCase()
      else if (days) since = now - Number(days[1]) * 86_400_000
      else if (day) since = Date.parse(`${day[1]}T00:00:00`)
      else return true
      return false
    })
    .join(' ')
    .trim()
  return { text, project, since }
}

/** The panel's search for a script: full text, meaning or both, with `project:` and `since:` words. */
export async function searchSessions(input: string, options: { mode?: SearchMode; sort?: 'relevance' | 'recency' } = {}): Promise<SemanticHit[]> {
  const configured = !!(await embeddingConfig())
  const saved = await searchSettings(configured)
  const mode = options.mode ?? saved.mode
  if (mode !== 'words' && !configured) throw new Error('Meaning and hybrid search need an embeddings endpoint: brumby semantic configure <url> <model>.')
  return search(input, { mode, sort: options.sort ?? saved.sort })
}

async function search(input: string, { mode, sort }: Required<Settings>): Promise<SemanticHit[]> {
  const { text, project, since } = parseSearch(input)
  if (!text) return []
  // The word index may not exist yet; meaning alone still answers a hybrid search.
  const hits =
    mode === 'words'
      ? await wordSearch(text)
      : mode === 'meaning'
        ? await semanticSearch(text, 100)
        : fuseHits(await semanticSearch(text, 100), await wordSearch(text).catch(() => []), 100)
  const records: Record<string, ArchiveRecord> = (await readArchive()).records
  const ended = (hit: SemanticHit) => records[hit.key]?.endedAt ?? records[hit.key]?.modified ?? 0
  const kept = hits.filter((hit) => (!project || (records[hit.key]?.cwd ?? '').toLowerCase().includes(project)) && (!since || ended(hit) >= since))
  return (sort === 'recency' ? kept.sort((a, b) => ended(b) - ended(a)) : kept).slice(0, 30)
}

async function describe(hits: SemanticHit[]): Promise<PanelRow[]> {
  const records: Record<string, ArchiveRecord> = (await readArchive()).records
  const imports = new Map((await readImports()).map((chat) => [`import:${chat.id}`, chat]))
  const trash = await readTrash()
  return hits.flatMap((hit): PanelRow[] => {
    const record = records[hit.key]
    const chat = imports.get(hit.key)
    if (trash[hit.key] || (!record && !chat)) return []
    return [
      {
        id: hit.key,
        label: record?.title || chat?.title || hit.key,
        right: hit.score.toFixed(2),
        detail: hit.text.replace(/\s+/g, ' ').slice(0, 200),
        body: hit.text,
        ...(record
          ? { ref: { provider: record.provider, sessionId: record.sessionId, providerInstanceId: record.providerInstanceId, messageUuid: hit.uuid } }
          : {}),
      },
    ]
  })
}

/** Where the panel starts an index build; hosts whose thread must stay free replace it. */
let startBuild = () => {
  void buildIndex().catch(() => {})
}
export const setBuildStarter = (start: () => void) => {
  startBuild = start
}

export const semanticSearchPanel: PanelModule = {
  async read({ query }) {
    const config = await embeddingConfig()
    const progress = await readJson<BuildProgress | null>(progressFile(), null).catch(() => null)
    const settings = await searchSettings(!!config)
    const state = !config
      ? 'Full text only. Press configure to search by meaning too.'
      : progress?.running && Date.now() - progress.at < 120_000
        ? `Indexing ${progress.done}/${progress.total}…`
        : progress?.error
          ? `Indexing stopped: ${progress.error}`
          : progress
            ? `${config.model} · index built ${new Date(progress.at).toLocaleString()}`
            : `${config.model} · press build to index`
    return {
      title: 'Search all sessions',
      note: `${MODES[settings.mode]} · by ${settings.sort} · project:name since:7d narrow · ${state}`,
      rows: query?.trim() ? await describe(await search(query.trim(), settings)) : [],
      actions: [
        ...(config ? [{ id: 'mode', key: 'm', label: 'Full text / hybrid / semantic' }] : []),
        { id: 'sort', key: 's', label: 'Relevance / recency' },
        { id: 'configure', key: 'c', label: 'Configure', input: 'URL and model — conversation text is sent to this endpoint' },
        { id: 'build', key: 'b', label: 'Build index' },
        { id: 'clear', key: 'x', label: 'Delete index', confirm: 'Delete every stored vector?' },
      ],
    }
  },
  async act({ action, value }) {
    if (action === 'configure' && value) return configureEmbeddings(value)
    if (action === 'mode' || action === 'sort') {
      const saved = await readJson<Settings>(settingsFile(), {})
      if (action === 'mode') {
        const order = Object.keys(MODES) as SearchMode[]
        const mode = order[(order.indexOf(saved.mode ?? 'hybrid') + 1) % order.length]
        await writeJson(settingsFile(), { ...saved, mode })
        return `Searching ${MODES[mode]}`
      }
      const sort = saved.sort === 'recency' ? 'relevance' : 'recency'
      await writeJson(settingsFile(), { ...saved, sort })
      return `Sorted by ${sort}`
    }
    if (action === 'build') {
      const config = await embeddingConfig()
      if (!config) throw new Error('Set an embeddings endpoint first.')
      startBuild()
      return isLocalEndpoint(config.url) ? 'Indexing started' : `Indexing started · text is being sent to ${new URL(config.url).host}`
    }
    if (action === 'clear') {
      await rm(vectorDirectory(), { recursive: true, force: true })
      await rm(progressFile(), { force: true })
      return 'Index deleted'
    }
    throw new Error('Unknown action')
  },
}
