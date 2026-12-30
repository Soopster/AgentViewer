// Which feature each session works on, and its gated pipeline. App-local: upstream keeps one
// `.specify/feature.json` per checkout, which two sessions would overwrite for each other. Node only.
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { withFileLock } from '../fileLock'
import type { SpecPipeline } from './types'

interface Store {
  bindings: Record<string, { root: string; feature: string; at: number }>
  pipelines: SpecPipeline[]
}

const storeFile = () => path.join(/* turbopackIgnore: true */ process.cwd(), '.brumby-data', 'spec-kit.json')
const MAX_BINDINGS = 300,
  MAX_PIPELINES = 100

export async function readStore(): Promise<Store> {
  let text: string
  try {
    text = await readFile(storeFile(), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { bindings: {}, pipelines: [] }
    throw error
  }
  const value = JSON.parse(text) as Partial<Store>
  return { bindings: value.bindings ?? {}, pipelines: Array.isArray(value.pipelines) ? value.pipelines : [] }
}

export async function updateStore<T>(change: (store: Store) => T): Promise<T> {
  const file = storeFile()
  await mkdir(path.dirname(file), { recursive: true })
  return withFileLock(file, async () => {
    const store = await readStore()
    const result = change(store)
    store.bindings = Object.fromEntries(
      Object.entries(store.bindings)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, MAX_BINDINGS),
    )
    store.pipelines = store.pipelines.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_PIPELINES)
    const temporary = `${file}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify(store, null, 2)}\n`, { mode: 0o600 })
    await rename(temporary, file)
    return result
  })
}

export const bindFeature = (session: string, root: string, feature: string) =>
  updateStore((store) => {
    store.bindings[session] = { root, feature, at: Date.now() }
  })
export const putPipeline = (pipeline: SpecPipeline) =>
  updateStore((store) => {
    // One live pipeline per session: a new one retires the last.
    for (const item of store.pipelines) if (item.session === pipeline.session && item.id !== pipeline.id && item.status !== 'done') item.status = 'stopped'
    store.pipelines = [{ ...pipeline, updatedAt: Date.now() }, ...store.pipelines.filter((item) => item.id !== pipeline.id)]
  })
