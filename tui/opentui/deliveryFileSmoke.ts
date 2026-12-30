// A long transcript's pages reach the app as a file and are read one at a time (deliveryFile.ts).
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { DeliveryFile, discardPartsFile, isFilePart, openPartsFile, setPartsAside, type FilePart, type PartBytes } from './deliveryFile'

const filled = (size: number, value: number) => new Uint8Array(size).fill(value)
const bytesOf = (file: DeliveryFile, part: PartBytes) => file.read(part as FilePart)
type Delivery = { rows: string[]; sourcePages: { id: number; bytes: PartBytes }[]; images: { data: PartBytes[] }; partsFile?: string | DeliveryFile }
const delivery = (rows: string[]): Delivery => ({
  rows,
  sourcePages: [
    { id: 1, bytes: filled(50_000, 1) },
    { id: 2, bytes: filled(60_000, 2) },
  ],
  images: { data: [filled(300_000, 3)] },
})

// Too little to be worth a file.
const small = { sourcePages: [{ bytes: filled(100, 1) }] }
assert.equal(setPartsAside(small), small)

// Its buffers aside, and then, with many rows, all of it.
for (const rows of [['one'], Array.from({ length: 20_000 }, (_, at) => `row ${at}`)]) {
  const sent = setPartsAside(delivery(rows)) as Delivery & { message?: FilePart }
  const name = sent.partsFile as string
  assert.equal(Boolean(sent.message), rows.length > 1)
  assert.equal(statSync(name).mode & 0o777, process.platform === 'win32' ? statSync(name).mode & 0o777 : 0o600, 'others can read a transcript')
  const got = openPartsFile(structuredClone(sent)) as Delivery
  const file = got.partsFile as DeliveryFile
  assert.deepEqual(got.rows, rows)
  assert(
    got.sourcePages.every((page) => isFilePart(page.bytes)),
    'a page was read before anybody looked at it',
  )
  assert.deepEqual(
    got.sourcePages.map((page) => page.id),
    [1, 2],
  )
  assert.deepEqual(bytesOf(file, got.sourcePages[1]!.bytes), filled(60_000, 2))
  assert.deepEqual(bytesOf(file, got.sourcePages[0]!.bytes), filled(50_000, 1))
  const copy = file.copyOut(got.images.data[0] as FilePart)
  assert.deepEqual(new Uint8Array(readFileSync(copy)), filled(300_000, 3))
  discardPartsFile(copy)
  assert(!existsSync(copy))
  if (process.platform !== 'win32') assert(!existsSync(name), 'the file still has a name, so a killed app would leave it behind')
  assert.throws(() => file.read({ at: 10_000_000, size: 10 }), /cut short/)
}
console.log('delivery file: PASS')
