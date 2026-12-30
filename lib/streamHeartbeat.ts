export const STREAM_HEARTBEAT_MS = 15_000

/**
 * Keeps a turn's stream audibly alive. A model can think, or a tool run, for minutes without a frame,
 * and only a pulse tells a client that from a connection that has died. One is sent at once, so the
 * client knows to expect them, and then whenever the stream has been quiet.
 */
export function withStreamHeartbeat(response: Response, quietMs = STREAM_HEARTBEAT_MS): Response {
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) return response
  const reader = response.body.getReader()
  const encoder = new TextEncoder()
  const pulse = () => encoder.encode(`event: heartbeat\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`)
  let timer: ReturnType<typeof setTimeout> | undefined
  /** Whether the last bytes closed a frame. A pulse in the middle of one would be read as part of it. */
  let betweenFrames = true
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(pulse())
      timer = setInterval(() => {
        if (betweenFrames) controller.enqueue(pulse())
      }, quietMs)
      ;(timer as { unref?: () => void }).unref?.()
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          clearInterval(timer)
          controller.close()
          return
        }
        betweenFrames = value.at(-1) === 10 && value.at(-2) === 10
        ;(timer as { refresh?: () => void } | undefined)?.refresh?.()
        controller.enqueue(value)
      } catch (error) {
        clearInterval(timer)
        controller.error(error)
      }
    },
    cancel(reason) {
      clearInterval(timer)
      return reader.cancel(reason)
    },
  })
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers })
}
