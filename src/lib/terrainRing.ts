/**
 * terrainRing.ts: the terrain K of a cube of cells that moves with you and is never rebuilt.
 *
 * RING_SIZE cells a side, each kept at the slot its own coordinate gives it: its index along each cyberspace axis,
 * modulo RING_SIZE. A step moves the cube's middle by one, and the only slots that change hands are the ones the cube
 * left behind, which are exactly the ones it needs in front. So a cell keeps its slot, its value and its place in every
 * buffer for as long as it is inside, however far the cube has come, and a step costs one face of the cube.
 *
 * Two of these are kept (scene/FollowDots.tsx): the cube drawn round you, and the cube asked for, a little ahead.
 *
 * The coordinates are bigints and touched only when the middle moves, once per axis per step. Everything handed on to
 * the renderer is a small whole number (`base`, `half`), so no shader ever sees a coordinate far from its origin.
 */

import type { Plane } from 'cyberspace-core'
import { BLOCK_BITS, keyOfTexts, type RunSpec } from './terrainCache'
import { UNKNOWN } from './terrainUnknown'

/** Cells either side of the middle: the terrain volume's (hooks/useTerrainVolume.ts VOLUME_RADIUS; a test holds them equal). */
export const RING_RADIUS = 9
export const RING_SIZE = RING_RADIUS * 2 + 1

/** A cell whose K has not arrived. The same number as UNKNOWN, which is never kept here: outside the universe is K 0, no dot. */
export const WAITING = 255
/** "Known since" for a value there from the start: long enough ago that nothing is left to ease. In seconds. */
export const SETTLED = -1e6
/**
 * A value that lands this far out (cells) is taken as settled. The dot is still all but invisible there, so there is
 * nothing to ease from, and a cell met at the rim comes in already in its own colour.
 */
export const RIM_QUIET = 8.2

const AXIS_MAX = (1n << 85n) - 1n
const blockBits = Number(BLOCK_BITS)

/** `v` modulo `n`, never negative. */
export function wrap(v: bigint, n: number): number {
  const m = Number(v % BigInt(n))
  return m < 0 ? m + n : m
}

/** How far from the middle the cell in `slot` is, along one axis, when the middle cell is in slot `base`: -half..half. The vertex shader's sum (scene/FollowDots.tsx). */
export function ringOffset(slot: number, base: number, n: number = RING_SIZE): number {
  const half = (n - 1) / 2
  // The lowest cell's slot, then how many slots on from it this one is.
  const q = slot - ((base - half + n) % n)
  return (q < 0 ? q + n : q) - half
}

/** One axis of the cube, by slot: the block each cell is in, that block's text in a cache key, and whether it is outside the universe. */
interface RingAxis { block: bigint[]; text: string[]; outside: Uint8Array; fresh: Uint8Array; freshList: number[] }

const newAxis = (n: number): RingAxis => ({
  block: new Array<bigint>(n).fill(0n), text: new Array<string>(n).fill(''), outside: new Uint8Array(n), fresh: new Uint8Array(n), freshList: [],
})

export type RingMove = 'still' | 'moved' | 'refilled'

export class TerrainRing {
  readonly n = RING_SIZE
  readonly half = RING_RADIUS
  /** The middle cell's index along cyberspace x, y and z: its coordinate over the step. */
  readonly centre: [bigint, bigint, bigint] = [0n, 0n, 0n]
  /** The middle cell's slot on each axis. */
  readonly base: [number, number, number] = [0, 0, 0]
  scaleExp = -1
  plane: Plane = 0
  /** K by slot (x fastest, then y, then z), or WAITING. */
  readonly values = new Uint8Array(RING_SIZE ** 3).fill(WAITING)
  /** The cache key each waiting slot waits for, '' for a slot that does not. Cells of one block share one string. */
  readonly keys: string[] = new Array<string>(RING_SIZE ** 3).fill('')
  /** Slots waiting. */
  waiting = 0
  /**
   * What the renderer reads, two numbers a slot: K (or WAITING), and the second it became known. Written only where
   * something changed, `lo` up to `hi` since the last `clean`. Null for a cube that is not drawn.
   */
  readonly cells: Float32Array | null
  lo = Infinity
  hi = -1
  private readonly axes: [RingAxis, RingAxis, RingAxis] = [newAxis(RING_SIZE), newAxis(RING_SIZE), newAxis(RING_SIZE)]

