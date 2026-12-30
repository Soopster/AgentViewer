import { useSyncExternalStore } from 'react'
import type { TuiPierreDiffRow, TuiPierreSplitRow } from '../pierreDiffView'

// Keep file folds through virtual unmounts. Keyboard review reads the same
// projection as the rendered card, including when hunk labels are hidden.
const folds = new Map<string, ReadonlySet<string>>()
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useDiffFileFolds(namespace: string) {
  return useSyncExternalStore(subscribe, () => folds.get(namespace))
}

export function setDiffFileFold(namespace: string, path: string, collapsed: boolean) {
  const next = new Set(folds.get(namespace))
  if (collapsed) next.add(path)
  else next.delete(path)
  folds.delete(namespace)
  if (next.size) folds.set(namespace, next)
  if (folds.size > 256) folds.delete(folds.keys().next().value!)
  for (const listener of listeners) listener()
}

export function foldedFiles(namespace: string) {
  return folds.get(namespace)
}

export function unfoldedRows(rows: (TuiPierreDiffRow | TuiPierreSplitRow)[], hidden?: ReadonlySet<string>) {
  return hidden ? rows.filter((row) => !row.filePath || row.tone === 'file' || row.tone === 'tree' || !hidden.has(row.filePath)) : rows
}
