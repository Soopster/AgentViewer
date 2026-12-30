import { QrScannerView, type QrScannerState } from 'app-appplatform'
import { registerView, viewPropsSetters, type SharedViewProps } from 'nitro-ui-renderer'
import { useCallback, useLayoutEffect, useRef } from 'react'

interface NativeProps extends SharedViewProps {
  active?: boolean
}

declare module 'nitro-ui-renderer' {
  interface ViewDefinitionMap {
    QrScannerView: { view: QrScannerView; props: NativeProps }
  }
}

const NativeQrScanner = registerView('QrScannerView', () => new QrScannerView(), {
  ...viewPropsSetters,
  active: (view, value) => {
    view.active = value ?? false
  },
})

/** The camera filling its parent. It reports a code again for as long as it sees it. */
export function QrScanner({ active, onScan, onState }: { active: boolean; onScan: (text: string) => void; onState: (state: QrScannerState) => void }) {
  const latest = useRef({ onScan, onState })
  useLayoutEffect(() => {
    latest.current = { onScan, onState }
  })
  const ref = useCallback((view: QrScannerView | null) => {
    if (!view) return
    view.setOnScan((text) => latest.current.onScan(text))
    view.setOnState((state) => latest.current.onState(state))
    return () => {
      view.setOnScan(undefined)
      view.setOnState(undefined)
    }
  }, [])
  return <NativeQrScanner ref={ref} active={active} layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
}
