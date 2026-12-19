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
const MAX_REGIONS = 50_000
const MAX_TARGETS = 100_000
const MAX_K = 50_000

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
    const key = `${n}:${plane}:${bx.toString(36)},${by.toString(36)},${bz.toString(36)}`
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
    for (let i = 0; i < b.nx; i++) for (let j = 0; j < b.ny; j++) for (let l = 0; l < b.nz; l++) {
      const s = cache.resident(b.n, b.x0 + BigInt(i) * side, b.y0 + BigInt(j) * side, b.z0 + BigInt(l) * side, req.plane)
      if (s) residents.push(s)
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
