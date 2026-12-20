// Compare disjoint windows. A single GC or allocation spike should not
// determine whether a long idle session passes. Retain at most ten samples.
const windowSize = 5
function median(values: number[]) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!
}

export class TranscriptSoak {
  private first: number[] = []
  private last: number[] = []
  private peak = 0
  private samples = 0
  constructor(private readonly limitMiB: number) {
    if (!Number.isFinite(limitMiB) || limitMiB < 0) throw new RangeError('Invalid TUI_MEMORY_MAX_GROWTH_MIB')
  }

  record(rss: number) {
    if (!Number.isFinite(rss) || rss <= 0) throw new RangeError('Invalid RSS')
    this.samples++
    this.peak = Math.max(this.peak, rss)
    if (this.first.length < windowSize) this.first.push(rss)
    else {
      this.last.push(rss)
      if (this.last.length > windowSize) this.last.shift()
    }
  }

  result() {
    const common = { samples: this.samples, peakBytes: this.peak, limitMiB: this.limitMiB }
    if (this.last.length < windowSize) return { ...common, status: 'insufficient' as const }
    const baselineBytes = median(this.first)
    const finalBytes = median(this.last)
    const growthBytes = finalBytes - baselineBytes
    return { ...common, baselineBytes, finalBytes, growthBytes,
      status: growthBytes > this.limitMiB * 1024 ** 2 ? 'regressed' as const : 'passed' as const }
  }
}
