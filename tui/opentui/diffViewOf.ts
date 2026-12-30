import type { TuiPierreDiffRow, TuiPierreDiffView, TuiPierreSplitRow } from './pierreDiffView'

/** A diff view whose two layouts are built when first read. A screen shows one of them, and either is an object per line. */
export function diffViewOf(
  source: Pick<TuiPierreDiffView, 'files' | 'patches'>,
  stacked: () => TuiPierreDiffRow[],
  split: () => TuiPierreSplitRow[],
): TuiPierreDiffView {
  let rows: TuiPierreDiffRow[] | undefined, splitRows: TuiPierreSplitRow[] | undefined
  return {
    files: source.files,
    patches: source.patches,
    get rows() {
      return (rows ??= stacked())
    },
    get splitRows() {
      return (splitRows ??= split())
    },
  }
}
