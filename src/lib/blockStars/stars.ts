/**
 * stars.ts - block stars (owner, 2026-12-27): the void never looks empty. The
 * Bitcoin blocks nearest you that are ports (DECK-0001 v3: a block whose
 * merkle root's plane bit is 1, standing in ideaspace at its merkle root, the
 * stops of HYPERSPACE) are drawn as tiny points of light on a far sky, each in
 * its true direction from you but never at its true distance. As you travel
 * they shift as the real ports would; you never reach them.
 *
 * The ports come from the stop line the app already holds and keeps on the
 * device (lib/hyperspace/anchors.ts: the header blobs, kind 321 anchors for
 * the tail, the IndexedDB snapshot). Nothing here fetches, signs or sends.
 *
 * Owner, on the look: "twinkling little points of light. the size, twinkle,
 * and slight coloration could be derived from the block's merkle root or block
 * hash." Every stop the line holds has its merkle root, so each star's look
 * is read from its root's last six bytes (starLook): the same block is the
 * same star for every player. Those bytes are a port's place to within a few
 * hundred thousand gibsons on each axis, nothing at the distance a star
 * stands, so two neighbouring stars do not share a look.
 *
 * Pure: no DOM, no three, no workers; workers/blockStars.worker.ts and
 * scene/BlockStars.tsx use it, and the tests hold it.
 */

/** How many stars at most: the nearest this many stops. */
export const STAR_COUNT = 2000

/**
 * Picked again once you have moved this share of the farthest star's
 * distance: the stars already drawn shift by themselves between picks (the
 * shader moves them), so a pick only changes which ports are drawn, at the
 * far edge, where they are faintest and fade out.
 */
export const REPICK_SHARE = 0.02

/** Bytes per coordinate. */
export const COORD_BYTES = 32
/** Bytes of a merkle root a star's look is read from: its last six, last first. */
export const LOOK_BYTES = 6

/** Each row's look bytes (the merkle root's last six, last first) from the line's merkle column (32 bytes a row, display order). */
export function lookBytesOf(merkles: Uint8Array, count: number): Uint8Array {
  const out = new Uint8Array(count * LOOK_BYTES)
  for (let r = 0; r < count; r++) for (let i = 0; i < LOOK_BYTES; i++) out[r * LOOK_BYTES + i] = merkles[r * 32 + 31 - i]
  return out
}

/** Axis bits of a cyberspace coordinate (DECK-0001: 85 per axis, interleaved, plane bit last). */
const AXIS_BITS = 85

/**
 * The x, y and z of each 32-byte stop coordinate (the line's coordinate
 * column: a port's merkle root, a landfall's point to within 2^34 gibsons) as
 * float64: exact to the top 53 bits of an 85-bit axis, about 2^32 gibsons,
 * nothing at the distance of the nearest stop (some 2^78 gibsons for ports,
 * 2^48 between landfalls on Earth's surface). The coordinate is big-endian;
 * bit 0 is the plane, bit 1 + 3i is z's bit i, 2 + 3i y's, 3 + 3i x's
 * (cyberspace-core coordToXyz).
 */
export function coordsToXyz(coords: Uint8Array, count: number): Float64Array {
  const out = new Float64Array(count * 3)
  // The 53 axis bits from the top, then scaled by the bits left out.
  const low = AXIS_BITS - 53
  const scale = 2 ** low
  for (let r = 0; r < count; r++) {
    const o = r * COORD_BYTES
    let x = 0, y = 0, z = 0
    for (let i = AXIS_BITS - 1; i >= low; i--) {
      const zb = 1 + 3 * i, yb = zb + 1, xb = zb + 2
      x = x * 2 + ((coords[o + 31 - (xb >> 3)] >> (xb & 7)) & 1)
      y = y * 2 + ((coords[o + 31 - (yb >> 3)] >> (yb & 7)) & 1)
      z = z * 2 + ((coords[o + 31 - (zb >> 3)] >> (zb & 7)) & 1)
    }
    out[r * 3] = x * scale
    out[r * 3 + 1] = y * scale
    out[r * 3 + 2] = z * scale
  }
  return out
}

