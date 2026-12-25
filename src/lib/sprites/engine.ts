/**
 * engine.ts - the sprites near a view, every frame (DECK-0011 §5.5, §7, §10).
 *
 * Split as §10 asks: the worker computes the rolls of a region set and every
 * resident's targets, once per block and per region set (job.ts); the page
 * keeps those, and per frame runs only the glide, a few integer operations a
 * sprite, writing into arrays it allocated once. A frame allocates nothing.
 *
 * Block data comes from a SpriteBlocks: the clock height and the header
 * times and hashes this page holds (blocks.ts wires the seeds' header book
 * and clock). A header or hash the glide needs and the page lacks draws no
 * sprite, never a wrong one, and is asked for.
 *
 * Travellers are found and placed by an engine of their own
 * (travellerEngine.ts), since their homes are elsewhere and their clock is
 * another; here they join the residents in the one frame.
 */

import type { Plane } from 'cyberspace-core'
import type { Position } from '../space'
import { FAMILIES, LAG, SIDES, SWARM_SIGHT, TRAIL_NEAR_MAX, WALL_SIGHT } from './constants'
import { ease } from './fixed'
import { findGlide, glideF, MtpBook, type BlockHash, type HeaderTime, type Units } from './motion'
import { viewBoxes, type RegionBox } from './near'
import { rhoOf, type Resident, type Sprite } from './resident'
import { computeSprites, computeTravellers } from './client'
import type { SpritesRequest, SpritesResponse, TravellersRequest, TravellersResponse } from './job'
import type { Traveller } from './traveller'
import { TravellerEngine } from './travellerEngine'
import { LandfallPlaces, newestLandfall, swarmOf, type Swarm } from './landfallSwarm'
import { wallDwellerOf, wallPatchesNear, wallTargetAt, type WallDweller } from './wallDweller'
import { trailByArrival, trailFollowersOf, trailHopsNow, trailNear, trailOwnFollowerOf, trailPointAt, type HeldHops, type TrailFollower } from './trailFollower'
import { landfallXyzApprox } from '../hyperspace/landfall'

/** The block data sprites read: the clock height (DECK-0008 §4.1) and verified header times and hashes. */
export interface SpriteBlocks {
  /** The clock height, or null before one is known. */
  clock(): number | null
  time: HeaderTime
  hash: BlockHash
  /** Rises whenever a header is added or replaced. */
  version(): number
  /** Ask for these heights' headers (they come in later, raising the version). */
  want(heights: number[]): void
  /** Whether a block is a landfall (seeds/headerBook.ts landfall), undefined while not known: where the landfall swarm is. None: no swarm. */
  landfall?(height: number): boolean | undefined
  /** Ask whether these blocks are landfalls (they come in later). */
  wantLandfalls?(heights: number[]): void
}

/** What a view looks at: the gibson at its centre, its plane, and how many gibsons wide it is. */
export interface SpriteView {
  at: Position
  plane: Plane
  /** The view's width in gibsons (near.ts viewWidth: 19 cells of 2^e at zoom e). */
  width: number
  /** How far past the view's own width sprites are looked for, gibsons from `at` (near.ts classReach); none when absent. */
  range?: number
  /** With `range`: every class is looked for at least this far, gibsons, whatever its own range (near.ts classReach). */
  near?: number
  /** How far off travellers are looked for, gibsons from anywhere in the cell `at` is the corner of (near.ts travellerReach); none when absent or 0. */
  travellers?: number
}

/**
 * One frame's sprites, in arrays the engine reuses: slot i of each is sprite i,
 * for i below `count`. Read it in the frame it was returned; the next call rewrites it.
 */
