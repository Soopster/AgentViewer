import type { PartBytes } from './deliveryFile'
import { TranscriptPageStore } from './transcriptPageStore'

type Allocation = { id?: number; size: number }

// Source pages can outlive a cache entry through an active reader, a patch
// prefix or a plugin. Release storage only when the last row lets go.
/** Now, and not at the next collection: a long transcript is 10MB of these, and is on disk already. */
function letGo(bytes: Uint8Array) {
  if (bytes.byteLength === bytes.buffer.byteLength) (bytes.buffer as ArrayBuffer & { transfer?(size: number): ArrayBuffer }).transfer?.(0)
}

export class SourcePagePool {
  private store?: TranscriptPageStore
  private serial = 0
  private resident = 0
  private spilled = 0
  private disabled = false
  private readonly allocations = new FinalizationRegistry<Allocation>(({ id, size }) => {
    if (id === undefined) {
      this.resident -= size
      return
    }
    try {
      this.store!.release(id)
      this.spilled -= size
      if (!this.spilled) {
        this.store!.close()
        this.store = undefined
      }
    } catch {
      this.disabled = true
    }
  })

  constructor(
    private memoryLimit = 512 * 1024,
    private diskLimit = 128 * 1024 ** 2,
  ) {}

  usage() {
    return { resident: this.resident, spilled: this.spilled }
  }

  /** Takes `bytes`, which may be empty after. `inMemory` false files them at once, whatever room is left. */
  install<T extends string>(field: T, bytes: Uint8Array, inMemory = true) {
    const size = bytes.byteLength
    if (!this.disabled && (!inMemory || this.resident + size > this.memoryLimit) && this.spilled + size <= this.diskLimit) {
      const id = ++this.serial
      try {
        this.store ??= TranscriptPageStore.open()
        this.store.write(id, 0, bytes)
        this.spilled += size
        letGo(bytes)
        const page = { field, data: id, pool: this }
        this.allocations.register(page, { id, size })
        return page
      } catch {
        this.disabled = true
      }
    }
    // The source is authoritative. Never evict it on a failed spill.
    this.resident += size
    const page = { field, data: bytes, pool: this }
    this.allocations.register(page, { size })
    return page
  }

  read(data: PartBytes | number): Uint8Array {
    return typeof data === 'number' ? this.store!.read(data, 0) : (data as Uint8Array)
  }
}

export const sourcePagePool = new SourcePagePool()
