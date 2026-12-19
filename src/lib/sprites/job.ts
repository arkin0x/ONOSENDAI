/**
 * job.ts - the sprites worker's work (DECK-0011 §10, "compute rolls and
 * targets in a worker, once per block and per region set, and cache T(h)
 * per sprite"), pure so that it runs inline where there is no Worker.
 *
 * One request names a plane, a set of region boxes and a run of block
 * heights with their hashes. The answer is every resident of those regions
 * and its target at every one of those heights. Existence never changes and
 * a target never changes once its block is settled, so both are kept here:
 * a camera that comes back, or the next block, costs only what is new.
 * A target is keyed by the block's hash as well as its height, so a header
 * replaced for a height (a reorganization deeper than the clock, out of
 * scope in §12) never serves a stale one.
 */

import type { Plane } from 'cyberspace-core'
import { kAt } from '../terrain/generate'
import { regionCount, type RegionBox } from './near'
import { residentOf, type KReader, type Sprite } from './resident'
import { targetAt, type Units } from './motion'

export interface SpritesRequest {
  type: 'sprites'
  id: number
  plane: Plane
  boxes: RegionBox[]
  /** Heights, ascending, and their block hashes (64 hex, displayed order), one for one. */
  heights: number[]
  hashes: string[]
}

export interface SpritesResponse {
  type: 'sprites'
  id: number
  residents: Sprite[]
  /** T(h) for resident i at heights[j]: axis a at (i * heights.length + j) * 3 + a, sprite units from its base. */
  targets: Float64Array
  heights: number[]
  regions: number
  elapsedMs: number
}

/** The most residents and targets kept between requests: generous, since each is a few hundred bytes. */
// A view asks for up to some 33,000 regions at once (near.ts viewBoxes with a range) and a chunk's step adds a few
// thousand: room for the view's own and a few chunks' walk before everything is worked out again.
const MAX_REGIONS = 120_000
const MAX_TARGETS = 100_000
const MAX_K = 120_000

/** What the worker keeps between requests. */
export class SpritesCache {
  private regions = new Map<string, Sprite | null>()
  private targets = new Map<string, Units>()
  private kCache = new Map<string, number>()

  /** Terrain K, cached per cube of 8 (K is constant across one, terrainCache.ts says why). */
  readonly k: KReader = (x, y, z, plane) => {
    const key = `${(x >> 3n).toString(36)},${(y >> 3n).toString(36)},${(z >> 3n).toString(36)},${plane}`
    const hit = this.kCache.get(key)
    if (hit !== undefined) return hit
    const v = kAt(x, y, z, plane)
    if (this.kCache.size >= MAX_K) this.kCache.clear()
    this.kCache.set(key, v)
    return v
  }

  resident(n: number, bx: bigint, by: bigint, bz: bigint, plane: Plane): Sprite | null {
    return this.residentAt(`${n}:${plane}:${bx.toString(36)},${by.toString(36)},${bz.toString(36)}`, n, bx, by, bz, plane)
  }

  /** `resident` with its key made by the caller, who is going through a whole box and can make it from parts (handleSprites). */
  residentAt(key: string, n: number, bx: bigint, by: bigint, bz: bigint, plane: Plane): Sprite | null {
    const hit = this.regions.get(key)
    if (hit !== undefined) return hit
    const s = residentOf(n, bx, by, bz, plane, this.k)
    if (this.regions.size >= MAX_REGIONS) this.regions.clear()
    this.regions.set(key, s)
    return s
  }

  target(s: Sprite, h: number, hash: string): Units {
    const key = `${s.id}@${h}:${hash}`
    const hit = this.targets.get(key)
    if (hit !== undefined) return hit
    const t = targetAt(s, h, hash, this.k)
    if (this.targets.size >= MAX_TARGETS) this.targets.clear()
    this.targets.set(key, t)
    return t
  }
}

export function handleSprites(req: SpritesRequest, cache: SpritesCache): { answer: SpritesResponse; transfer: Transferable[] } {
  const started = performance.now()
  const residents: Sprite[] = []
  let regions = 0
  for (const b of req.boxes) {
    regions += regionCount(b)
    const side = 1n << BigInt(b.n)
    // Each axis's bases and their part of the key once per box, not once per region: a view with a range asks for
    // tens of thousands of regions, and most of going through them when they are all kept was writing their keys.
    const axis = (lo: bigint, count: number): { at: bigint[]; key: string[] } => {
      const at: bigint[] = [], key: string[] = []
      for (let i = 0; i < count; i++) { const v = lo + BigInt(i) * side; at.push(v); key.push(v.toString(36)) }
      return { at, key }
    }
    const X = axis(b.x0, b.nx), Y = axis(b.y0, b.ny), Z = axis(b.z0, b.nz)
    const head = `${b.n}:${req.plane}:`
    for (let i = 0; i < b.nx; i++) for (let j = 0; j < b.ny; j++) {
      const row = `${head}${X.key[i]},${Y.key[j]},`
      for (let l = 0; l < b.nz; l++) {
        const s = cache.residentAt(row + Z.key[l], b.n, X.at[i], Y.at[j], Z.at[l], req.plane)
        if (s) residents.push(s)
      }
    }
  }
  const H = req.heights.length
  const targets = new Float64Array(residents.length * H * 3)
  for (let i = 0; i < residents.length; i++) {
    for (let j = 0; j < H; j++) {
      const t = cache.target(residents[i], req.heights[j], req.hashes[j])
      const o = (i * H + j) * 3
      targets[o] = t[0]; targets[o + 1] = t[1]; targets[o + 2] = t[2]
    }
  }
  return {
    answer: { type: 'sprites', id: req.id, residents, targets, heights: req.heights, regions, elapsedMs: performance.now() - started },
    transfer: [targets.buffer],
  }
}
