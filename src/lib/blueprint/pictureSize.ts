/**
 * pictureSize.ts - how large a blueprint's picture is, read from its own first bytes (PNG, JPEG and WebP, the three a
 * record may hold, DECK-0010 §5.3) without drawing it. A prize's pictures are about 256 pixels a side
 * (prizeViews.ts); up to PICTURE_MOST a side they are shown, and any other reads as absent (format.ts readRecord), the
 * same for every place that shows one.
 */

/** The most pixels a side a blueprint's picture is shown at. */
export const PICTURE_MOST = 1024

const u16 = (b: Uint8Array, at: number): number => (b[at] << 8) | b[at + 1]
const u32 = (b: Uint8Array, at: number): number => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0
const le24 = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)
const le32 = (b: Uint8Array, at: number): number => (le24(b, at) | (b[at + 3] << 24)) >>> 0
const word = (b: Uint8Array, at: number): string => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3])

/** Width and height, the larger of every part's, or null when they cannot be read. */
type Sides = [number, number] | null
const larger = (a: Sides, w: number, h: number): Sides => (a ? [Math.max(a[0], w), Math.max(a[1], h)] : [w, h])

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
/** A PNG: its first chunk (IHDR), and each frame's own (fcTL) where it moves. */
function pngSides(b: Uint8Array): Sides {
  if (b.length < 33 || u32(b, 8) !== 13 || word(b, 12) !== 'IHDR') return null
  let out: Sides = [u32(b, 16), u32(b, 20)]
  for (let at = 33; at + 12 <= b.length;) {
    const len = u32(b, at), kind = word(b, at + 4)
    if (kind === 'IEND') break
    if (at + 12 + len > b.length) break
    if (kind === 'IHDR') return null
    if (kind === 'fcTL') { if (len < 26) return null; out = larger(out, u32(b, at + 12), u32(b, at + 16)) }
    at += 12 + len
  }
  return out
}

/** A JPEG: its frame header, the only one it has, past the parts around it, each stepped over whole (a small picture inside one is not it). */
function jpegSides(b: Uint8Array): Sides {
  let out: Sides = null
  for (let at = 2; at + 4 <= b.length;) {
    if (b[at] !== 0xff) return null
    if (b[at + 1] === 0xff) { at++; continue }
    const mark = b[at + 1], len = u16(b, at + 2)
    if (mark === 0xd9) break
    // A mark with no length has no place here, and the two that would say a height again (DC) or another frame's (DE) none either.
    if (mark < 0xc0 || (mark >= 0xd0 && mark <= 0xd8) || mark === 0xdc || mark === 0xde || len < 2) return null
    // A frame header: C0 to CF, but for the tables and the reserved one among them.
    if (mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc) {
      if (out || len < 8 || at + 9 > b.length) return null
      out = [u16(b, at + 7), u16(b, at + 5)]
    }
    at += 2 + len
    // A scan: its data follows it, up to the next mark that is neither a stuffed byte's nor a restart's.
    if (mark === 0xda) {
      if (!out) return null
      while (at + 1 < b.length && !(b[at] === 0xff && b[at + 1] !== 0 && !(b[at + 1] >= 0xd0 && b[at + 1] <= 0xd7))) at++
    }
  }
  return out
}

/** A WebP: its canvas, every picture in it and every frame where it moves. */
function webpSides(b: Uint8Array, from = 12, to = b.length >= 12 ? 8 + le32(b, 4) : 0): Sides {
  if (to > b.length) return null
  let out: Sides = null, drawn = false
  for (let at = from; at + 8 <= to;) {
    const kind = word(b, at), len = le32(b, at + 4), p = at + 8
    if (p + len > to) return null
    if (kind === 'VP8X') {
      if (len < 10) return null
      out = larger(out, le24(b, p + 4) + 1, le24(b, p + 7) + 1)
    } else if (kind === 'ANMF') {
      if (len < 16) return null
      const inner = webpSides(b, p + 16, p + len)
      if (!inner) return null
      out = larger(larger(out, le24(b, p + 6) + 1, le24(b, p + 9) + 1), inner[0], inner[1])
      drawn = true
    } else if (kind === 'VP8 ') {
      if (len < 10 || b[p + 3] !== 0x9d || b[p + 4] !== 0x01 || b[p + 5] !== 0x2a) return null
      out = larger(out, (b[p + 6] | (b[p + 7] << 8)) & 0x3fff, (b[p + 8] | (b[p + 9] << 8)) & 0x3fff)
      drawn = true
    } else if (kind === 'VP8L') {
      if (len < 5 || b[p] !== 0x2f) return null
      const bits = le32(b, p + 1)
      out = larger(out, (bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
      drawn = true
    }
    at = p + len + (len & 1)
  }
  return drawn ? out : null
}

/** A picture's width and height by its own bytes, whatever its address calls it; null when they cannot be read. */
export function pictureSides(b: Uint8Array): Sides {
  if (b.length < 12) return null
  const s = PNG.every((x, i) => b[i] === x) ? pngSides(b)
    : b[0] === 0xff && b[1] === 0xd8 ? jpegSides(b)
    : word(b, 0) === 'RIFF' && word(b, 8) === 'WEBP' ? webpSides(b)
    : null
  return s && s[0] > 0 && s[1] > 0 ? s : null
}

/** Whether a blueprint's picture (a data URL) is one to show: at most PICTURE_MOST a side, by its own bytes. */
export function pictureFits(uri: string): boolean {
  try {
    const raw = atob(uri.slice(uri.indexOf(',') + 1)), b = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i)
    const s = pictureSides(b)
    return !!s && s[0] <= PICTURE_MOST && s[1] <= PICTURE_MOST
  } catch { return false }
}
