export type SseFrame = { event: string; data: unknown }

/** Feeds text in whatever pieces the network makes; frames come out whole. */
export function createSseParser(onFrame: (frame: SseFrame) => void) {
  let buffer = ''
  return (text: string) => {
    buffer += text
    // A CR at the very end may be half of a CRLF still arriving.
    const held = buffer.endsWith('\r') ? '\r' : ''
    buffer = buffer.slice(0, buffer.length - held.length).replace(/\r\n?/g, '\n')
    let end: number
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const lines = buffer.slice(0, end).split('\n')
      buffer = buffer.slice(end + 2)
      let event = 'message'
      const data: string[] = []
      for (const line of lines) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) data.push(line.slice(line[5] === ' ' ? 6 : 5))
      }
      if (!data.length) continue
      const raw = data.join('\n')
      let parsed: unknown = raw
      try {
        parsed = JSON.parse(raw)
      } catch {
        /* plain text, such as [DONE] */
      }
      onFrame({ event, data: parsed })
    }
    buffer += held
  }
}
