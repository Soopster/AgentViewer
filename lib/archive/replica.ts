// Pushes the content-free session rows to PostgreSQL (through `psql`) or
// ClickHouse (over HTTP), keyed by machine so several can share one database.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { hostname } from 'node:os'
import { sessionRow, type SessionRow } from './rows'
import { redactText } from './secrets'
import type { SessionMessage } from '../types'
import type { ArchiveRecord } from './types'

const TABLE = 'brumby_sessions'
const COLUMNS: [name: string, pg: string, clickhouse: string, of: (row: SessionRow) => string | number | null][] = [
  ['provider', 'text', 'String', (r) => r.provider],
  ['session_id', 'text', 'String', (r) => r.sessionId],
  ['project', 'text', 'Nullable(String)', (r) => r.project],
  ['started_at', 'timestamptz', 'Nullable(String)', (r) => r.startedAt],
  ['ended_at', 'timestamptz', 'Nullable(String)', (r) => r.endedAt],
  ['prompts', 'integer', 'UInt32', (r) => r.prompts],
  ['replies', 'integer', 'UInt32', (r) => r.replies],
  ['tool_calls', 'integer', 'UInt32', (r) => r.toolCalls],
  ['tool_failures', 'integer', 'UInt32', (r) => r.toolFailures],
  ['outcome', 'text', 'String', (r) => r.outcome],
  ['health_grade', 'text', 'Nullable(String)', (r) => r.healthGrade],
  ['models', 'text', 'String', (r) => r.models.join(',')],
  ['input_tokens', 'bigint', 'UInt64', (r) => r.inputTokens],
  ['output_tokens', 'bigint', 'UInt64', (r) => r.outputTokens],
  ['cache_read_tokens', 'bigint', 'UInt64', (r) => r.cacheReadTokens],
  ['cache_write_tokens', 'bigint', 'UInt64', (r) => r.cacheWriteTokens],
  ['cost_usd', 'double precision', 'Float64', (r) => r.costUsd],
  ['secret_findings', 'integer', 'UInt32', (r) => r.secretFindings],
]
const names = ['machine', ...COLUMNS.map(([name]) => name)]
const values = (record: ArchiveRecord, machine: string) => {
  const row = sessionRow(record)
  return [machine, ...COLUMNS.map(([, , , of]) => of(row))]
}

const literal = (value: string | number | null) =>
  value === null ? 'NULL' : typeof value === 'number' ? String(Number.isFinite(value) ? value : 0) : `'${value.replaceAll('\u0000', '').replaceAll("'", "''")}'`

export function postgresSql(records: ArchiveRecord[], machine = hostname()): string {
  const update = names
    .filter((name) => !['machine', 'provider', 'session_id'].includes(name))
    .map((name) => `${name} = excluded.${name}`)
    .join(', ')
  return [
    'SET standard_conforming_strings = on;',
    'BEGIN;',
    `CREATE TABLE IF NOT EXISTS ${TABLE} (machine text, ${COLUMNS.map(([name, type]) => `${name} ${type}`).join(', ')}, PRIMARY KEY (machine, provider, session_id));`,
    ...records.map(
      (record) =>
        `INSERT INTO ${TABLE} (${names.join(', ')}) VALUES (${values(record, machine).map(literal).join(', ')}) ON CONFLICT (machine, provider, session_id) DO UPDATE SET ${update};`,
    ),
    'COMMIT;',
    '',
  ].join('\n')
}

export async function pushPostgres(url: string, records: ArchiveRecord[]): Promise<void> {
  await psql(url, [], postgresSql(records))
}

const RECORDS = 'brumby_records'

/** Whole report records (titles, paths, counts and redacted findings, no
 * transcripts), so any `brumby web` pointed at the database shows them. */
export function postgresRecordsSql(records: ArchiveRecord[], machine = hostname()): string {
  return [
    'SET standard_conforming_strings = on;',
    'BEGIN;',
    `CREATE TABLE IF NOT EXISTS ${RECORDS} (machine text, key text, record jsonb, PRIMARY KEY (machine, key));`,
    ...records.map(
      (record) =>
        `INSERT INTO ${RECORDS} VALUES (${literal(machine)}, ${literal(record.key)}, ${literal(JSON.stringify(record).replaceAll('\\u0000', ''))}) ON CONFLICT (machine, key) DO UPDATE SET record = excluded.record;`,
    ),
    'COMMIT;',
    '',
  ].join('\n')
}

