import { constants, createGzip } from 'node:zlib'

/** Compresses an event stream, flushing after every frame so none is held back.
 * Next's own compression skips `no-transform` responses, which an event stream
 * has to be. */
export function gzipEventStream(source: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
  const gzip = createGzip({ level: 1 })
  const reader = source.getReader()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      gzip.on('data', (chunk: Buffer) => {
        try { controller.enqueue(chunk) } catch { gzip.destroy() }
      })
      gzip.on('end', () => {
        try { controller.close() } catch { /* already cancelled */ }
      })
      void (async () => {
        for (;;) {
          const { done, value } = await reader.read()
          if (done || gzip.destroyed) break
          gzip.write(value)
          gzip.flush(constants.Z_SYNC_FLUSH)
        }
        if (!gzip.destroyed) gzip.end()
      })().catch(error => controller.error(error))
    },
    cancel(reason) {
      gzip.destroy()
      return reader.cancel(reason)
    },
  })
}
