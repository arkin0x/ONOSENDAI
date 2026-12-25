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
 *
 * TRAVELLERS are a request of their own (handleTravellers): their cells move
 * with their currents, so tying them to the regions' request would send that
 * one again and again. It names a place, a reach and where each current's
 * offset goes over the next few seconds, and the answer is every traveller
 * whose home is in the cells that sweep crosses (§7.2). The cells rolled are
 * kept too: a roll never changes, so a view standing still or walking on pays
 * only for the cells that come in.
 */

import type { Plane } from 'cyberspace-core'
import { kAt } from '../terrain/generate'
import type { Position } from '../space'
import { CURRENTS, HOME_BITS, V_CLASS } from './constants'
import { classOfCurrent, laneOfCurrent } from './currents'
import { homeCells, regionCount, type CellBox, type RegionBox } from './near'
import { residentOf, type KReader, type Resident } from './resident'
import { targetAt, type Units } from './motion'
import { travellerOf, type Traveller } from './traveller'
import { visitorOf } from './visitor'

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
  residents: Resident[]
  /** T(h) for resident i at heights[j]: axis a at (i * heights.length + j) * 3 + a, sprite units from its base. */
  targets: Float64Array
  heights: number[]
  regions: number
  elapsedMs: number
}

export interface TravellersRequest {
  type: 'travellers'
  id: number
  plane: Plane
  /** Look round this gibson, this many gibsons off on every axis. */
  at: Position
  reach: number
  /**
   * The way each current goes in the time asked about: `points` offsets a current, in order, three numbers each (sprite
   * units), current after current in the order of currentIndex. Between two of them it goes in a straight line, since a
   * glide has one fraction for all three axes (§5.9). One point: a current at rest.
   */
  points: number
  offsets: Float64Array
  /** The seasons whose visitors are looked for too, on the class-10 currents they ride (visitor.ts, §3.9): the one the look's glides are in, and the next when it starts within the look. None: no visitors. */
  seasons?: number[]
}

export interface TravellersResponse {
  type: 'travellers'
  id: number
  travellers: Traveller[]
  /** Cells looked at, and how many of them were rolled now (the rest were kept). */
  cells: number
  rolled: number
  elapsedMs: number
}

/** The most residents and targets kept between requests: generous, since each is a few hundred bytes. */
// A view asks for up to some 33,000 regions at once (near.ts viewBoxes with a range) and a chunk's step adds a few
// thousand: half of each limit holds the view's own and a few chunks' walk (Aged lets go of the older half only).
const MAX_REGIONS = 120_000
const MAX_TARGETS = 100_000
const MAX_K = 120_000
// A look round a place is some 6,000 home cells with its margins, and a ship brings in a few hundred a second.
const MAX_CELLS = 60_000

/**
 * A bounded map that lets go of the oldest, never of everything at once. Two halves: what was set or read lately,
 * and what was before that. When the first is full the second is let go and the first takes its place, so whatever
 * a request is using (read, and so moved to the first half) outlives the turn, and a full map costs a view only
 * what it had not looked at for a while. A map emptied whole at its limit made the view work its whole region set
 * out again, some hundreds of milliseconds, each time a walk crossed it.
 */
export class Aged<V> {
  private young = new Map<string, V>()
  private old = new Map<string, V>()
  private half: number

  constructor(most: number) { this.half = Math.max(1, Math.ceil(most / 2)) }

  get size(): number { return this.young.size + this.old.size }

  get(key: string): V | undefined {
    const hit = this.young.get(key)
    if (hit !== undefined) return hit
    const was = this.old.get(key)
    if (was !== undefined) { this.old.delete(key); this.set(key, was) }
    return was
  }

  set(key: string, value: V): void {
    if (this.young.size >= this.half && !this.young.has(key)) { this.old = this.young; this.young = new Map() }
    this.young.set(key, value)
  }
}

/** What the worker keeps between requests. */
export class SpritesCache {
  private regions = new Aged<Resident | null>(MAX_REGIONS)
  private cells = new Aged<Traveller | null>(MAX_CELLS)
  /** Home cells rolled since the start: for a request to tell how many it rolled. */
  rolled = 0
  private targets = new Aged<Units>(MAX_TARGETS)
  private kCache = new Aged<number>(MAX_K)

  /** Terrain K, cached per cube of 8 (K is constant across one, terrainCache.ts says why). */
  readonly k: KReader = (x, y, z, plane) => {
    const key = `${(x >> 3n).toString(36)},${(y >> 3n).toString(36)},${(z >> 3n).toString(36)},${plane}`
    const hit = this.kCache.get(key)
    if (hit !== undefined) return hit
    const v = kAt(x, y, z, plane)
    this.kCache.set(key, v)
    return v
  }

  resident(n: number, bx: bigint, by: bigint, bz: bigint, plane: Plane): Resident | null {
    return this.residentAt(`${n}:${plane}:${bx.toString(36)},${by.toString(36)},${bz.toString(36)}`, n, bx, by, bz, plane)
  }

  /** `resident` with its key made by the caller, who is going through a whole box and can make it from parts (handleSprites). */
  residentAt(key: string, n: number, bx: bigint, by: bigint, bz: bigint, plane: Plane): Resident | null {
    const hit = this.regions.get(key)
    if (hit !== undefined) return hit
    const s = residentOf(n, bx, by, bz, plane, this.k)
    this.regions.set(key, s)
    return s
  }