export interface SpriteFrame {
  /**
   * - `glide`: sprites drawn, gliding;
   * - `hold`: drawn resting, the glide's end above the clock (§5.4);
   * - `waiting`: no sprites yet: the clock, a header, a hash or the worker's answer is still to come;
   * - `before`: the time is before every block the page holds.
   */
  state: 'glide' | 'hold' | 'waiting' | 'before'
  /** The block k whose target the glide is heading to (§5.4), or -1. */
  block: number
  count: number
  /** The sprites: id, class, genome and all (resident.ts Sprite). */
  sprites: Sprite[]
  /** Centre, gibsons from the view's `at` gibson's low corner, x y z per slot (floating, for drawing). */
  centre: Float64Array
  /** Centre exactly, sprite units (2^-16 gibson) from its home's base, x y z per slot (§5.5, §5.9): the fact. */
  units: Float64Array
  /** The same as it is drawn: a traveller's with its glide's fraction not rounded (travellerEngine.ts), a resident's the exact one. What `centre` is made of. */
  drawn: Float64Array
  /** 1 where the sprite is to be seen; 0 where it is to go out: outside cyberspace for a while, or about to be in another place. */
  show: Uint8Array
  /** Body radius, gibsons (§6). */
  rho: Float32Array
  /** Lights, 1 to 21 (§3.5). */
  lights: Uint8Array
  /** Class n: 3 or 4 a resident, 10 to 15 a traveller. */
  cls: Uint8Array
  /** Index into FAMILIES: drifter, nebula, core. */
  family: Uint8Array
  /** Index into SIDES: pale, blue, red. */
  side: Uint8Array
  /** Genome byte 19, a shade within its side. */
  hue: Uint8Array
  /** Genome byte 7, its drawn size within its class. */
  size: Uint8Array
}

/** How long a request for missing headers waits before asking again for the same height. */
const WANT_GAP_MS = 15_000
/** How far below a missing header the engine asks, so a search walking down finds its whole window in one fetch. */
const WANT_BELOW = 60

const emptyFrame = (cap: number): SpriteFrame => ({
  state: 'waiting', block: -1, count: 0, sprites: [],
  centre: new Float64Array(cap * 3), units: new Float64Array(cap * 3), drawn: new Float64Array(cap * 3), show: new Uint8Array(cap), rho: new Float32Array(cap),
  lights: new Uint8Array(cap), cls: new Uint8Array(cap), family: new Uint8Array(cap), side: new Uint8Array(cap),
  hue: new Uint8Array(cap), size: new Uint8Array(cap),
})

type Compute = (req: Omit<SpritesRequest, 'id' | 'type'>) => Promise<SpritesResponse | null>
type ComputeTravellers = (req: Omit<TravellersRequest, 'id' | 'type'>) => Promise<TravellersResponse | null>
const NOBODY: readonly Traveller[] = []
const NO_RESIDENTS: readonly Resident[] = []
const NO_SWARMS: readonly Swarm[] = []
const NO_WALLS: readonly WallDweller[] = []
const NO_TRAILS: readonly TrailFollower[] = []
/** How often the hops this device holds are asked whether they changed (trailFollower.ts trailHopsNow), ms. */
const TRAIL_POLL_MS = 2000

/**
 * The followers of what the page holds (trailFollower.ts): your own trail's first, if one follows it now, then those of
 * other people's routes that stir; none whose crawl comes by where you loaded in or spawned.
 */
function trailsOf(held: HeldHops, wallMs: number): readonly TrailFollower[] {
  const all: TrailFollower[] = []
  const own = held.own ? trailOwnFollowerOf(held.own) : null
  if (own) all.push(own)
  if (held.hops.length > 0) {
    for (const f of trailFollowersOf(held.hops, { nowS: held.nowS ?? Math.floor(wallMs / 1000), me: held.me })) if (f.id !== own?.id) all.push(f)
  }
  const clear = held.clear ?? []
  const kept = clear.length === 0 ? all : all.filter((f) => !clear.some((c) => trailByArrival(f, c.at, c.plane)))
  return kept.length === 0 ? NO_TRAILS : kept
}
/** Wall dwellers are looked for again when the view moves into another cube of this many gibsons. */
const WALL_STEP = 64n
/** How long a swarm that has left its landfall stays in the frame, not to be seen, so it goes out rather than vanishing. */
export const SWARM_LEAVE_MS = 4000
/** Past this many gibsons on an axis by the landfall's float place (about a metre off, 2^33 gibsons), no swarm is near: its exact place is not worked out. */
const SWARM_FAR = 2n ** 36n

export class SpriteEngine {
  private at: Position | null = null
  private plane: Plane = 0
  private width = -1
  private range = 0
  private near = 0
  private reachT = 0
  private boxes: RegionBox[] = []
  private boxesKey = ''

