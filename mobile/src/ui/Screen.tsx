import { useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { createStore, useStore, type Store } from '../state/store'
import { useTheme } from './theme'

/** Where the system keeps its bars at one side (iPhone Duo), as `side`. Bars at both sides are only a phone lying down. */
export function useSideBars(): 'left' | 'right' | null {
  const { left, right } = useSafeAreaInsets()
  const holds = (inset: number, other: number) => inset >= 56 && inset <= 120 && other < 30
  return holds(right, left) ? 'right' : holds(left, right) ? 'left' : null
}

/** Below the clock and camera, which the system draws at the top of the same side. */
const RAIL_TOP = 164
const Rail = createContext<Store<ReactNode> | null>(null)

/** Shows a header's buttons at the side, below the system's own. The caller draws them itself where there are no side bars. */
export function useRail(buttons: ReactNode, shown: boolean) {
  const rail = useContext(Rail)
  useLayoutEffect(() => {
    rail?.set(shown ? buttons : null)
  })
  useLayoutEffect(() => () => rail?.set(null), [rail])
}

function RailView({ rail, side }: { rail: Store<ReactNode>; side: 'left' | 'right' }) {
  const insets = useSafeAreaInsets()
  const buttons = useStore(rail)
  if (!buttons) return null
  return (
    <View
      layout={{ position: 'absolute', top: RAIL_TOP, ...(side === 'right' ? { right: 0 } : { left: 0 }), width: insets[side], alignItems: 'center', gap: 10 }}
    >
      {buttons}
    </View>
  )
}

/** A screen's ground. It keeps clear of the sides, where iPhone Duo and a phone lying down have bars and cameras. */
export function Screen({ bottom = 0, children }: { bottom?: number; children: ReactNode }) {
  const theme = useTheme()
  const { left, right } = useSafeAreaInsets()
  const side = useSideBars()
  const [rail] = useState(() => createStore<ReactNode>(null))
  return (
    <Rail.Provider value={rail}>
      <View layout={{ flex: 1, paddingLeft: left, paddingRight: right, paddingBottom: bottom }} style={{ background: theme.screen }}>
        {children}
        {side ? <RailView rail={rail} side={side} /> : null}
      </View>
    </Rail.Provider>
  )
}
