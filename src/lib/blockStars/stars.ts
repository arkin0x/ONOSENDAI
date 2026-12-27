/**
 * stars.ts - block stars (owner, 2026-12-27): the void never looks empty. The
 * Bitcoin blocks nearest you, as the stops of HYPERSPACE (DECK-0001 v3: a
 * port in ideaspace at its merkle root, or a landfall on Earth's surface at
 * the point its block hash picks), are drawn as tiny points of light on a far
 * sky, each in its true direction from you but never at its true distance.
 * The sky holds the nearest PORT_STARS ports and the nearest LANDFALL_STARS
 * landfalls, each by real distance, so above Earth its landfalls shine as the
 * ports do (owner: "landfalls would appear the same way in the sky if earth
 * is near you") while the ports still fill the rest of the sky. The
 * landfalls are thinned to LANDFALL_DENSITY per steradian of the patch they
 * cover, so close to Earth they are many separate points and from farther
 * off only a few, never one bright ball; where none would be left ports take
 * their place. As you travel they
 * shift as the real stops would; you never reach them.
 *
 * The stops come from the line the app already holds and keeps on the device
 * (lib/hyperspace/anchors.ts: the header blobs, kind 321 anchors for the
 * tail, the IndexedDB snapshot). Nothing here fetches, signs or sends.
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

/** How many stars at most when kinds are not told apart (starField): the nearest this many stops. */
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
export function coordsToXyz(coords: Uint8Array, count: number, stride: number = COORD_BYTES): Float64Array {
  const out = new Float64Array(count * 3)
  coordsInto(coords, count, stride, out, null, null)
  return out
}

/**
 * How many leading bytes of a coordinate coordsToXyz reads: the top 53 bits
 * of each axis sit in bits 97 to 255, bytes 0 to 19. The handover sends only
 * these (HEAD_BYTES a stop, not 32), so the copy is smaller.
 */
export const HEAD_BYTES = 20

/**
 * The places of `count` coordinates `stride` bytes apart (each at least
 * HEAD_BYTES long), written to `out` at slot `slot[r]` of row r when given,
 * else at row r; with `keep`, only the rows it says are written.
 */
function coordsInto(coords: Uint8Array, count: number, stride: number, out: Float64Array, slot: Uint32Array | null, keep: ((r: number) => boolean) | null): void {
  // The 53 axis bits from the top, then scaled by the bits left out.
  const low = AXIS_BITS - 53
  const scale = 2 ** low
  for (let r = 0; r < count; r++) {
    if (keep && !keep(r)) continue
    const o = r * stride
    let x = 0, y = 0, z = 0
    for (let i = AXIS_BITS - 1; i >= low; i--) {
      const zb = 1 + 3 * i, yb = zb + 1, xb = zb + 2
      x = x * 2 + ((coords[o + 31 - (xb >> 3)] >> (xb & 7)) & 1)
      y = y * 2 + ((coords[o + 31 - (yb >> 3)] >> (yb & 7)) & 1)
      z = z * 2 + ((coords[o + 31 - (zb >> 3)] >> (zb & 7)) & 1)
    }
    const at = (slot ? slot[r] : r) * 3
    out[at] = x * scale
    out[at + 1] = y * scale
    out[at + 2] = z * scale
  }
}

/**
 * The `k` stops nearest `at` by straight-line distance, nearest first, ties
 * to the lower row: their rows and squared distances. One pass over every
 * stop and a partial sort, in a worker (about 20 ms on a computer for the
 * whole line of 2026, some 975,000 stops).
 */
let scratchD2 = new Float64Array(0)
let scratchIdx = new Uint32Array(0)

export function nearestRows(xyz: Float64Array, at: readonly [number, number, number], k: number): { rows: Uint32Array; d2: Float64Array } {
  const n = xyz.length / 3
  const take = Math.max(0, Math.min(k, n))
  // Scratch kept between picks (grown when the line is longer), so a pick makes no large arrays to throw away.
  if (scratchD2.length < n) { scratchD2 = new Float64Array(n); scratchIdx = new Uint32Array(n) }
  const d2 = scratchD2
  for (let i = 0; i < n; i++) {
    const dx = xyz[i * 3] - at[0], dy = xyz[i * 3 + 1] - at[1], dz = xyz[i * 3 + 2] - at[2]
    d2[i] = dx * dx + dy * dy + dz * dz
  }
  const idx = scratchIdx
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
  /** Its colour, white or leaning amber, blue, rose or teal, 0..1 channels. */
  tint: [number, number, number]
}

