/**
 * A reader that stops reading without disconnecting (a sleeping phone, a suspended tab) leaves every later frame
 * queued in this process. Past this much it is let go, and picks up again by reconnecting.
 */
export const STREAM_BACKLOG_MAX_BYTES = 32 * 1024 * 1024

/** Counts a stream's queue in bytes, which `readerStalled` needs. */
export const byteBacklog = (): QueuingStrategy<Uint8Array> => ({ highWaterMark: 0, size: (chunk) => chunk.byteLength })

/** Asked before a frame is added, so one large frame never counts against its own reader. */
export const readerStalled = (controller: ReadableStreamDefaultController<Uint8Array>) =>
  (controller.desiredSize ?? 0) < -STREAM_BACKLOG_MAX_BYTES
