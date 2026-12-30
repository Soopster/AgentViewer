// Each session's gated pipeline, kept app-local. Node only.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import type { CePipeline } from './types'

interface Store {
  pipelines: CePipeline[]
}

export const dataDir = () => path.join(/* turbopackIgnore: true */ process.cwd(), '.brumby-data', 'compound')
const storeFile = () => path.join(dataDir(), 'pipelines.json')
const MAX_PIPELINES = 100

export async function readStore(): Promise<Store> {
  let text: string
  try {
    text = await readFile(storeFile(), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { pipelines: [] }
    throw error
  }
  const value = JSON.parse(text) as Partial<Store>
  return { pipelines: Array.isArray(value.pipelines) ? value.pipelines : [] }
}

export async function updateStore<T>(change: (store: Store) => T | Promise<T>): Promise<T> {
  const file = storeFile()
  await mkdir(path.dirname(file), { recursive: true })
  return withFileLock(file, async () => {
    const store = await readStore()
    const result = await change(store)
    store.pipelines = store.pipelines.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_PIPELINES)
    const temporary = `${file}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 })
    await rename(temporary, file)
    return result
  })
}

export const putPipeline = (pipeline: CePipeline) =>
  updateStore((store) => {
    // One live pipeline per session: a new one retires the last.
    for (const item of store.pipelines) if (item.session === pipeline.session && item.id !== pipeline.id && item.status !== 'done') item.status = 'stopped'
    store.pipelines = [{ ...pipeline, updatedAt: Date.now() }, ...store.pipelines.filter((item) => item.id !== pipeline.id)]
  })