/**
 * The `k` stops nearest `at` by straight-line distance, nearest first, ties
 * to the lower row: their rows and squared distances. One pass over every
 * stop and a partial sort, in a worker (about 20 ms on a computer for the
 * whole line of 2026, some 975,000 stops).
 */
export function nearestRows(xyz: Float64Array, at: readonly [number, number, number], k: number): { rows: Uint32Array; d2: Float64Array } {
  const n = xyz.length / 3
  const take = Math.max(0, Math.min(k, n))
  const d2 = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const dx = xyz[i * 3] - at[0], dy = xyz[i * 3 + 1] - at[1], dz = xyz[i * 3 + 2] - at[2]
    d2[i] = dx * dx + dy * dy + dz * dz
  }
  const idx = new Uint32Array(n)
  for (let i = 0; i < n; i++) idx[i] = i
  const less = (a: number, b: number): boolean => d2[a] < d2[b] || (d2[a] === d2[b] && a < b)
  // Quickselect: the `take` nearest end up in idx[0..take), in any order.
  let lo = 0, hi = n - 1
  while (take > 0 && take < n && lo < hi) {
    const pivot = idx[(lo + hi) >> 1]
    let i = lo, j = hi
    while (i <= j) {
      while (less(idx[i], pivot)) i++
      while (less(pivot, idx[j])) j--
      if (i <= j) { const t = idx[i]; idx[i] = idx[j]; idx[j] = t; i++; j-- }
    }
    if (take - 1 <= j) hi = j
    else if (take - 1 >= i) lo = i
    else break
  }
  const rows = Array.from(idx.subarray(0, take)).sort((a, b) => (less(a, b) ? -1 : less(b, a) ? 1 : 0))
  const out = new Float64Array(take)
  for (let i = 0; i < take; i++) out[i] = d2[rows[i]]
  return { rows: Uint32Array.from(rows), d2: out }
}

/** One star's look, all from its block's merkle root. */
export interface StarLook {
  /** Size in CSS pixels, 0.9 to 2.1, most of them small. */
  size: number
  /** Twinkle speed, radians a second, 0.5 to 2.0. */
  rate: number
  /** Twinkle phase, radians. */
  phase: number
  /** How much the twinkle dims it at most, 0.08 to 0.3: gentle, never a strobe. */
  depth: number
  /** Its colour, near white with a faint hue, 0..1 channels. */
  tint: [number, number, number]
}

/** A star's look from its look bytes at `o` in `look` (lookBytesOf: the merkle root's last six bytes, last first). */
export function starLook(look: Uint8Array, o = 0): StarLook {
  const b = (i: number): number => look[o + i] / 255
  // Squared, so most stars are small and a few are larger, as in a real sky.
  const s = b(0)
  const size = 0.9 + 1.2 * s * s
  const rate = 0.5 + 1.5 * b(1)
  const phase = 2 * Math.PI * b(2)
  const depth = 0.08 + 0.22 * b(3)
  // A faint hue: from warm (orange) through white to cool (blue), how far from white by the sixth byte, at most a fifth.
  const hue = b(4), strength = 0.2 * b(5)
  const warm: [number, number, number] = [1, 0.78, 0.55], cool: [number, number, number] = [0.62, 0.76, 1]
  const toward = hue < 0.5 ? warm : cool
  const amount = strength * Math.abs(hue - 0.5) * 2
  const tint: [number, number, number] = [0, 1, 2].map((c) => 1 + (toward[c] - 1) * amount) as [number, number, number]
  return { size, rate, phase, depth, tint }
}

