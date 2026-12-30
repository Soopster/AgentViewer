// One 4 KiB page holds 512 Fenwick nodes. A page turn or live append
// shares untouched pages without keeping the previous snapshot alive.
const SHIFT = 9
const SIZE = 1 << SHIFT
const MASK = SIZE - 1

/** Mutable Fenwick index for variable-height terminal rows. Layout updates and
 * offset lookups are logarithmic; scroll events never scan the document. */
export class RowHeightIndex {
  private version = 0
  get revision() {
    return this.version
  }
  readonly length: number
  private pages: Float64Array[]
  private shared: Uint8Array
  constructor(heights: readonly number[] | RowHeightIndex)
  constructor(length: number, heightAt: (index: number) => number, prefix?: RowHeightIndex)
  constructor(source: readonly number[] | number | RowHeightIndex, heightAt?: (index: number) => number, prefix?: RowHeightIndex) {
    const length = typeof source === 'number' ? source : source.length
    this.length = length
    const count = Math.ceil((length + 1) / SIZE)
    this.shared = new Uint8Array(count)
    if (source instanceof RowHeightIndex) {
      this.pages = this.sharePages(source)
      return
    }
    this.pages = prefix ? this.sharePages(prefix) : []
    if (prefix) {
      if (length < prefix.length) throw new RangeError('Tail cannot shorten a row index')
      if (prefix.length === length) return
      const last = prefix.pages.length - 1
      if (this.pages[last]!.length < SIZE) {
        const grown = new Float64Array(Math.min(SIZE, length + 1 - last * SIZE))
        grown.set(this.pages[last]!)
        this.pages[last] = grown
        this.shared[last] = 0
      }
    }
    for (let i = this.pages.length; i < count; i++) {
      this.pages.push(new Float64Array(Math.min(SIZE, length + 1 - i * SIZE)))
    }
    if (prefix) {
      // A power-of-two join includes the preceding part of the new range.
      for (let i = prefix.length; i < length; i++) {
        const end = i + 1
        const preceding = this.offset(i) - this.offset(end - (end & -end))
        this.pages[end >>> SHIFT]![end & MASK] = preceding + RowHeightIndex.valid(heightAt!(i))
      }
      return
    }
    for (let index = 0; index < length; index++) {
      const height = RowHeightIndex.valid(typeof source === 'number' ? heightAt!(index) : source[index]!)
      this.pages[(index + 1) >>> SHIFT]![(index + 1) & MASK] += height
      const parent = index + 1 + ((index + 1) & -(index + 1))
      if (parent <= length) this.pages[parent >>> SHIFT]![parent & MASK] += this.node(index + 1)
    }
  }
  private sharePages(source: RowHeightIndex) {
    // Either side can receive new layout measurements after a fork.
    source.shared.fill(1)
    this.shared.fill(1, 0, source.pages.length)
    return source.pages.slice()
  }
  withTail(length: number, heightAt: (index: number) => number) {
    return new RowHeightIndex(length, heightAt, this)
  }
  // A page turn replaces hydrated rows with directory estimates and vice
  // versa. Fork the index for React isolation, then visit only those
  // two spans. Overlapping rows can have new bodies and are read once.
  withPage(previous: { start: number; end: number }, next: { start: number; end: number }, heightAt: (index: number) => number) {
    const rows = new RowHeightIndex(this)
    for (let i = previous.start; i < previous.end; i++) {
      if (i < next.start || i >= next.end) rows.update(i, heightAt(i))
    }
    for (let i = next.start; i < next.end; i++) rows.update(i, heightAt(i))
    return rows
  }
  private static valid(height: number) {
    return Number.isFinite(height) ? Math.max(1, Math.ceil(height)) : 1
  }
  private node(i: number) {
    return this.pages[i >>> SHIFT]![i & MASK]!
  }
  get total() {
    return this.offset(this.length)
  }
  // Each node holds a range ending at this row. Remove its preceding
  // subtrees to recover the point value without a second per-row array.
  height(index: number) {
    if (!Number.isInteger(index) || index < 0 || index >= this.length) return 0
    const end = index + 1
    const start = end - (end & -end)
    let height = this.node(end)
    for (let i = index; i > start; i -= i & -i) height -= this.node(i)
    return height
  }
  offset(end: number) {
    let sum = 0
    for (let i = Math.max(0, Math.min(Math.floor(end), this.length)); i > 0; i -= i & -i) sum += this.node(i)
    return sum
  }
  update(index: number, height: number) {
    if (!Number.isInteger(index) || index < 0 || index >= this.length) return 0
    const next = RowHeightIndex.valid(height)
    const delta = next - this.height(index)
    if (!delta) return 0
    this.version++
    for (let i = index + 1; i <= this.length; i += i & -i) {
      const page = i >>> SHIFT
      if (this.shared[page]) {
        this.pages[page] = this.pages[page]!.slice()
        this.shared[page] = 0
      }
      this.pages[page]![i & MASK] += delta
    }
    return delta
  }
  /** First row whose end lies beyond offset; length at/beyond the end. */
  at(offset: number) {
    if (offset < 0) return 0
    let index = 0
    let sum = 0
    let step = 1
    while (step * 2 <= this.length) step *= 2
    for (; step; step = Math.floor(step / 2)) {
      const next = index + step
      if (next <= this.length && sum + this.node(next) <= offset) {
        index = next
        sum += this.node(next)
      }
    }
    return index
  }
  window(top: number, height: number, overscan = Math.max(8, height)) {
    const start = Math.min(this.length, this.at(Math.max(0, top - overscan)))
    const end = Math.min(this.length, Math.max(start, this.at(Math.max(0, top + height + overscan)) + 1))
    return { start, end, before: this.offset(start), after: this.total - this.offset(end) }
  }
}