  /** The traveller of current `i` whose home is the cell numbered (x, y, z), its key made by the caller as residentAt's is. */
  travellerAt(key: string, i: number, x: bigint, y: bigint, z: bigint, plane: Plane): Traveller | null {
    const hit = this.cells.get(key)
    if (hit !== undefined) return hit
    const side = BigInt(HOME_BITS)
    const t = travellerOf(classOfCurrent(i), laneOfCurrent(i), x << side, y << side, z << side, plane, this.k)
    this.cells.set(key, t)
    this.rolled++
    return t
  }

  /** Season p's visitor on lane j whose home is the cell numbered (x, y, z), its key made by the caller. */
  visitorAt(key: string, j: number, p: number, x: bigint, y: bigint, z: bigint, plane: Plane): Traveller | null {
    const hit = this.cells.get(key)
    if (hit !== undefined) return hit
    const side = BigInt(HOME_BITS)
    const t = visitorOf(j, p, x << side, y << side, z << side, plane, this.k)
    this.cells.set(key, t)
    this.rolled++
    return t
  }

  target(s: Resident, h: number, hash: string): Units {
    const key = `${s.id}@${h}:${hash}`
    const hit = this.targets.get(key)
    if (hit !== undefined) return hit
    const t = targetAt(s, h, hash, this.k)
    this.targets.set(key, t)
    return t
  }
}

export function handleSprites(req: SpritesRequest, cache: SpritesCache): { answer: SpritesResponse; transfer: Transferable[] } {
  const started = performance.now()
  const residents: Resident[] = []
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

/** A current's sweep is looked along in steps of half a home cell at the most, sprite units: a box round a longer one is mostly corners it never crosses. */
const SWEEP_STEP = 2 ** (HOME_BITS + 16 - 1)

/** Whether a cell of `b` is also in the box `was`, by how far apart their low corners are. */
const inside = (v: number, n: number): boolean => v >= 0 && v < n

/**
 * Every traveller whose home is in the cells the 48 currents' ways cross (§7.2): all that come within `reach` gibsons of
 * `at` at any moment between the points, and a few that only pass near. Each once.
 */
export function handleTravellers(req: TravellersRequest, cache: SpritesCache): { answer: TravellersResponse } {
  const started = performance.now()
  const rolledBefore = cache.rolled
  const found = new Map<string, Traveller>()
  let cells = 0
  const way = (i: number, p: number, a: number): number => req.offsets[(i * req.points + p) * 3 + a]
  const from: Units = [0, 0, 0], to: Units = [0, 0, 0]
  const seasons = req.seasons ?? []
  for (let i = 0; i < CURRENTS; i++) {
    const head = `${i}:${req.plane}:`
    // The visitors of each season asked, on the class-10 currents: the same cells, rolled with their own dice.
    const visits = classOfCurrent(i) === V_CLASS ? seasons.map((p) => `v${p}.${head}`) : []
    let was: CellBox | null = null
    for (let p = 0; p < Math.max(1, req.points - 1); p++) {
      const q = Math.min(p + 1, req.points - 1)
      let longest = 0
      for (let a = 0; a < 3; a++) longest = Math.max(longest, Math.abs(way(i, q, a) - way(i, p, a)))
      const steps = Math.max(1, Math.ceil(longest / SWEEP_STEP))
      for (let s = 0; s < steps; s++) {
        // The step's two ends, rounded outward by a unit: the way is a straight line, and its steps need not be whole.
        for (let a = 0; a < 3; a++) {
          const A = way(i, p, a), B = way(i, q, a)
          const u = A + ((B - A) * s) / steps, v = A + ((B - A) * (s + 1)) / steps
          from[a] = Math.floor(Math.min(u, v)); to[a] = Math.ceil(Math.max(u, v))
        }
        const b = homeCells(req.at, req.reach, from, to)
        // Cells of the step before are done.
        const dx = was ? Number(b.x0 - was.x0) : 0, dy = was ? Number(b.y0 - was.y0) : 0, dz = was ? Number(b.z0 - was.z0) : 0
        for (let x = 0; x < b.nx; x++) {
          const X = b.x0 + BigInt(x), kx = `${head}${X.toString(36)},`
          const inX = was !== null && inside(x + dx, was.nx)
          for (let y = 0; y < b.ny; y++) {
            const Y = b.y0 + BigInt(y), ky = `${kx}${Y.toString(36)},`
            const inY = inX && inside(y + dy, was!.ny)
            for (let z = 0; z < b.nz; z++) {
              if (inY && inside(z + dz, was!.nz)) continue
              cells++
              const Z = b.z0 + BigInt(z)
              const zk = Z.toString(36)
              const t = cache.travellerAt(ky + zk, i, X, Y, Z, req.plane)
              if (t) found.set(t.id, t)
              for (let v = 0; v < visits.length; v++) {
                const w = cache.visitorAt(`${visits[v]}${X.toString(36)},${Y.toString(36)},${zk}`, laneOfCurrent(i), seasons[v], X, Y, Z, req.plane)
                if (w) found.set(w.id, w)
              }
            }
          }
        }
        was = b
      }
    }
  }
  return { answer: { type: 'travellers', id: req.id, travellers: [...found.values()], cells, rolled: cache.rolled - rolledBefore, elapsedMs: performance.now() - started } }
}