  constructor(drawn = false) {
    this.cells = drawn ? new Float32Array(RING_SIZE ** 3 * 2) : null
  }

  /** The renderer has taken every change. */
  clean(): void { this.lo = Infinity; this.hi = -1 }

  /**
   * Put the middle at cell (x, y, z) of zoom `scaleExp` on `plane`, and read the K of the cells that came in: known
   * ones are settled at once, the rest wait. A step costs one face; a jump past the cube, a zoom or the other plane
   * reads all of it.
   */
  moveTo(x: bigint, y: bigint, z: bigint, scaleExp: number, plane: Plane, read: (key: string) => number | undefined): RingMove {
    const again = scaleExp !== this.scaleExp || plane !== this.plane
    const to = [x, y, z]
    if (!again && x === this.centre[0] && y === this.centre[1] && z === this.centre[2]) return 'still'
    const { n, half, axes } = this
    this.scaleExp = scaleExp
    this.plane = plane
    let all = again
    for (let a = 0; a < 3; a++) {
      const ax = axes[a]
      const gone = to[a] - this.centre[a]
      const whole = again || gone >= BigInt(n) || gone <= BigInt(-n)
      if (whole) all = true
      const d = whole ? n : Number(gone)
      ax.fresh.fill(0)
      ax.freshList.length = 0
      this.centre[a] = to[a]
      this.base[a] = wrap(to[a], n)
      // Cells that came in: the last |d| on the side it moved to.
      const first = d >= 0 ? half - d + 1 : -half
      const count = Math.abs(d)
      for (let i = 0; i < count; i++) {
        const off = first + i
        const slot = (this.base[a] + off + n * 2) % n
        const at = (to[a] + BigInt(off)) << BigInt(scaleExp)
        ax.outside[slot] = at < 0n || at > AXIS_MAX ? 1 : 0
        const block = at >> BLOCK_BITS
        ax.block[slot] = block
        ax.text[slot] = block.toString(16)
        ax.fresh[slot] = 1
        ax.freshList.push(slot)
      }
    }
    this.fill(read)
    return all ? 'refilled' : 'moved'
  }

