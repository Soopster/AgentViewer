/** @jsxImportSource @opentui/react */
import { resolveImageRenderProtocol, type NativeImage } from '@opentui/core'
import { useRenderer } from '@opentui/react'
import React, { useEffect, useState } from 'react'
import { actionPointer } from './pointer'
import { loadThumbnail } from './thumbnail'

const COLUMNS = 80
const ROWS = 12
/** A cell in pixels, for a terminal that does not say. */
const CELL = { width: 10, height: 20 }

/** Bounded previews: protocol=auto uses terminal graphics or colored blocks. */
function TranscriptImage({
  sources,
  index,
  width,
  muted,
  onOpen,
}: {
  sources: string[]
  index: number
  width: number
  muted: string
  onOpen?: (index: number) => void
}) {
  const renderer = useRenderer()
  const [image, setImage] = useState<NativeImage | 'failed'>()
  // `sources` and not the text in it: reading one is reading megabytes back from disk (sourceImages.ts).
  useEffect(() => {
    let wanted = true
    const { resolution, terminalWidth, terminalHeight } = renderer
    const cell = resolution?.width && resolution.height ? { width: resolution.width / terminalWidth, height: resolution.height / terminalHeight } : CELL
    // Drawn as coloured blocks, a cell shows two pixels by four at the most.
    const graphics = !renderer.capabilities || resolveImageRenderProtocol('auto', renderer.capabilities, Boolean(resolution)) !== 'blocks'
    const size = graphics ? { width: Math.ceil(COLUMNS * cell.width), height: Math.ceil(ROWS * cell.height) } : { width: COLUMNS * 2, height: ROWS * 4 }
    void loadThumbnail(sources, index, size, { owner: renderer.nativeScene.resourceContext }, () => wanted).then(
      (loaded) => {
        if (wanted) setImage(loaded)
        else loaded?.dispose()
      },
      () => {
        if (wanted) setImage('failed')
      },
    )
    return () => {
      wanted = false
    }
  }, [sources, index, renderer])
  useEffect(
    () => () => {
      if (image && image !== 'failed') image.dispose()
    },
    [image],
  )
  if (image === 'failed') return <text fg={muted}>Image preview unavailable</text>
  return (
    <image
      onMouse={onOpen ? actionPointer : undefined}
      onMouseDown={(e) => {
        if (onOpen && e.button === 0) {
          e.stopPropagation()
          onOpen(index)
        }
      }}
      source={image}
      width={Math.max(1, Math.min(width, COLUMNS))}
      height={ROWS}
      fit="fit"
      protocol="auto"
      onError={() => setImage('failed')}
    />
  )
}

export function TranscriptImages({ sources, width, muted, onOpen }: { sources: string[]; width: number; muted: string; onOpen?: (index: number) => void }) {
  return (
    <box flexDirection="column" flexShrink={0}>
      {Array.from({ length: sources.length }, (_, index) => (
        <TranscriptImage onOpen={onOpen} key={index} sources={sources} index={index} width={width} muted={muted} />
      ))}
    </box>
  )
}
