/** @jsxImportSource @opentui/react */
import type { TuiThemePalette } from '../theme'
import { sidebarQuietColor } from './app/SidebarChrome'
import { fitText } from './textLayout'
import type { WindowPlace } from './windowPlaces'

/** A workspace's windows, drawn small where they are. `titles` holds those to draw; one that has gone is left out. */
export function WorkspaceMap({
  theme,
  places,
  titles,
  selected,
  width,
  height,
}: {
  theme: TuiThemePalette
  places: readonly WindowPlace[]
  titles: ReadonlyMap<string, string>
  selected?: string
  width: number
  height: number
}) {
  return (
    <box id="overview-map" width={width} height={height} flexShrink={0}>
      {places.map((place) => {
        const title = titles.get(place.key)
        if (!title) return null
        // Both edges are rounded, so neighbours meet without a gap.
        const left = Math.round(place.left * width)
        const top = Math.round(place.top * height)
        const wide = Math.max(4, Math.round(place.right * width) - left)
        const tall = Math.max(3, Math.round(place.bottom * height) - top)
        const on = place.key === selected
        return (
          <box
            key={place.key}
            position="absolute"
            left={left}
            top={top}
            width={wide}
            height={tall}
            border
            borderStyle={on ? 'heavy' : 'rounded'}
            borderColor={on ? theme.cyan : theme.border2}
            backgroundColor={on ? theme.surface3 : theme.surface2}
            overflow="hidden"
            alignItems="center"
            justifyContent="center"
          >
            <text fg={on ? theme.cyan : sidebarQuietColor(theme)} wrapMode="none" selectable={false}>
              {fitText(title, wide - 2).trimEnd()}
            </text>
          </box>
        )
      })}
    </box>
  )
}