/** The smallest and largest star, in CSS pixels before the device's pixel ratio. */
export const STAR_SIZE_MIN = 1.0
export const STAR_SIZE_MAX = 2.9
/** The share of stars that stay near white; the rest show their hue at a glance. */
export const STAR_WHITE_SHARE = 0.55
/** The hues a star leans toward, as multipliers of white. */
export const STAR_HUES = {
  amber: [1, 0.7, 0.35] as const,
  blue: [0.42, 0.6, 1] as const,
  rose: [1, 0.5, 0.7] as const,
  teal: [0.35, 0.95, 0.85] as const,
}

/** A star's look from its look bytes at `o` in `look` (lookBytesOf: the merkle root's last six bytes, last first). */
export function starLook(look: Uint8Array, o = 0): StarLook {
  const b = (i: number): number => look[o + i] / 255
  // Squared, so most stars are small and a few are larger, as in a real sky.
  const s = b(0)
  const size = STAR_SIZE_MIN + (STAR_SIZE_MAX - STAR_SIZE_MIN) * s * s
  const rate = 0.5 + 1.5 * b(1)
  const phase = 2 * Math.PI * b(2)
  const depth = 0.08 + 0.22 * b(3)
  // The hue family by the fifth byte: mostly amber or blue, a few rose or teal.
  const hue = b(4)
  const toward = hue < 0.38 ? STAR_HUES.amber : hue < 0.76 ? STAR_HUES.blue : hue < 0.88 ? STAR_HUES.rose : STAR_HUES.teal
  // How far from white by the sixth byte: just over half the stars stay near white, the rest show their hue plainly.
  const k = b(5)
  const amount = k < STAR_WHITE_SHARE ? 0.12 * (k / STAR_WHITE_SHARE) : 0.6 + 0.35 * ((k - STAR_WHITE_SHARE) / (1 - STAR_WHITE_SHARE))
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
  /**
   * The distance whose share (REPICK_SHARE) moved picks again: the nearer of
   * the two groups' farthest stars, so the landfalls are picked again as you
   * cross Earth's neighbourhood even though the ports are far beyond.
   */
  reach: number
  /** Each star's offset from `at` over `far` (so every length is at most 1), x, y, z. */
  places: Float32Array
  /** Each star's size, rate, phase, depth. */
  looks: Float32Array
  /** Each star's tint, r, g, b. */
  tints: Float32Array
  /** Where each star stands in its own group at the pick, 0 its nearest to 1 its farthest: what dims, shrinks and fades it. */
  depths: Float32Array
  /** The heights of the blocks drawn, nearest first. */
  heights: Uint32Array
}

/** One group of stars as picked: its rows in the line and their squared distances, nearest first. */
export interface Group { rows: Uint32Array; d2: Float64Array }

/** Where a group's rows point: the places, look bytes and heights of one set of stops. */
interface Columns { xyz: Float64Array; looks: Uint8Array; heights: Uint32Array }

/** The field from picked groups, nearest first over all of them. */
function fieldOf(at: readonly [number, number, number], groups: Array<Group & { of: Columns }>): StarField {
  const all: Array<{ row: number; d2: number; depth: number; of: Columns; h: number }> = []
  let reach = Infinity
  for (const g of groups) {
    const n = g.rows.length
    if (n === 0) continue
    const lo = Math.sqrt(g.d2[0]), hi = Math.sqrt(g.d2[n - 1]), span = hi - lo
    reach = Math.min(reach, hi)
    for (let i = 0; i < n; i++) all.push({ row: g.rows[i], d2: g.d2[i], depth: span > 0 ? (Math.sqrt(g.d2[i]) - lo) / span : 0, of: g.of, h: g.of.heights[g.rows[i]] })
  }
  all.sort((a, b) => a.d2 - b.d2 || a.h - b.h)
  const count = all.length
  const far = count > 0 ? Math.sqrt(all[count - 1].d2) : 1
  const near = count > 0 ? Math.sqrt(all[0].d2) : 1
  const places = new Float32Array(count * 3), looks = new Float32Array(count * 4), tints = new Float32Array(count * 3), depths = new Float32Array(count), hs = new Uint32Array(count)
  const unit = far > 0 ? far : 1
  for (let i = 0; i < count; i++) {
    const r = all[i].row, of = all[i].of
    for (let a = 0; a < 3; a++) places[i * 3 + a] = (of.xyz[r * 3 + a] - at[a]) / unit
    const look = starLook(of.looks, r * LOOK_BYTES)
    looks.set([look.size, look.rate, look.phase, look.depth], i * 4)
    tints.set(look.tint, i * 3)
    depths[i] = all[i].depth
    hs[i] = all[i].h
  }
  return { count, at: [at[0], at[1], at[2]], far, near, reach: Number.isFinite(reach) ? reach : far, places, looks, tints, depths, heights: hs }
}

