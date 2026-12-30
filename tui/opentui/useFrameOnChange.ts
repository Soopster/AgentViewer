import { useLayoutEffect } from 'react'
import { useRenderer } from '@opentui/react'

/** Ask for a frame when `look` changes, for something drawn from refs rather than from renderables' props. */
export function useFrameOnChange(look: string) {
  const renderer = useRenderer()
  useLayoutEffect(() => {
    renderer.requestRender()
  }, [look, renderer])
}