/** What the scene draws: each star's place, as seen from the pick's point, and its look. */
export interface StarField {
  /** How many stars. */
  count: number
  /** Where the pick was made, float64 gibsons. */
  at: [number, number, number]
  /** The farthest star's distance, gibsons: every place below is in this unit. */
  far: number
  /** The nearest star's distance, gibsons. */
  near: number
  /** Each star's offset from `at` over `far` (so every length is at most 1), x, y, z. */
  places: Float32Array
  /** Each star's size, rate, phase, depth. */
  looks: Float32Array
  /** Each star's tint, r, g, b. */
  tints: Float32Array
  /** The heights of the blocks drawn, nearest first. */
  heights: Uint32Array
}

/** The star field round `at`: the `k` nearest stops, placed and with their looks. */
export function starField(xyz: Float64Array, lookBytes: Uint8Array, heights: Uint32Array, at: readonly [number, number, number], k: number = STAR_COUNT): StarField {
  const { rows, d2 } = nearestRows(xyz, at, k)
  const count = rows.length
  const far = count > 0 ? Math.sqrt(d2[count - 1]) : 1
  const near = count > 0 ? Math.sqrt(d2[0]) : 1
  const places = new Float32Array(count * 3), looks = new Float32Array(count * 4), tints = new Float32Array(count * 3), hs = new Uint32Array(count)
  const unit = far > 0 ? far : 1
  for (let i = 0; i < count; i++) {
    const r = rows[i]
    for (let a = 0; a < 3; a++) places[i * 3 + a] = (xyz[r * 3 + a] - at[a]) / unit
    const look = starLook(lookBytes, r * LOOK_BYTES)
    looks.set([look.size, look.rate, look.phase, look.depth], i * 4)
    tints.set(look.tint, i * 3)
    hs[i] = heights[r]
  }
  return { count, at: [at[0], at[1], at[2]], far, near, places, looks, tints, heights: hs }
}

/** Whether you have moved far enough from the last pick (made at `at`, its farthest star `far` away) to pick again. */
export function needsRepick(at: readonly [number, number, number] | null, far: number, now: readonly [number, number, number], share: number = REPICK_SHARE): boolean {
  if (!at) return true
  const dx = now[0] - at[0], dy = now[1] - at[1], dz = now[2] - at[2]
  const limit = share * far
  return dx * dx + dy * dy + dz * dz > limit * limit
}

/**
 * Where a star is seen from `now`, as a direction (unit vector, cyberspace
 * axes): the shader's sum (scene/BlockStars.tsx), kept here so a test holds
 * it. `place` is the star's offset from the pick over `far`; the shift is how
 * far you have come since the pick, in the same unit. Null where the star is
 * where you are (never in practice).
 */
export function seenDirection(place: readonly [number, number, number], shift: readonly [number, number, number]): [number, number, number] | null {
  const x = place[0] - shift[0], y = place[1] - shift[1], z = place[2] - shift[2]
  const d = Math.hypot(x, y, z)
  if (!(d > 1e-9)) return null
  return [x / d, y / d, z / d]
}

/** The shift since the pick in the field's unit: (now - at) / far, worked out in float64 before it goes to the shader. */
export function shiftOf(field: Pick<StarField, 'at' | 'far'>, now: readonly [number, number, number]): [number, number, number] {
  const u = field.far > 0 ? field.far : 1
  return [(now[0] - field.at[0]) / u, (now[1] - field.at[1]) / u, (now[2] - field.at[2]) / u]
}

/** The axes of a view as the scene names them (lib/space.ts ViewAxes), only what is read here. */
export interface AxesLike { right: { axis: 'x' | 'y' | 'z'; dir: number }; up: { axis: 'x' | 'y' | 'z'; dir: number }; out: { axis: 'x' | 'y' | 'z'; dir: number } }

/**
 * The rotation from cyberspace axes to the scene's, row by row (nine numbers):
 * scene component i is the view's i-th axis (right, up, out) times its
 * direction, as the scene places everything (scene/TerrainLayer.tsx
 * originMatrix).
 */
export function axesRows(axes: AxesLike): number[] {
  const e = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  ;[axes.right, axes.up, axes.out].forEach((a, i) => {
    const c = a.axis === 'x' ? 0 : a.axis === 'y' ? 1 : 2
    e[i * 3 + c] = a.dir
  })
  return e
}