  /** What the worker last answered: its residents, their targets at h0 .. h0 + H - 1, and for which region set and clock. */
  private residents: Resident[] = []
  private targets: Float64Array = new Float64Array(0)
  private h0 = 0
  private H = 0
  private dataKey = ''
  private dataClock = -1
  private travellers: TravellerEngine
  /** Who the frame's slots are: these residents, then these travellers (none of a kind while it cannot be placed). */
  private shownResidents: readonly Resident[] = NO_RESIDENTS
  private shownTravellers: readonly Traveller[] = NOBODY
  /** Each slot's home base less the view's `at`, gibsons, x y z per slot. */
  private offsets = new Float64Array(0)
  /** The landfall swarm (landfallSwarm.ts): the one at the newest landfall, one that has just left it, and those in the frame. */
  private places = new LandfallPlaces()
  private swarm: Swarm | null = null
  /** The landfall the swarm was last worked out for, near or not; -1 to work it out again (the view moved while it was far). */
  private swarmHeight = -1
  private leaving: { s: Swarm; until: number } | null = null
  private shownSwarms: readonly Swarm[] = NO_SWARMS
  private swarmShow: number[] = []
  /** Wall dwellers near the view (wallDweller.ts), for the cube of WALL_STEP the view is in; and their targets by block. */
  private walls: readonly WallDweller[] = NO_WALLS
  private wallsKey = ''
  private shownWalls: readonly WallDweller[] = NO_WALLS
  private wallT = new Map<string, Units>()
  private wallRolls = new Map<string, WallDweller | null>()
  /** Trail followers: every one of the held hops (by their version), and those near the view. */
  private trailVersion = -1
  private trailAll: readonly TrailFollower[] = NO_TRAILS
  private trailNearKey = ''
  private trailShown: readonly TrailFollower[] = NO_TRAILS
  private trailAsked = -Infinity
  private shownTrails: readonly TrailFollower[] = NO_TRAILS

  /**
   * One request at the worker at a time: its region set (the key string itself), lowest height and clock. A request
   * wanted while it is out is only remembered, the latest over any before it, and sent when the answer is back. A view
   * that moves faster than the worker answers would otherwise queue a job per region set, each worked out in full and
   * then thrown away, and the worker would fall further behind the longer the view kept moving.
   */
  private inFlightBoxes: string | null = null
  private inFlightLo = -1
  private inFlightClock = -1
  private wanted: { lo: number; clock: number } | null = null
  private mtp: MtpBook
  private version = -1
  private clockSeen = -1
  /** The clock or a header changed since the glide in force was found: it is found again. */
  private stale = true
  /** The glide in force: valid while the clock and the version are unchanged and the time lies inside it. */
  private g: { state: 'glide' | 'hold'; k: number; kLo: number; m0: number; m1: number } | null = null
  private wantAt = new Map<number, number>()
  private out: SpriteFrame = emptyFrame(0)
  private now: () => number

  constructor(private blocks: SpriteBlocks, private compute: Compute = computeSprites, now: () => number = Date.now, computeT: ComputeTravellers = computeTravellers) {
    this.mtp = new MtpBook(blocks.time)
    this.travellers = new TravellerEngine(blocks, this.mtp.beats, computeT, (h) => this.ask(h))
    this.now = now
  }

  /** Look here. Cheap when nothing changed; a new region set asks the worker. */
  setView(view: SpriteView): void {
    const a = this.at
    if (a && a.x === view.at.x && a.y === view.at.y && a.z === view.at.z && this.plane === view.plane && this.width === view.width && this.range === (view.range ?? 0) && this.near === (view.near ?? 0) && this.reachT === (view.travellers ?? 0)) return
    this.at = { x: view.at.x, y: view.at.y, z: view.at.z }
    // Another plane: its residents are not this one's. Nothing is drawn until this plane's own answer is in.
    if (this.plane !== view.plane && this.dataKey !== '') { this.residents = []; this.dataKey = ''; this.H = 0 }
    this.plane = view.plane
    this.width = view.width
    this.range = view.range ?? 0
    this.near = view.near ?? 0
    this.reachT = view.travellers ?? 0
    this.travellers.setView(this.at, view.plane, this.reachT)
    // Far from the swarm's landfall when it was last looked at: looked at again from here.
    if (this.swarm === null) this.swarmHeight = -1
    this.lookForWalls()
    this.boxes = viewBoxes(this.at, view.width, this.range, this.near)
    this.boxesKey = `${view.plane}|${this.boxes.map((b) => `${b.n}:${b.x0},${b.y0},${b.z0},${b.nx},${b.ny},${b.nz}`).join('|')}`
    this.placeOffsets()
  }

