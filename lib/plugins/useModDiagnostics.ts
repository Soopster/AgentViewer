import { useMemo, useSyncExternalStore } from 'react'
import { modDiagnosticsVersion, readModDiagnostics, subscribeModDiagnostics } from './modDiagnostics'
export function useModDiagnostics() {
  const version = useSyncExternalStore(subscribeModDiagnostics, modDiagnosticsVersion, modDiagnosticsVersion)
  return useMemo(() => readModDiagnostics(), [version])
}
