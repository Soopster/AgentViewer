/** @jsxImportSource @opentui/react */
// Run in a PTY by terminalTitleImageSmoke.ts: a session title changing while images are sent.
import { useEffect, useState } from 'react'
import { crc32, deflateSync } from 'node:zlib'
import { createCliRenderer } from '@opentui/core'
import { createRoot } from '@opentui/react'
import { writeTerminalTitle } from './terminalTitle'

const SIZE = 700
function noisePng(seed: number): Uint8Array {
  const rows = Buffer.alloc(SIZE * (SIZE * 3 + 1))
  let value = seed
  for (let i = 0; i < rows.length; i++) {
    value = (Math.imul(value, 1103515245) + 12345) | 0
    rows[i] = i % (SIZE * 3 + 1) === 0 ? 0 : value >>> 16
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(SIZE, 0)
  head.writeUInt32BE(SIZE, 4)
  head.set([8, 2], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
const images = [1, 2, 3, 4].map(noisePng)

const renderer = await createCliRenderer({ screenMode: 'alternate-screen' })
function App() {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    let count = 0
    const titles = setInterval(() => writeTerminalTitle(renderer, `title ${count++}`), 5)
    const next = setInterval(() => setShown((at) => (at + 1) % images.length), 700)
    const stop = setTimeout(() => {
      clearInterval(titles)
      clearInterval(next)
      renderer.destroy()
    }, 4000)
    return () => {
      clearInterval(titles)
      clearInterval(next)
      clearTimeout(stop)
    }
  }, [])
  return <image key={shown} source={images[shown]!} width={60} height={20} protocol="kitty" />
}
createRoot(renderer).render(<App />)
renderer.once('destroy', () => setTimeout(() => process.exit(0), 200))