  /**
   * The sprites at wall time `wallMs` (Unix ms, the world clock; a part of a ms counts for the drawing): the glides, per
   * frame, with no allocation. `state` and `block` are the residents'; travellers have a clock of their own, and are in
   * the count as soon as they can be placed, whether or not the residents can.
   */
  frame(wallMs: number): SpriteFrame {
    const clock = this.blocks.clock()
    let state: SpriteFrame['state'] = 'waiting'
    let block = -1
    let g: SpriteEngine['g'] = null
    let travelling = false
    const s = Math.floor(wallMs) - 1000 * LAG
    if (clock !== null && this.at !== null) {
      const version = this.blocks.version()
      if (version !== this.version) { this.version = version; this.mtp.clear(); this.stale = true; this.travellers.changed() }
      if (clock !== this.clockSeen) { this.clockSeen = clock; this.stale = true; this.travellers.changed() }
      travelling = this.travellers.frame(s, wallMs - 1000 * LAG, wallMs, clock)
      g = this.g
      const held = g !== null && s >= g.m0 && (g.state === 'hold' || s < g.m1)
      if (!held || this.stale) {
        const found = findGlide(s, clock, this.mtp)
        if (found.state === 'missing') {
          this.ask(found.height)
          // A glide under way does not end because a newer header is still on its way.
          if (!held || g?.state !== 'glide') g = this.g = null
        } else if (found.state === 'before') { state = 'before'; g = this.g = null } else {
          this.stale = false
          g = this.g = { state: found.state, k: found.k, kLo: found.kLo, m0: found.m0, m1: found.state === 'glide' ? found.m1 : Infinity }
        }
      }
      if (g) {
        // The worker's targets must hold T(kLo - 1) and T(k), for this region set; a new block widens the window.
        const lo = g.kLo - 1
        const hi = g.state === 'glide' ? g.k : lo
        const covered = this.dataKey === this.boxesKey && lo >= this.h0 && hi < this.h0 + this.H
        if (!covered || this.dataClock !== clock) this.request(lo, clock)
        if (!(lo >= this.h0 && hi < this.h0 + this.H) || this.dataKey === '') g = null
        else { state = g.state; block = g.k }
      }
    }
    const residents = g ? this.residents : NO_RESIDENTS
    const travellers = travelling ? this.travellers.list : NOBODY
    const swarms = clock !== null && this.g ? this.swarmsAt(this.g.k, wallMs) : NO_SWARMS
    // Wall dwellers glide on the residents' clock, so only while there is a glide and both its blocks' hashes are here.
    const gw = clock !== null ? this.g : null
    const ha = gw ? this.blocks.hash(gw.kLo - 1) : undefined
    const hb = gw ? (gw.state === 'glide' ? this.blocks.hash(gw.k) : ha) : undefined
    const walls = gw && ha !== undefined && hb !== undefined ? this.walls : NO_WALLS
    // Trail followers keep the wall clock (trailFollower.ts): drawn with or without the chain's.
    const trails = this.trailsAt(wallMs)
    if (residents !== this.shownResidents || travellers !== this.shownTravellers || swarms !== this.shownSwarms || walls !== this.shownWalls || trails !== this.shownTrails) this.fill(residents, travellers, swarms, walls, trails)
    const out = this.out
    const n = residents.length
    const off = this.offsets
    const { units, drawn, centre, show } = out
    if (g) {
      const H = this.H
      const lo = g.kLo - 1
      const ja = lo - this.h0
      const jb = (g.state === 'glide' ? g.k : lo) - this.h0
      const e = g.state === 'glide' ? ease(glideF(s, g.m0, g.m1)) : 0
      const T = this.targets
      for (let i = 0; i < n; i++) {
        const oa = (i * H + ja) * 3
        const ob = (i * H + jb) * 3
        for (let a = 0; a < 3; a++) {
          const A = T[oa + a]
          // (B - A) * e is below 2^47, and 65536 a power of two: exact.
          const P = A + Math.floor(((T[ob + a] - A) * e) / 65536)
          units[i * 3 + a] = P
          drawn[i * 3 + a] = P
          centre[i * 3 + a] = off[i * 3 + a] + P / 65536
        }
      }
    }
    for (let i = 0; i < travellers.length; i++) {
      const t = this.travellers, o = (n + i) * 3
      for (let a = 0; a < 3; a++) {
        units[o + a] = t.units[i * 3 + a]
        drawn[o + a] = t.drawn[i * 3 + a]
        centre[o + a] = off[o + a] + t.drawn[i * 3 + a] / 65536
      }
      show[n + i] = t.show[i]
    }
    const m = n + travellers.length
    for (let i = 0; i < swarms.length; i++) {
      const o = (m + i) * 3
      for (let a = 0; a < 3; a++) { units[o + a] = 0; drawn[o + a] = 0; centre[o + a] = off[o + a] }
      show[m + i] = this.swarmShow[i]
    }
    const q = m + swarms.length
    if (walls.length > 0 && gw && ha !== undefined && hb !== undefined) {
      const e = gw.state === 'glide' ? ease(glideF(s, gw.m0, gw.m1)) : 0
      for (let i = 0; i < walls.length; i++) {
        const A = this.wallTarget(walls[i], gw.kLo - 1, ha)
        const B = gw.state === 'glide' ? this.wallTarget(walls[i], gw.k, hb) : A
        const o = (q + i) * 3
        for (let a = 0; a < 3; a++) {
          const P = A[a] + Math.floor(((B[a] - A[a]) * e) / 65536)
          units[o + a] = P
          drawn[o + a] = P
          centre[o + a] = off[o + a] + P / 65536
        }
        show[q + i] = 1
      }
    }
    const r = q + walls.length
    for (let i = 0; i < trails.length; i++) {
      const P = trailPointAt(trails[i], wallMs)
      const o = (r + i) * 3
      for (let a = 0; a < 3; a++) {
        units[o + a] = P[a]
        drawn[o + a] = P[a]
        centre[o + a] = off[o + a] + P[a] / 65536
      }
      show[r + i] = 1
    }
    out.count = r + trails.length
    out.block = block
    out.state = state
    return out
  }

