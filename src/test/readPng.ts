/** The pixels of a plain PNG data URL (eight bits a channel, RGB, unfiltered rows: lib/pngUrl.ts), its checksums checked. */
import { unzlibSync } from 'fflate'

const crc = (b: Uint8Array): number => {
  let c = ~0
  for (const byte of b) { c ^= byte; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1 }
  return ~c >>> 0
}

export function readPng(url: string): { width: number; height: number; rgb: Uint8Array } {
  const [kind, body] = url.split(',')
  if (kind !== 'data:image/png;base64') throw new Error(`not a PNG: ${url.slice(0, 40)}`)
  const file = Uint8Array.from(atob(body), (c) => c.charCodeAt(0)), at = new DataView(file.buffer)
  if ([137, 80, 78, 71, 13, 10, 26, 10].some((b, i) => file[i] !== b)) throw new Error('no PNG signature')
  let width = 0, height = 0, rows = new Uint8Array(0)
  for (let o = 8; o < file.length;) {
    const n = at.getUint32(o), name = String.fromCharCode(...file.subarray(o + 4, o + 8)), data = file.subarray(o + 8, o + 8 + n)
    if (at.getUint32(o + 8 + n) !== crc(file.subarray(o + 4, o + 8 + n))) throw new Error(`${name}: wrong checksum`)
    if (name === 'IHDR') { width = at.getUint32(o + 8); height = at.getUint32(o + 12); if (data[8] !== 8 || data[9] !== 2) throw new Error('not RGB') }
    if (name === 'IDAT') rows = unzlibSync(data)
    o += n + 12
  }
  const rgb = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    if (rows[y * (width * 3 + 1)] !== 0) throw new Error('a filtered row')
    rgb.set(rows.subarray(y * (width * 3 + 1) + 1, (y + 1) * (width * 3 + 1)), y * width * 3)
  }
  return { width, height, rgb }
}
