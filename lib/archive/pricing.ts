// Your own per-million-token prices, for models the built-in list lacks or gets wrong.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { knownPriceForModel, usageCost } from '../analytics'
import { archiveDirectory } from './store'
import type { ArchiveRecord } from './types'

/** Dollars per million tokens, or `priceAs` to borrow another model's price. */
export type CustomPrice = { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; priceAs?: string }
export type CustomPricing = Record<string, CustomPrice>

export const pricingFile = () => path.join(archiveDirectory(), 'pricing.json')

export async function readCustomPricing(): Promise<CustomPricing> {
  try {
    const parsed = JSON.parse(await readFile(pricingFile(), 'utf8')) as CustomPricing
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined)

/** An entry's price; a bare key also matches a provider-prefixed name, and one with `/` matches only exactly. */
function priceOf(pricing: CustomPricing, model: string) {
  const key = pricing[model] ? model : Object.keys(pricing).find((name) => !name.includes('/') && model.endsWith(`/${name}`))
  const entry = key ? pricing[key] : undefined
  if (!entry) return undefined
  if (entry.priceAs) return knownPriceForModel(entry.priceAs) ?? null
  return { in: number(entry.input) ?? 0, out: number(entry.output) ?? 0, cacheRead: number(entry.cacheRead), cacheWrite: number(entry.cacheWrite) }
}

/** Reprices buckets of the models named; an unknown `priceAs` target leaves them unpriced, never free. */
export function applyCustomPricing(records: ArchiveRecord[], pricing: CustomPricing): ArchiveRecord[] {
  if (!Object.keys(pricing).length) return records
  return records.map((record) => {
    let changed = false
    const usage = record.usage.map((bucket) => {
      const price = priceOf(pricing, bucket.model)
      if (price === undefined) return bucket
      changed = true
      return { ...bucket, cost: price ? usageCost(price, bucket).total : null }
    })
    return changed ? { ...record, usage } : record
  })
}