  /**
   * The landfall swarm in the frame at sprite clock block `k`: the one at the newest landfall at or below it, and one
   * that has just left its landfall (not to be seen, so it goes out), each only near the view. The same array while
   * nothing changed, so the frame's slots are filled again only when it does. None off dataspace or without landfalls.
   */
  private swarmsAt(k: number, wallMs: number): readonly Swarm[] {
    const landfall = this.blocks.landfall
    const at = this.at
    if (!landfall || !at || this.plane !== 0) return NO_SWARMS
    const r = newestLandfall(k, landfall)
    if (r && 'missing' in r) this.blocks.wantLandfalls?.(r.missing)
    else if (r && this.swarmHeight !== r.height) {
      const hash = this.blocks.hash(r.height)
      if (hash === undefined) this.ask(r.height)
      else {
        const rough = landfallXyzApprox(hash)
        const far = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) > SWARM_FAR
        // Far from every landfall (nearly always): nothing to work out, and nothing to draw.
        const next = far(rough.x, at.x) || far(rough.y, at.y) || far(rough.z, at.z) ? null : swarmOf(this.places.coord(hash), r.height)
        if (this.swarm && (next === null || next.id !== this.swarm.id)) this.leaving = { s: this.swarm, until: wallMs + SWARM_LEAVE_MS }
        this.swarm = next
        this.swarmHeight = r.height
      }
    }
    if (this.leaving && wallMs >= this.leaving.until) this.leaving = null
    const near = (s: Swarm): boolean => {
      const reach = BigInt(SWARM_SIGHT + Math.ceil(this.width))
      const d = (a: bigint, b: bigint): bigint => (a > b ? a - b : b - a)
      return d(s.bx, at.x) <= reach && d(s.by, at.y) <= reach && d(s.bz, at.z) <= reach
    }
    const list: Swarm[] = []
    const shows: number[] = []
    if (this.swarm && near(this.swarm)) { list.push(this.swarm); shows.push(1) }
    if (this.leaving && near(this.leaving.s)) { list.push(this.leaving.s); shows.push(0) }
    const was = this.shownSwarms
    if (list.length === was.length && list.every((s, i) => s === was[i]) && shows.every((v, i) => v === this.swarmShow[i])) return was
    this.swarmShow = shows
    return list.length === 0 ? NO_SWARMS : list
  }

  /** The wall dwellers within sight of the view's cube of WALL_STEP: worked out again only when the view leaves it. */
  private lookForWalls(): void {
    const at = this.at
    if (!at) return
    const c = { x: at.x - (at.x % WALL_STEP), y: at.y - (at.y % WALL_STEP), z: at.z - (at.z % WALL_STEP) }
    const key = `${this.plane}|${c.x},${c.y},${c.z}`
    if (key === this.wallsKey) return
    this.wallsKey = key
    const half = WALL_STEP / 2n
    // Only those within sight of somewhere in the cube (sight.ts), whatever the view's width: a few hundred squares
    // to roll, so a zoomed-out view costs no more than a near one.
    // Each square's roll is kept, so a move to the next cube rolls only the squares it newly reaches.
    if (this.wallRolls.size > 8192) this.wallRolls.clear()
    const found: WallDweller[] = []
    for (const [axis, bx, by, bz] of wallPatchesNear({ x: c.x + half, y: c.y + half, z: c.z + half }, WALL_SIGHT + Number(half))) {
      const key = `${this.plane}|${axis}|${bx},${by},${bz}`
      let w = this.wallRolls.get(key)
      if (w === undefined) { w = wallDwellerOf(axis, bx, by, bz, this.plane); this.wallRolls.set(key, w) }
      if (w) found.push(w)
    }
    this.walls = found
    if (this.wallT.size > 256) this.wallT.clear()
  }

  /**
   * The trail followers near the view at wall time `wallMs`: the held hops asked after every TRAIL_POLL_MS, their
   * followers worked out again only when the hops change, and kept to those near the view's cube of WALL_STEP. The
   * same array while nothing changed.
   */
  private trailsAt(wallMs: number): readonly TrailFollower[] {
    const at = this.at
    if (!at) return NO_TRAILS
    if (wallMs - this.trailAsked >= TRAIL_POLL_MS || wallMs < this.trailAsked) {
      this.trailAsked = wallMs
      const held = trailHopsNow()
      if (held.version !== this.trailVersion) {
        this.trailVersion = held.version
        this.trailAll = trailsOf(held, wallMs)
        this.trailNearKey = ''
      }
    }
    if (this.trailAll.length === 0) return NO_TRAILS
    const key = `${this.trailVersion}|${this.plane}|${at.x / WALL_STEP},${at.y / WALL_STEP},${at.z / WALL_STEP}`
    if (key !== this.trailNearKey) {
      this.trailNearKey = key
      // At most TRAIL_NEAR_MAX: the first near (your own trail's first, then by hop id; trailsOf's order).
      const near: TrailFollower[] = []
      for (const f of this.trailAll) {
        if (near.length >= TRAIL_NEAR_MAX) break
        if (trailNear(f, at, this.plane, Number(WALL_STEP))) near.push(f)
      }
      this.trailShown = near.length === 0 ? NO_TRAILS : near
    }
    return this.trailShown
  }

  /** A wall dweller's target for block h (wallDweller.ts wallTargetAt), kept by block. */
  private wallTarget(s: WallDweller, h: number, hash: string): Units {
    const key = `${s.id}|${h}`
    let t = this.wallT.get(key)
    if (!t) { t = wallTargetAt(s, hash); this.wallT.set(key, t) }
    return t
  }

  /** Ask the worker for the region set's residents and their targets from `lo` to the clock. */
  private request(lo: number, clock: number): void {
    if (this.inFlightBoxes !== null) {
      // The worker is busy. The very request it has is not wanted twice; any other waits its turn, the latest only.
      const same = this.inFlightBoxes === this.boxesKey && this.inFlightLo === lo && this.inFlightClock === clock
      if (same) this.wanted = null
      else if (this.wanted) { this.wanted.lo = lo; this.wanted.clock = clock } else this.wanted = { lo, clock }
      return
    }
    const heights: number[] = []
    const hashes: string[] = []
    for (let h = lo; h <= clock; h++) {
      const x = this.blocks.hash(h)
      if (x === undefined) { this.ask(h); return }
      heights.push(h)
      hashes.push(x)
    }
    const boxesKey = this.boxesKey
    const plane = this.plane
    this.wanted = null
    this.inFlightBoxes = boxesKey
    this.inFlightLo = lo
    this.inFlightClock = clock
    // A compute that throws, or whose promise is refused, is a worker that failed: answered with nothing, so the
    // request is never left "out" for good and the next frame asks again.
    let job: Promise<SpritesResponse | null>
    try { job = this.compute({ plane: this.plane, boxes: this.boxes, heights, hashes }).catch(() => null) } catch { job = Promise.resolve(null) }
    void job.then((answer) => {
      this.inFlightBoxes = null
      const next = this.wanted
      this.wanted = null
      // An answer for a region set the view has since left is still the newest there is (one request at a time, so
      // none can overtake another) and is shown until the next: a view that never stops moving is not left empty.
      // Only another plane's is dropped. Its residents stay cached in the worker either way.
      if (answer && plane === this.plane) this.apply(answer, boxesKey, lo, heights.length, clock)
      // What was wanted meanwhile, as the view stands now. A worker that failed is asked again by the next frame,
      // not here: the client holds it back for a while (client.ts).
      if (next && answer) this.request(next.lo, next.clock)
    })
  }

  private apply(answer: SpritesResponse, boxesKey: string, lo: number, H: number, clock: number): void {
    this.residents = answer.residents
    this.targets = answer.targets
    this.h0 = lo
    this.H = H
    this.dataKey = boxesKey
    this.dataClock = clock
  }

  /** Ask for a missing header and the window below it, at most once per WANT_GAP_MS a height. */
  private ask(height: number): void {
    const now = this.now()
    const last = this.wantAt.get(height)
    if (last !== undefined && now - last < WANT_GAP_MS) return
    this.wantAt.set(height, now)
    if (this.wantAt.size > 512) this.wantAt.clear()
    const clock = this.blocks.clock() ?? height
    const heights: number[] = []
    for (let h = Math.max(0, height - WANT_BELOW); h <= Math.max(height, clock); h++) if (this.blocks.time(h) === undefined || this.blocks.hash(h) === undefined) heights.push(h)
    if (heights.length > 0) this.blocks.want(heights)
  }

  /** Who the frame's slots are from now, and their fixed fields, the arrays grown if need be: once per worker answer. */
  private fill(residents: readonly Resident[], travellers: readonly Traveller[], swarms: readonly Swarm[] = NO_SWARMS, walls: readonly WallDweller[] = NO_WALLS, trails: readonly TrailFollower[] = NO_TRAILS): void {
    this.shownResidents = residents
    this.shownTravellers = travellers
    this.shownSwarms = swarms
    this.shownWalls = walls
    this.shownTrails = trails
    const n = residents.length + travellers.length + swarms.length + walls.length + trails.length
    if (this.out.rho.length < n) this.out = emptyFrame(Math.max(n, this.out.rho.length * 2, 16))
    const out = this.out
    out.sprites = [...residents, ...travellers, ...swarms, ...walls, ...trails]
    for (let i = 0; i < n; i++) {
      const s = out.sprites[i]
      out.rho[i] = rhoOf(s)
      out.lights[i] = s.lights
      out.cls[i] = s.n
      out.family[i] = FAMILIES.indexOf(s.family)
      out.side[i] = SIDES.indexOf(s.side)
      out.hue[i] = s.hue
      out.size[i] = s.size
      out.show[i] = 1
    }
    this.placeOffsets()
  }

  /** Each slot's home base less the view's gibson: when the view moves or the sprites change, never per frame. */
  private placeOffsets(): void {
    const list = this.out.sprites
    const n = list.length
    if (this.offsets.length < n * 3) this.offsets = new Float64Array(Math.max(n * 3, this.offsets.length * 2))
    const at = this.at
    if (!at) return
    for (let i = 0; i < n; i++) {
      const s = list[i]
      this.offsets[i * 3] = Number(s.bx - at.x)
      this.offsets[i * 3 + 1] = Number(s.by - at.y)
      this.offsets[i * 3 + 2] = Number(s.bz - at.z)
    }
  }
}