/** The star field round `at`: the `k` nearest stops of any kind, placed and with their looks. */
export function starField(xyz: Float64Array, lookBytes: Uint8Array, heights: Uint32Array, at: readonly [number, number, number], k: number = STAR_COUNT): StarField {
  return fieldOf(at, [{ ...nearestRows(xyz, at, k), of: { xyz, looks: lookBytes, heights } }])
}

/** How many of the stars are ports, and how many landfalls (coordinator, 2026-12-27): so above Earth its landfalls shine and the rest of the sky still has its ports. */
export const PORT_STARS = 1500
export const LANDFALL_STARS = 500

/**
 * The line split by kind, once per handover: each kind's places, look bytes
 * and heights, and nothing else kept (no whole-line copy beside them).
 */
export interface SplitLine { ports: Columns; falls: Columns }

/** Splits a line already placed (`xyz`) by kind: `kinds` one byte a row, bit 1 set for a port (lib/hyperspace/compactIndex.ts kinds). */
export function splitLine(xyz: Float64Array, kinds: Uint8Array, looks: Uint8Array = new Uint8Array(kinds.length * LOOK_BYTES), heights: Uint32Array = new Uint32Array(kinds.length)): SplitLine {
  const { ports, falls, slot } = splitShape(kinds)
  for (let i = 0; i < kinds.length; i++) (kinds[i] & 1 ? ports : falls).xyz.set(xyz.subarray(i * 3, i * 3 + 3), slot[i] * 3)
  fillLooksHeights(kinds, slot, looks, heights, ports, falls)
  return { ports, falls }
}

/**
 * Splits the line straight from its coordinates (`stride` bytes a stop, at
 * least HEAD_BYTES), so no whole-line places are ever made: what the worker
 * keeps is each kind's columns alone.
 */
export function splitCoords(coords: Uint8Array, stride: number, kinds: Uint8Array, looks: Uint8Array, heights: Uint32Array): SplitLine {
  const { ports, falls, slot } = splitShape(kinds)
  coordsInto(coords, kinds.length, stride, ports.xyz, slot, (r) => (kinds[r] & 1) === 1)
  coordsInto(coords, kinds.length, stride, falls.xyz, slot, (r) => (kinds[r] & 1) === 0)
  fillLooksHeights(kinds, slot, looks, heights, ports, falls)
  return { ports, falls }
}

function splitShape(kinds: Uint8Array): { ports: Columns; falls: Columns; slot: Uint32Array } {
  const n = kinds.length
  const slot = new Uint32Array(n)
  let p = 0, f = 0
  for (let i = 0; i < n; i++) slot[i] = kinds[i] & 1 ? p++ : f++
  const cols = (m: number): Columns => ({ xyz: new Float64Array(m * 3), looks: new Uint8Array(m * LOOK_BYTES), heights: new Uint32Array(m) })
  return { ports: cols(p), falls: cols(f), slot }
}

function fillLooksHeights(kinds: Uint8Array, slot: Uint32Array, looks: Uint8Array, heights: Uint32Array, ports: Columns, falls: Columns): void {
  for (let i = 0; i < kinds.length; i++) {
    const c = kinds[i] & 1 ? ports : falls, j = slot[i]
    c.looks.set(looks.subarray(i * LOOK_BYTES, (i + 1) * LOOK_BYTES), j * LOOK_BYTES)
    c.heights[j] = heights[i]
  }
}

/** How many stops a split line holds. */
export function splitCount(line: SplitLine): number {
  return line.ports.heights.length + line.falls.heights.length
}

/**
 * The landfalls are drawn only while they spread over at least this much of
 * the sky (radians from their middle to the farthest of them; a pixel of a
 * phone's view is about 0.001): from farther off, Earth and all its
 * landfalls are one point, and their slots go to ports.
 */
