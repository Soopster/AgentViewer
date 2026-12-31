/** @jsxImportSource @opentui/react */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { resolveImageRenderProtocol, type NativeImage } from '@opentui/core'
import { useRenderer } from '@opentui/react'
import { loadThumbnail } from './thumbnail'
import type { InspectorProps } from './inspection'
import { InspectorActions } from './InspectorActions'
import { grabPointer } from './pointer'

const unit = (v: number) => Math.max(0, Math.min(1, v))
export function imageCrop(w: number, h: number, zoom: number, x: number, y: number) {
  const width = Math.max(1, Math.floor(w / zoom)),
    height = Math.max(1, Math.floor(h / zoom))
  return { left: Math.round(unit(x) * (w - width)), top: Math.round(unit(y) * (h - height)), width, height }
}
const center = { x: 0.5, y: 0.5 }
type View = { zoom: number; fill: boolean; pan: typeof center }
function Picture({
  sources,
  index,
  width,
  height,
  theme,
  view,
}: Pick<InspectorProps, 'width' | 'height' | 'theme'> & { sources: string[]; index: number; view: View }) {
  const renderer = useRenderer()
  const [image, setImage] = useState<NativeImage | 'failed'>()
  useEffect(() => {
    let wanted = true
    let loaded: NativeImage | undefined
    void loadThumbnail(sources, index, { width: 2048, height: 1536 }, { owner: renderer.nativeScene.resourceContext }, () => wanted).then(
      (value) => {
        if (!wanted) value?.dispose()
        else {
          loaded = value
          setImage(value)
        }
      },
      () => {
        if (wanted) setImage('failed')
      },
    )
    return () => {
      wanted = false
      loaded?.dispose()
    }
  }, [renderer, index, sources])
  const protocol = resolveImageRenderProtocol('auto', renderer.capabilities, Boolean(renderer.resolution))
  return (
    <box flexDirection="column" width={width} height={height} overflow="hidden">
      <text fg={theme.muted} wrapMode="none">
        {' ' +
          (index + 1) +
          '/' +
          sources.length +
          ' · ' +
          (image && image !== 'failed'
            ? 'Preview ' + image.width + '×' + image.height + ' · ' + protocol
            : image === 'failed'
              ? 'Image unavailable'
              : 'Loading…')}
      </text>
      {image && image !== 'failed' ? (
        <image
          id={'inspector-image-' + index}
          source={image}
          crop={imageCrop(image.width, image.height, view.zoom, view.pan.x, view.pan.y)}
          fit={view.fill ? 'cover' : 'fit'}
          width={width}
          height={Math.max(1, height - 1)}
          protocol="auto"
          onError={() => setImage('failed')}
        />
      ) : null}
    </box>
  )
}

export function ImageInspector({ sources, initial, width, height, keys, theme }: InspectorProps & { sources: string[]; initial: number }) {
  const [index, setIndex] = useState(initial)
  const [compare, setCompare] = useState(false)
  const [fill, setFill] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState(center)
  const drag = useRef({ x: 0, y: 0, pan: center })
  const count = sources.length
  const paneWidth = Math.max(1, Math.floor(width / (compare ? 2 : 1)))
  const paneHeight = Math.max(1, height - 2)
  useLayoutEffect(() => {
    keys.current = (name) => {
      switch (name) {
        case '[':
        case ']':
          setIndex((i) => (i + count + (name === '[' ? -1 : 1)) % count)
          break
        case 'c':
          if (count > 1) setCompare((c) => !c)
          break
        case 'f':
          setFill((f) => !f)
          break
        case '+':
        case '=':
          setZoom((z) => Math.min(8, z * 2))
          break
        case '-':
          setZoom((z) => Math.max(1, z / 2))
          break
        case '0':
          setZoom(1)
          setPan(center)
          setFill(false)
          break
        case 'left':
        case 'right':
        case 'up':
        case 'down':
          if (zoom > 1)
            setPan((p) => ({
              x: unit(p.x + (name === 'right' ? 1 : name === 'left' ? -1 : 0) / (zoom * 3)),
              y: unit(p.y + (name === 'down' ? 1 : name === 'up' ? -1 : 0) / (zoom * 3)),
            }))
      }
    }
  })
  return (
    <>
      <text fg={theme.text} wrapMode="none">
        {' ' + zoom * 100 + '% · ' + (fill ? 'Fill' : 'Fit') + (compare ? ' · Compare' : '') + ' · Drag or arrows to pan'}
      </text>
      <box
        height={paneHeight}
        flexDirection="row"
        onMouse={grabPointer}
        onMouseDown={(e) => {
          drag.current = { x: e.x, y: e.y, pan }
        }}
        onMouseDrag={(e) => {
          if (zoom <= 1) return
          const start = drag.current
          setPan({ x: unit(start.pan.x + (start.x - e.x) / paneWidth / (zoom - 1)), y: unit(start.pan.y + (start.y - e.y) / paneHeight / (zoom - 1)) })
        }}
        onMouseScroll={(e) => keys.current(e.scroll?.direction === 'up' ? '+' : '-')}
      >
        {(compare ? [index, (index + 1) % count] : [index]).map((i) => (
          <Picture key={i} sources={sources} index={i} theme={theme} width={paneWidth} height={paneHeight} view={{ zoom, pan, fill }} />
        ))}
      </box>
      <InspectorActions
        keys={keys}
        theme={theme}
        actions={
          width < 68
            ? ['+', '-', 'f Fit', '0', ...(count > 1 ? ['[', ']', 'c Compare'] : [])]
            : ['+ Zoom', '- Out', 'f Fit/Fill', '0 Reset', ...(count > 1 ? ['[ Prev', '] Next', 'c Compare'] : [])]
        }
      />
    </>
  )
}