function psql(url: string, args: string[], input = ''): Promise<string> {
  if (!/^postgres(ql)?:\/\//.test(url)) throw new Error('Give a postgres:// URL.')
  return new Promise((resolve, reject) => {
    const child = spawn('psql', [url, '-q', '-v', 'ON_ERROR_STOP=1', ...args], { stdio: ['pipe', 'pipe', 'pipe'] })
    let output = ''
    let errors = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      output += chunk
    })
    child.stderr.on('data', (chunk) => {
      errors += chunk
    })
    child.on('error', () => reject(new Error('PostgreSQL needs psql on PATH.')))
    child.on('close', (code) => (code === 0 ? resolve(output) : reject(new Error(errors.trim() || `psql exited ${code}`))))
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}

export async function pushPostgresRecords(url: string, records: ArchiveRecord[]): Promise<void> {
  await psql(url, [], postgresRecordsSql(records))
}

export async function readPostgresRecords(url: string): Promise<ArchiveRecord[]> {
  const output = await psql(url, ['-At', '-c', `SELECT record FROM ${RECORDS}`])
  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ArchiveRecord)
}

const TRANSCRIPTS = 'brumby_transcripts'
export type SharedChat = { id: string; source: string; title: string; updatedAt: number; messages: { role: 'user' | 'assistant'; text: string; at: number }[] }

/** A session as what was said, secrets redacted; tool calls and output stay home. */
export function sharedChat(record: ArchiveRecord, messages: SessionMessage[]): SharedChat {
  return {
    id: createHash('sha1').update(`${hostname()}:${record.key}`).digest('hex').slice(0, 20),
    source: record.provider,
    title: redactText(record.title).text,
    updatedAt: record.modified,
    messages: messages.flatMap((message) => {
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
      return text.trim() ? [{ role: message.type, text: redactText(text).text.slice(0, 20_000), at: Date.parse(message.timestamp ?? '') || 0 }] : []
    }),
  }
}

export function postgresTranscriptSql(chats: SharedChat[], machine = hostname()): string {
  return [
    'SET standard_conforming_strings = on;',
    'BEGIN;',
    `CREATE TABLE IF NOT EXISTS ${TRANSCRIPTS} (machine text, id text, updated bigint, chat jsonb, PRIMARY KEY (machine, id));`,
    ...chats.map(
      (chat) =>
        `INSERT INTO ${TRANSCRIPTS} VALUES (${literal(machine)}, ${literal(chat.id)}, ${Math.round(chat.updatedAt) || 0}, ${literal(JSON.stringify(chat).replaceAll('\\u0000', ''))}) ON CONFLICT (machine, id) DO UPDATE SET updated = excluded.updated, chat = excluded.chat;`,
    ),
    'COMMIT;',
    '',
  ].join('\n')
}

export async function pushPostgresTranscripts(url: string, chats: SharedChat[]): Promise<void> {
  await psql(url, [], postgresTranscriptSql(chats))
}

/** The newest shared conversations; none when no transcripts were pushed. */
export async function readPostgresTranscripts(url: string, limit = 1000): Promise<SharedChat[]> {
  const output = await psql(url, ['-At', '-c', `SELECT chat FROM ${TRANSCRIPTS} ORDER BY updated DESC LIMIT ${limit}`]).catch((error: Error) => {
    if (/does not exist/.test(error.message)) return ''
    throw error
  })
  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as SharedChat)
}

export async function pushClickHouse(url: string, records: ArchiveRecord[]): Promise<void> {
  const base = new URL(url)
  // Credentials in the URL go as headers: fetch refuses them in the address.
  const headers: Record<string, string> = {}
  if (base.username) headers['X-ClickHouse-User'] = decodeURIComponent(base.username)
  if (base.password) headers['X-ClickHouse-Key'] = decodeURIComponent(base.password)
  base.username = ''
  base.password = ''
  const query = async (sql: string, body?: string) => {
    const target = new URL(base)
    target.searchParams.set('query', sql)
    const response = await fetch(target, { method: 'POST', headers, body: body ?? '', signal: AbortSignal.timeout(120_000) })
    if (!response.ok) throw new Error(`ClickHouse answered ${response.status}: ${(await response.text()).slice(0, 200)}`)
  }
  await query(
    `CREATE TABLE IF NOT EXISTS ${TABLE} (machine String, ${COLUMNS.map(([name, , type]) => `${name} ${type}`).join(', ')}) ENGINE = ReplacingMergeTree ORDER BY (machine, provider, session_id)`,
  )
  const machine = hostname()
  await query(
    `INSERT INTO ${TABLE} FORMAT JSONEachRow`,
    records.map((record) => JSON.stringify(Object.fromEntries(values(record, machine).map((value, at) => [names[at], value])))).join('\n'),
  )
}