export const LANDFALL_MIN_SPREAD = 0.004

/** How far the stars of a group spread over the sky as seen from `at`: the largest angle, in radians, between their mean direction and any one of them. */
export function skySpread(xyz: Float64Array, rows: Uint32Array, at: readonly [number, number, number]): number {
  const n = rows.length
  if (n < 2) return 0
  const dirs = new Float64Array(n * 3)
  const mean = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const r = rows[i]
    const x = xyz[r * 3] - at[0], y = xyz[r * 3 + 1] - at[1], z = xyz[r * 3 + 2] - at[2]
    const m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z))
    if (!(m > 0)) continue
    const d = Math.hypot(x / m, y / m, z / m)
    dirs.set([x / m / d, y / m / d, z / m / d], i * 3)
    mean[0] += x / m / d; mean[1] += y / m / d; mean[2] += z / m / d
  }
  const ml = Math.hypot(mean[0], mean[1], mean[2])
  // Spread over more than half the sky: as wide as it gets.
  if (!(ml > 1e-9)) return Math.PI
  let widest = 0
  for (let i = 0; i < n; i++) {
    const c = (dirs[i * 3] * mean[0] + dirs[i * 3 + 1] * mean[1] + dirs[i * 3 + 2] * mean[2]) / ml
    widest = Math.max(widest, Math.acos(Math.min(1, Math.max(-1, c))))
  }
  return widest
}

/**
 * The star field round `at`: the `ports` nearest ports and the `landfalls`
 * nearest landfalls, each by real distance, as one set nearest first. Where
 * the landfalls would all fall within a pixel or two (LANDFALL_MIN_SPREAD),
 * none is drawn and the nearest `ports + landfalls` ports are instead.
 */
export function splitStarField(line: SplitLine, at: readonly [number, number, number], ports: number = PORT_STARS, landfalls: number = LANDFALL_STARS): StarField {
  const falls = thinLandfalls(nearestRows(line.falls.xyz, at, landfalls), line.falls.xyz, line.falls.heights, at)
  const portGroup = { ...nearestRows(line.ports.xyz, at, ports + landfalls - falls.rows.length), of: line.ports }
  if (falls.rows.length === 0) return fieldOf(at, [portGroup])
  return fieldOf(at, [portGroup, { ...falls, of: line.falls }])
}

/**
 * The most landfall stars drawn per steradian of sky (about four times the
 * ports' own density over the whole sky). Close to Earth its nearest
 * landfalls spread over a wide patch and every one is drawn; from farther
 * off they crowd into a small patch, and only this many per steradian of it
 * are kept, so a fully synced line never piles them into one bright ball.
 */
export const LANDFALL_DENSITY = 400

/** A stable number in [0, 1) for a block, from its height: which landfalls stay when they are thinned. */
export function keepRank(height: number): number {
  return (Math.imul(height >>> 0, 2654435761) >>> 0) / 2 ** 32
}

/**
 * The nearest landfalls, thinned to at most LANDFALL_DENSITY per steradian
 * of the patch of sky they cover; the same blocks stay as you move (keepRank).
 * None when even one would be too many there (then their slots go to ports),
 * or when they all sit within LANDFALL_MIN_SPREAD. A lone landfall is kept.
 */
