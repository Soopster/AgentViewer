/** Holds a connection open while the page is seen; closes it `graceMs` after it is hidden. */
export function whileVisible(open: () => () => void, graceMs = 30_000): () => void {
  let close: (() => void) | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    close?.()
    close = null
  }
  const update = () => {
    clearTimeout(timer)
    if (document.visibilityState === 'hidden') timer = setTimeout(stop, graceMs)
    else close ??= open()
  }
  close = open()
  document.addEventListener('visibilitychange', update)
  if (document.visibilityState === 'hidden') update()
  return () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', update)
    stop()
  }
}
