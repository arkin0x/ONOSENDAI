/**
 * pngUrl.ts - a small picture as a PNG data URL, written byte by byte: no canvas, so nothing waits for the graphics card.
 * Not compressed, so it is for small ones (the blocks' 16 by 16 tiles, lib/terrain/tiles.ts: about a kilobyte each).
 */

import { zlibSync } from 'fflate'

function crc32(b: Uint8Array): number {
  let c = ~0
  for (const byte of b) { c ^= byte; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1 }
  return ~c >>> 0
}

/** One PNG chunk: its length, its name, its bytes and their checksum. */
function chunk(name: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12), at = new DataView(out.buffer)
  at.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = name.charCodeAt(i)
  out.set(data, 8)
  at.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** `rgb`: three bytes a pixel, row by row from the top. */
export function pngUrl(width: number, height: number, rgb: ArrayLike<number>): string {
  const head = new Uint8Array(13), at = new DataView(head.buffer)
  at.setUint32(0, width)
  at.setUint32(4, height)
  head.set([8, 2], 8) // eight bits a channel, red, green and blue
  // Each row starts with a byte that says how it is filtered: 0, not at all.
  const rows = new Uint8Array(height * (width * 3 + 1))
  for (let y = 0; y < height; y++) for (let x = 0; x < width * 3; x++) rows[y * (width * 3 + 1) + 1 + x] = rgb[y * width * 3 + x]
  let file = '\x89PNG\r\n\x1a\n'
  for (const c of [chunk('IHDR', head), chunk('IDAT', zlibSync(rows, { level: 0 })), chunk('IEND', new Uint8Array(0))]) file += String.fromCharCode(...c)
  return `data:image/png;base64,${btoa(file)}`
}