export function thinLandfalls(g: Group, xyz: Float64Array, heights: Uint32Array, at: readonly [number, number, number]): Group {
  const n = g.rows.length
  if (n <= 1) return g
  const spread = skySpread(xyz, g.rows, at)
  if (spread < LANDFALL_MIN_SPREAD) return { rows: new Uint32Array(0), d2: new Float64Array(0) }
  const solid = 2 * Math.PI * (1 - Math.cos(Math.min(spread, Math.PI)))
  const share = (LANDFALL_DENSITY * solid) / n
  if (share >= 1) return g
  if (share * n < 1) return { rows: new Uint32Array(0), d2: new Float64Array(0) }
  const rows: number[] = [], d2: number[] = []
  for (let i = 0; i < n; i++) if (keepRank(heights[g.rows[i]]) < share) { rows.push(g.rows[i]); d2.push(g.d2[i]) }
  return { rows: Uint32Array.from(rows), d2: Float64Array.from(d2) }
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
  // Scaled by the largest part first, as the shader does: a landfall near Earth can be 2^-34 of the farthest port.
  const x = place[0] - shift[0], y = place[1] - shift[1], z = place[2] - shift[2]
  const m = Math.max(Math.abs(x), Math.abs(y), Math.abs(z))
  if (!(m > 1e-30)) return null
  const d = Math.hypot(x / m, y / m, z / m)
  return [x / m / d, y / m / d, z / m / d]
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

/** The largest shift handed to the shader, either way on each axis: far inside a float32, so the shader never sees an infinity. */
export const SHIFT_LIMIT = 1e30

/**
 * The shift as the shader gets it: shiftOf, with anything that is not a
 * finite number read as no shift and every part held within SHIFT_LIMIT.
 */
export function safeShift(field: Pick<StarField, 'at' | 'far'>, now: readonly [number, number, number]): [number, number, number] {
  const s = shiftOf(field, now)
  return s.map((v) => (Number.isFinite(v) ? Math.max(-SHIFT_LIMIT, Math.min(SHIFT_LIMIT, v)) : 0)) as [number, number, number]
}

/** The twinkle clock as the shader gets it: seconds, wrapped each hour so a long visit keeps the twinkle smooth. */
export function twinkleTime(seconds: number): number {
  return Number.isFinite(seconds) && seconds > 0 ? seconds % 3600 : 0
}

const clampTo = (v: number, lo: number, hi: number): number => (v >= lo ? (v <= hi ? v : hi) : lo)

/**
 * Makes a field safe to draw, in place: a star with any part that is not a
 * finite number is hidden (no light at all), and every look, hue and depth is
 * held to its range. A bad star then never reaches the graphics card as a
 * NaN pixel that the bloom spreads into a black square.
 */
export function saneField(f: StarField): StarField {
  for (let i = 0; i < f.count; i++) {
    const p = i * 3, l = i * 4
    const ok = Number.isFinite(f.places[p]) && Number.isFinite(f.places[p + 1]) && Number.isFinite(f.places[p + 2]) &&
      Number.isFinite(f.looks[l]) && Number.isFinite(f.looks[l + 1]) && Number.isFinite(f.looks[l + 2]) && Number.isFinite(f.looks[l + 3]) &&
      Number.isFinite(f.tints[p]) && Number.isFinite(f.tints[p + 1]) && Number.isFinite(f.tints[p + 2]) && Number.isFinite(f.depths[i])
    if (!ok) {
      f.places.fill(0, p, p + 3); f.looks.fill(0, l, l + 4); f.tints.fill(0, p, p + 3)
      // The far edge of its group: faded out entirely.
      f.depths[i] = 1
      continue
    }
    for (let c = 0; c < 3; c++) f.places[p + c] = clampTo(f.places[p + c], -4, 4)
    f.looks[l] = clampTo(f.looks[l], STAR_SIZE_MIN, STAR_SIZE_MAX)
    f.looks[l + 1] = clampTo(f.looks[l + 1], 0, 4)
    f.looks[l + 2] = clampTo(f.looks[l + 2], 0, 2 * Math.PI)
    f.looks[l + 3] = clampTo(f.looks[l + 3], 0, 0.5)
    for (let c = 0; c < 3; c++) f.tints[p + c] = clampTo(f.tints[p + c], 0, 1)
    f.depths[i] = clampTo(f.depths[i], 0, 1)
  }
  return f
}

/** The largest point the shader draws, in device pixels. */
export const STAR_POINT_MAX = 16

/**
 * One star as the vertex shader works it out (scene/BlockStars.tsx: keep the
 * two in step), for the tests: its direction, its point size in device pixels
 * and how much light it gives. Every number out is finite whatever goes in;
 * a star that cannot be placed gives no light.
 */
export function starVertex(place: readonly number[], look: readonly number[], depth: number, shift: readonly number[], time: number, px: number): { dir: [number, number, number]; size: number; alpha: number } {
  const rel = [place[0] - shift[0], place[1] - shift[1], place[2] - shift[2]]
  const m = Math.max(Math.abs(rel[0]), Math.abs(rel[1]), Math.abs(rel[2]))
  const placed = m > 1e-30 && m < 1e34
  let dir: [number, number, number] = [0, 0, 1]
  if (placed) {
    const v = [rel[0] / m, rel[1] / m, rel[2] / m]
    const d = Math.hypot(v[0], v[1], v[2])
    dir = [v[0] / d, v[1] / d, v[2] / d]
  }
  const t = clampTo(Number.isNaN(depth) ? 1 : depth, 0, 1)
  const smooth = (e0: number, e1: number, x: number): number => { const k = clampTo((x - e0) / (e1 - e0), 0, 1); return k * k * (3 - 2 * k) }
  const edge = 1 - smooth(0.85, 1, t)
  const size = clampTo(Number.isNaN(look[0]) ? 0 : look[0], 0, STAR_SIZE_MAX)
  const rate = clampTo(Number.isNaN(look[1]) ? 0 : look[1], 0, 4)
  const phase = clampTo(Number.isNaN(look[2]) ? 0 : look[2], 0, 2 * Math.PI)
  const dim = clampTo(Number.isNaN(look[3]) ? 0 : look[3], 0, 0.5)
  const tw = 1 - dim * (0.5 + 0.5 * Math.sin(twinkleTime(time) * rate + phase))
  const alpha = placed ? clampTo((1 + (0.4 - 1) * Math.sqrt(t)) * edge * tw, 0, 1) : 0
  const ratio = clampTo(Number.isNaN(px) ? 1 : px, 0.5, 4)
  const pointSize = clampTo(size * (1.15 + (0.85 - 1.15) * t) * ratio, 1, STAR_POINT_MAX)
  return { dir, size: pointSize, alpha }
}

/** The pick bookkeeping on the page's side (scene/BlockStars.tsx). */
export interface PickState { busy: boolean; at: [number, number, number] | null; failedAt: [number, number, number] | null }

/**
 * Whether to ask the worker for a pick now: never while one is out; after a
 * failed pick, again only once you have moved from where it failed (so a
 * pick that keeps failing is tried once per move, not every frame); else
 * when needsRepick says so.
 */
export function wantsPick(s: PickState, reach: number, now: readonly [number, number, number]): boolean {
  if (s.busy) return false
  if (s.failedAt && s.failedAt[0] === now[0] && s.failedAt[1] === now[1] && s.failedAt[2] === now[2]) return false
  return needsRepick(s.at, reach, now)
}

/** What the page's side keeps of the app's stop line, only what is handed over. */
export interface LineSource { coords: Uint8Array; merkles: Uint8Array; heights: Uint32Array; kinds: Uint8Array }

/** Stops copied per slice of the handover: about a millisecond on a computer, a few on a phone. */
export const HANDOVER_ROWS = 25000

/**
 * The line copied for the worker a slice at a time, so a load or an update of
 * nearly a million stops never holds a frame: step() copies up to `rows`
 * more and says whether it is done. The arrays are read from the source as
 * it was when the copy began; rows already there never change, and a line
 * that has grown since is copied again later.
 */
export class LineCopy {
  readonly count: number
  readonly coords: Uint8Array
  readonly looks: Uint8Array
  readonly heights: Uint32Array
  readonly kinds: Uint8Array
  private row = 0
  private readonly src: LineSource

  constructor(src: LineSource, count: number) {
    this.src = { coords: src.coords, merkles: src.merkles, heights: src.heights, kinds: src.kinds }
    this.count = count
    // Only the leading bytes the places are read from (HEAD_BYTES of each 32).
    this.coords = new Uint8Array(count * HEAD_BYTES)
    this.looks = new Uint8Array(count * LOOK_BYTES)
    this.heights = new Uint32Array(count)
    this.kinds = new Uint8Array(count)
  }

  get done(): boolean { return this.row >= this.count }

  step(rows: number = HANDOVER_ROWS): boolean {
    const from = this.row, to = Math.min(this.count, from + Math.max(1, rows))
    // A plain byte loop: no view or call per row, so a slice stays well inside a frame.
    const sc = this.src.coords, dc = this.coords
    for (let r = from; r < to; r++) {
      const si = r * COORD_BYTES, di = r * HEAD_BYTES
      for (let j = 0; j < HEAD_BYTES; j++) dc[di + j] = sc[si + j]
    }
    this.heights.set(this.src.heights.subarray(from, to), from)
    this.kinds.set(this.src.kinds.subarray(from, to), from)
    const merkles = this.src.merkles
    for (let r = from; r < to; r++) {
      const o = r * 32 + 31, l = r * LOOK_BYTES
      for (let i = 0; i < LOOK_BYTES; i++) this.looks[l + i] = merkles[o - i]
    }
    this.row = to
    return this.done
  }
}