  private fill(read: (key: string) => number | undefined): void {
    const { n, axes: [ax, ay, az] } = this
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) {
      const row = az.fresh[z] === 1 || ay.fresh[y] === 1
      const count = row ? n : ax.freshList.length
      if (count === 0) continue
      const outside = az.outside[z] === 1 || ay.outside[y] === 1
      const at = (z * n + y) * n
      // Neighbours along a row mostly share a block below 2^3: one key and one look serve them.
      let text = ''
      let key = ''
      let k: number | undefined
      for (let i = 0; i < count; i++) {
        const x = row ? i : ax.freshList[i]
        const s = at + x
        if (this.keys[s] !== '') { this.keys[s] = ''; this.waiting-- }
        if (outside || ax.outside[x] === 1) { this.put(s, 0, SETTLED); continue }
        if (ax.text[x] !== text) {
          text = ax.text[x]
          key = keyOfTexts(text, ay.text[y], az.text[z], this.plane)
          k = read(key)
        }
        if (k === undefined) { this.keys[s] = key; this.waiting++; this.put(s, WAITING, SETTLED) } else this.put(s, k === UNKNOWN ? 0 : k, SETTLED)
      }
    }
  }

  private put(s: number, k: number, since: number): void {
    this.values[s] = k
    const c = this.cells
    if (!c) return
    c[s * 2] = k
    c[s * 2 + 1] = since
    if (s < this.lo) this.lo = s
    if (s > this.hi) this.hi = s
  }

  /** Take in what has arrived for the waiting cells, known since `now` (seconds). Returns how many cells that was. */
  takeIn(read: (key: string) => number | undefined, now: number): number {
    if (this.waiting === 0) return 0
    const { n, keys } = this
    let last = ''
    let k: number | undefined
    let took = 0
    for (let s = 0; s < keys.length; s++) {
      const key = keys[s]
      if (key === '') continue
      if (key !== last) { last = key; k = read(key) }
      if (k === undefined) continue
      keys[s] = ''
      this.waiting--
      took++
      let since = now
      if (this.cells) {
        const x = ringOffset(s % n, this.base[0], n)
        const y = ringOffset(Math.floor(s / n) % n, this.base[1], n)
        const z = ringOffset(Math.floor(s / (n * n)), this.base[2], n)
        if (x * x + y * y + z * z >= RIM_QUIET * RIM_QUIET) since = SETTLED
      }
      this.put(s, k === UNKNOWN ? 0 : k, since)
    }
    return took
  }

  /**
   * Ask for every waiting cell of the ball round the middle that nobody has asked for yet, as runs along x, the rows
   * nearest the middle first. Returns how many of the ball's cells wait, asked for or not.
   */
  ask(request: (run: RunSpec, keys: readonly string[]) => void, pending: (key: string) => boolean): number {
    if (this.waiting === 0) return 0
    const { n, keys, base, axes: [ax, ay, az] } = this
    const step = 1n << BigInt(Math.max(this.scaleExp, blockBits))
    let left = 0
    for (const { y: dy, z: dz, reach } of ROWS) {
      const y = (base[1] + dy + n) % n
      const z = (base[2] + dz + n) % n
      const at = (z * n + y) * n
      let run: string[] | null = null
      let from = 0
      let last = ''
      const send = (): void => {
        if (!run) return
        request({ originX: ax.block[from] << BLOCK_BITS, originY: ay.block[y] << BLOCK_BITS, originZ: az.block[z] << BLOCK_BITS, axis: 'x', step, count: run.length, plane: this.plane }, run)
        run = null
      }
      for (let dx = -reach; dx <= reach; dx++) {
        const x = (base[0] + dx + n) % n
        const key = keys[at + x]
        if (key !== '') left++
        // The next cell of a block just asked for goes with it.
        if (key !== '' && key === last) continue
        last = key
        if (key === '' || pending(key)) { send(); continue }
        if (!run) { run = []; from = x }
        run.push(key)
      }
      send()
    }
    return left
  }
}

/** The rows of the ball asked for, nearest first: their place off the middle, and how many cells either side of it they reach. Half a cell over, since you stand anywhere in the middle cell. */
const ROWS: ReadonlyArray<{ y: number; z: number; reach: number }> = (() => {
  const r2 = (RING_RADIUS + 0.5) ** 2
  const rows: Array<{ y: number; z: number; reach: number }> = []
  for (let z = -RING_RADIUS; z <= RING_RADIUS; z++) for (let y = -RING_RADIUS; y <= RING_RADIUS; y++) {
    const left = r2 - y * y - z * z
    if (left >= 0) rows.push({ y, z, reach: Math.min(RING_RADIUS, Math.floor(Math.sqrt(left))) })
  }
  return rows.sort((a, b) => a.y * a.y + a.z * a.z - b.y * b.y - b.z * b.z)
})()

/** When each slot starts to ease once its value lands, 0..1 of the spread: from the slot alone, so a cell's is the same every time. */
export function slotDelay(slot: number): number {
  // A 32-bit integer mix (Murmur3's finaliser): neighbours come out unrelated.
  let h = Math.imul(slot + 1, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000
}

/** Seconds ahead of you the terrain is asked for, and the most cells that may be. */
export const LEAD_S = 0.3
export const LEAD_MAX = 16

/** How many whole cells ahead to ask along one axis, moving `v` cells a second along it. */
export function leadCells(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.round(Math.max(-LEAD_MAX, Math.min(LEAD_MAX, v * LEAD_S)))
}
