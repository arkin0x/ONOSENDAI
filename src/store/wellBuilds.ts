/**
 * wellBuilds.ts - the `?wellbuild=1` sandbox: building on a gravity well's curved surface (WELL-BUILDING-SHEET.md §9
 * steps 1 and 2; the owner's ruling of 2026-12-29: "let's go for the curved surface design only"). Preview hosts only
 * (lib/wellGrid/switch.ts), and the origin is a sandbox for good once it is on: nothing at all is sent from it.
 *
 * | Part | What it does |
 * |---|---|
 * | the well | a ready-made placed well of 32 cores (core radius 32) planted under you as the page loads, in your room, kept where it is in this device's storage while you stay in that room |
 * | the grid | lib/wellGrid: the cube-sphere grid of rules 1 and 2, one shell (8 layers on a 32 core) |
 * | the builds | each well's cells, kept in this device's storage only, keyed by the well id W and the cell (`f:i:j:k`): stored relative to the core's centre, in its frame |
 * | place, mine | TERRAIN's PLACE and MINE, aimed by the exact ray walk in the well frame (scene/TerrainLayer.tsx asks wellAimAt first): a block from the hotbar into the cell before the face hit, taken from the bag as PLACE takes it; MINE takes a built cell back into the bag. The core is never dug |
 * | a shard | a shard in hand is set on the cell, standing on the well's local up there, in the same frame (scene/WellBuilds.tsx); kept by the cell its origin is in, which may be in shell -1 under the ground, settled so its lowest point is nearest the aimed cell's floor, within half a layer; the entry alone places it, the same on every device (lib/wellGrid/shardPose.ts settleOrigin; owner and coordinator, 2027-01-01) |
 * | walking | the walker's step (lib/gravityWell/wellWalk.ts) asks wellBuildsHook: it stands on a cell's outer sphere and stops at its side planes (lib/wellGrid/collide.ts); standing on a build is standing on its well, so a wild well's build carries you (rule 4) |
 * | step 2 | a moving copy of a real wild well with a 16 core, planted near the start (for this page load only), its builds kept by the real well's W: drawn at the core's place now plus their offset |
 *
 * PUBLISHING WAITS FOR THE OWNER'S SPEC RULING (WELL-SURFACE-SPEC-DRAFT.md, rule 3: kind 33339 at a new address). Until
 * he rules, nothing here builds an event, signs, or touches a relay: no events, no relays, this device only.
 */

import { create } from 'zustand'
import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { TICKS_PER_UNIT, type ShardModel } from 'sno-core/shards'
import { placedBounds, type Placed } from 'sno-core/parts'
import { positionHex } from '../lib/events'
import { cellOf, gridOf, inLayers, rayWalk, sameCell, type Cell, type RayHit, type WellGrid } from '../lib/wellGrid/wellGrid'
import { bodyIn, roomOver, snapToBuild, sweepBuilds } from '../lib/wellGrid/collide'
import { BODY_ROOM, keepRoom } from '../lib/wellGrid/bodyRoom'
import { buriedFrom, facingSpin, lowestOf, lowestSeat, modelPoints, seatCell, settleLayers, settleOrigin, shardLayer, shardSpin, wellShardMatrix } from '../lib/wellGrid/shardPose'
import { firstShardWall, insideShardWalls, poseShardWall, shardStepOnto, snapShardWalls, sweepShardWalls, type ShardWall } from '../lib/wellGrid/shardWalls'
import { wallMesh, withAuthoredConstrain, type WallMesh } from '../lib/walkConstrain'
import { offsetCell, type WellLook, type WellOffset } from '../lib/wellGrid/wellStep'
import { placedWellId, wildWellId } from '../lib/wellGrid/wellKey'
import { wellBuildOn } from '../lib/wellGrid/switch'
import type { AppliedWell, V3, WellField } from '../lib/gravityWell/wellField'
import type { WellBuildsHook } from '../lib/gravityWell/wellWalk'
import { CORE_BLOCK } from '../lib/gravityWell/wellRules'
import { TIERS, recentred, stateAt, wellOf, type WildWell } from '../lib/wildWells/wildWells'
import { blockKind } from '../lib/terrain/blocks'
import { crafted } from '../lib/materials/craft/cells'
import { isAurora, isQuarry, placeable } from '../lib/terrain/terrainDb'
import { isFlareSlot } from '../lib/flare/flareItem'
import { heldInHand } from '../lib/terrain/hotbarSlots'
import { CURSOR_REACH } from '../lib/terrain/world'
import { AIR_OCCUPIED, airProblem, clampAirDistance } from '../lib/terrain/airPlace'
import { sfx } from '../lib/sfx'
import { useCyberspace } from './useCyberspace'
import { useTerrain } from './useTerrain'
import { wellField, wellHold, wellWalker } from './wellHold'
import { wildClock } from './wildClock'

/** The sandbox well's cores: a 32-core well, core radius 32 (the sheet's first slice). */
/** The sandbox well's core radius: 32, or ?wellcore= (a power of two, 1 to 256): every well size is buildable (DECK-0014 §3.2). */
export const SANDBOX_CORES = ((): number => {
  try {
    const v = Number(new URLSearchParams(globalThis.location?.search ?? '').get('wellcore'))
    return gridOf(v) ? v : 32
  } catch { return 32 }
})()
/** How far over the core's top you start, gibsons: you come down onto it. */
const START_OVER = 2
/** A wild copy's core is kept at least this far from the placed core along its whole orbit, gibsons (the two cores, their layers, and room to walk between). */
const WILD_CLEAR = 96

/** One well of the sandbox. */
export interface SandboxWell {
  /** Its key in the walk's field. */
  key: string
  /** W: the well id its builds are kept by (lib/wellGrid/wellKey.ts). */
  id: string
  plane: Plane
  cores: number
  grid: WellGrid
  /** A placed well: the gibson its centre is the middle of. */
  at: Position
  /** A wild copy: the copy (moving), and which member. Null for the placed one. */
  wild: WildWell | null
  member: 0 | 1
}

/** One well's builds: block ids and shards by cell. */
export interface Builds {
  blocks: Map<string, number>
  shards: Map<string, string>
  /** Each standing shard's spin (lib/wellGrid/shardPose.ts), whole degrees; a shard missing here stands at 0. */
  spins: Map<string, number>
  /** Each shard's size, as the world's (the deploy's SCALE, a model unit 2^unit gibsons): 0, its own, is not kept. */
  units: Map<string, number>
  /**
   * The shards kept before origins were (2027-01-01), by key: each is its own seat, and is drawn with its lowest point on
   * its cell's floor, as then. Every other shard is drawn from its origin, the key, and nothing else: the stored entry
   * alone places it, the same on every device; its seat follows from it (seatKeyOf).
   */
  lifted: Set<string>
}

export interface WellBuildsState {
  wells: SandboxWell[]
  /** Counted up whenever any well's builds change: what the drawing redraws by. */
  version: number
}

export const useWellBuilds = create<WellBuildsState>(() => ({ wells: [], version: 0 }))

const PLACED_KEY = 'onosendai:well-build:placed'
const CELLS_KEY = (W: string): string => `onosendai:well-build:cells:${W}`

export const cellKey = (c: Cell): string => `${c.f}:${c.i}:${c.j}:${c.k}`

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}

const built = new Map<string, Builds>()

/** A well's builds, read from this device's storage the first time. */
export function buildsOf(W: string): Builds {
  let b = built.get(W)
  if (b) return b
  b = { blocks: new Map(), shards: new Map(), spins: new Map(), units: new Map(), lifted: new Set() }
  try {
    const raw = JSON.parse(storage()?.getItem(CELLS_KEY(W)) ?? 'null') as { v?: number; blocks?: Record<string, number>; shards?: Record<string, string>; spins?: Record<string, number>; units?: Record<string, number>; lifted?: string[]; sinks?: Record<string, number> } | null
    for (const [k, v] of Object.entries(raw?.blocks ?? {})) if (/^\d:\d+:\d+:\d+$/.test(k) && Number.isInteger(v) && v > 0 && v < 255) b.blocks.set(k, v)
    // A shard's origin may be under the ground, in shell -1 (k -32 to -1); a block never.
    for (const [k, v] of Object.entries(raw?.shards ?? {})) if (/^\d:\d+:\d+:-?\d+$/.test(k) && Number(k.split(':')[3]) >= -32 && typeof v === 'string' && v.length < 256) b.shards.set(k, v)
    for (const [k, v] of Object.entries(raw?.spins ?? {})) if (b.shards.has(k) && Number.isInteger(v) && v >= 0 && v < 360) b.spins.set(k, v)
    for (const [k, v] of Object.entries(raw?.units ?? {})) if (b.shards.has(k) && Number.isInteger(v) && Math.abs(v) <= 16) b.units.set(k, v)
    if (raw?.v === 2) {
      for (const k of Array.isArray(raw.lifted) ? raw.lifted : []) if (typeof k === 'string' && b.shards.has(k) && Number(k.split(':')[3]) >= 0) b.lifted.add(k)
    } else {
      // Kept before this form: one with a seat kept (this morning's sandbox) is drawn from its origin; one without was
      // kept before origins were, and keeps its lift; one under the ground without a seat was never made.
      const seated = raw?.sinks ?? {}
      for (const k of [...b.shards.keys()]) {
        if (k in seated) continue
        if (Number(k.split(':')[3]) < 0) { b.shards.delete(k); b.spins.delete(k); b.units.delete(k) } else b.lifted.add(k)
      }
    }
  } catch { /* none kept */ }
  built.set(W, b)
  return b
}

/** A shard's lowest point over its origin at size `unit`, along its own up (gibsons), by model; null without points. */
const lows = new WeakMap<ShardModel, Map<number, number | null>>()
function lowOf(model: ShardModel, unit: number): number | null {
  let m = lows.get(model)
  if (!m) { m = new Map(); lows.set(model, m) }
  if (m.has(unit)) return m.get(unit) ?? null
  const pts = modelPoints(model.vertices, 2 ** unit, TICKS_PER_UNIT, axesBox(model))
  const low = pts.length ? lowestOf(pts) : null
  m.set(unit, low)
  return low
}

/** A model's bounds in its own axes when it has no points of its own (its parts'): placedBounds is in the drawn frame, z flipped. */
function axesBox(model: ShardModel): { min: number[]; max: number[] } | null {
  if (model.vertices.length) return null
  const b = placedBounds(model, [])
  return b ? { min: [b.min[0], b.min[1], -b.max[2]], max: [b.max[0], b.max[1], -b.min[2]] } : null
}

/**
 * The key of the seat of the shard kept under `key` in well W (the cell it was placed into): its origin's layer less
 * settleLayers, from the stored entry and its model alone (the key itself for one lifted), held to the ground cell over a seat under the ground.
 */
function seatKeyOf(W: string, b: Builds, key: string): string {
  if (b.lifted.has(key)) return key
  const [f, i, j, k] = key.split(':')
  const id = b.shards.get(key)
  const model = id ? shardModelOf(id) : null
  const g = useWellBuilds.getState().wells.find((w) => w.id === W)?.grid
  const low = model && g ? lowOf(model, b.units.get(key) ?? 0) : null
  const n = low !== null && g ? settleLayers(g, low) : 0
  // A seat nudged under the ground is met at the ground cell over it, where its body comes out (shardPose.ts seatCell).
  return `${f}:${i}:${j}:${Math.max(0, Number(k) - n)}`
}

/** The seats of a well's shards, seat key to origin key: made again when its builds, its models or the parts change. */
const seatsFor = new Map<string, { stamp: string; models: unknown; seats: Map<string, string> }>()
function seatsOf(W: string, b: Builds): Map<string, string> {
  const stamp = `${useWellBuilds.getState().version}:${partsVersion}:${b.shards.size}:${useWellBuilds.getState().wells.length}`
  const models = wellPending.stamp()
  const held = seatsFor.get(W)
  if (held && held.stamp === stamp && held.models === models) return held.seats
  const seats = new Map<string, string>()
  for (const key of b.shards.keys()) seats.set(seatKeyOf(W, b, key), key)
  seatsFor.set(W, { stamp, models, seats })
  return seats
}

/** The key of the shard seated in the cell keyed `key` of well W (the cell it was placed into), or undefined. */
function seatedIn(W: string, b: Builds, key: string): string | undefined {
  return seatsOf(W, b).get(key)
}

/** The key of the shard seated in cell `c` of well W (the cell it was placed into), or null. */
export function shardSeatedAt(W: string, c: Cell): string | null {
  return seatedIn(W, buildsOf(W), cellKey(seatCell(c))) ?? null
}

function keep(W: string): void {
  const b = buildsOf(W)
  try { storage()?.setItem(CELLS_KEY(W), JSON.stringify({ v: 2, blocks: Object.fromEntries(b.blocks), shards: Object.fromEntries(b.shards), spins: Object.fromEntries([...b.spins].filter(([k, v]) => v !== 0 && b.shards.has(k))), units: Object.fromEntries([...b.units].filter(([k, v]) => v !== 0 && b.shards.has(k))), lifted: [...b.lifted].filter((k) => b.shards.has(k)) })) } catch { /* private mode: this visit's own */ }
  useWellBuilds.setState((s) => ({ version: s.version + 1 }))
}

/** Whether a cell of a well holds a block (a shard stands in its cell without filling it). */
export function solidAt(W: string, f: number, i: number, j: number, k: number): boolean {
  return buildsOf(W).blocks.has(`${f}:${i}:${j}:${k}`)
}

const solidFor = new Map<string, (f: number, i: number, j: number, k: number) => boolean>()
/** The solid test of a well's builds, made once a well. */
function solidOf(W: string): (f: number, i: number, j: number, k: number) => boolean {
  let s = solidFor.get(W)
  if (!s) { const b = buildsOf(W); s = (f, i, j, k) => b.blocks.has(`${f}:${i}:${j}:${k}`); solidFor.set(W, s) }
  return s
}
/** What the aim stops at: blocks and shards. */
function aimSolidOf(W: string): (f: number, i: number, j: number, k: number) => boolean {
  const b = buildsOf(W)
  return (f, i, j, k) => { const key = `${f}:${i}:${j}:${k}`; return b.blocks.has(key) || seatedIn(W, b, key) !== undefined }
}

// ---------------------------------------------------------------------------
// THE WELLS

const roomOf = (p: Position): string => `${p.x >> 12n},${p.y >> 12n},${p.z >> 12n}`

/** The placed sandbox well for a walker at `at`: the one kept, while it is in the walker's room and plane; else a new one under them. */
export function placedFor(at: Position, plane: Plane, kept: { at: Position; plane: Plane } | null): Position {
  if (kept && kept.plane === plane && roomOf(kept.at) === roomOf(at)) return kept.at
  const r = BigInt(SANDBOX_CORES)
  // Under the walker, its top START_OVER below the feet; held inside the room (a placed well pulls in its own room alone).
  const room = { x: (at.x >> 12n) << 12n, y: (at.y >> 12n) << 12n, z: (at.z >> 12n) << 12n }
  const clamp = (v: bigint, base: bigint): bigint => {
    const lo = base + r + 4n, hi = base + 4095n - r - 4n
    return v < lo ? lo : v > hi ? hi : v
  }
  return { x: clamp(at.x, room.x), y: clamp(at.y - r - BigInt(START_OVER), room.y), z: clamp(at.z, room.z) }
}

function readKept(): { at: Position; plane: Plane } | null {
  try {
    const v = JSON.parse(storage()?.getItem(PLACED_KEY) ?? 'null') as { x: string; y: string; z: string; plane: number } | null
    if (!v) return null
    return { at: { x: BigInt(v.x), y: BigInt(v.y), z: BigInt(v.z) }, plane: (v.plane === 1 ? 1 : 0) as Plane }
  } catch { return null }
}
function writeKept(at: Position, plane: Plane): void {
  try { storage()?.setItem(PLACED_KEY, JSON.stringify({ x: at.x.toString(), y: at.y.toString(), z: at.z.toString(), plane })) } catch { /* none */ }
}

/** The field key of a moving copy: its W and the region base it was moved to. */
export const copyKey = (W: string, copy: Pick<WildWell, 'bx' | 'by' | 'bz'>): string => `wellbuild:${W}@${copy.bx},${copy.by},${copy.bz}`

/** The placed sandbox well at `at`. */
export function placedWell(at: Position, plane: Plane): SandboxWell {
  const id = placedWellId(positionHex(at, plane), SANDBOX_CORES)
  return { key: `wellbuild:${id}`, id, plane, cores: SANDBOX_CORES, grid: gridOf(SANDBOX_CORES)!, at, wild: null, member: 0 }
}

/**
 * Step 2: a real small wild well with a 16 core (the least buildable size), single, from the small regions round
 * `near`, moved whole so its core passes the start now and stays WILD_CLEAR clear of the placed core along its orbit.
 * Null when none is found.
 */
export function wildCopyNear(near: Position, placed: Position, plane: Plane, t: number, rings = 4): SandboxWell | null {
  const T = TIERS[0]
  const s = BigInt(T.n)
  const rx = near.x >> s, ry = near.y >> s, rz = near.z >> s
  let real: WildWell | null = null
  for (let r = 0; r <= rings && !real; r++) {
    const R = BigInt(r)
    for (let i = -R; i <= R && !real; i++) for (let j = -R; j <= R && !real; j++) for (let l = -R; l <= R && !real; l++) {
      if (i !== -R && i !== R && j !== -R && j !== R && l !== -R && l !== R) continue
      const ax = rx + i, ay = ry + j, az = rz + l
      if (ax < 0n || ay < 0n || az < 0n) continue
      const w = wellOf(0, ax << s, ay << s, az << s, plane)
      if (w && gridOf(w.core) && !w.pair) real = w
    }
  }
  if (!real) return null
  const p = new Float64Array(6), v = new Float64Array(6)
  // Tried along a few ways out from the start, nearest first, until its orbit keeps clear of the placed core.
  const ways: Array<[number, number, number]> = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1]]
  for (const dist of [80, 120, 180, 260, 400]) {
    for (const [wx, wy, wz] of ways) {
      const l = Math.hypot(wx, wy, wz)
      const at = { x: near.x + BigInt(Math.round((wx / l) * dist)), y: near.y + BigInt(Math.round((wy / l) * dist)), z: near.z + BigInt(Math.round((wz / l) * dist)) }
      const copy = recentred(real, at.x, at.y, at.z, t)
      // Its whole orbit, the ellipse's turning included: sampled over one turn of it.
      const ox = Number(copy.bx - placed.x) - 0.5, oy = Number(copy.by - placed.y) - 0.5, oz = Number(copy.bz - placed.z) - 0.5
      let least = Infinity
      const span = Math.abs(copy.Pp) * 1000
      for (let q = 0; q < 2400; q++) {
        stateAt(copy, t + (span * q) / 2400, p, v)
        least = Math.min(least, Math.hypot(ox + p[0], oy + p[1], oz + p[2]))
      }
      if (least < WILD_CLEAR + SANDBOX_CORES + copy.core) continue
      const id = wildWellId(real.id, 0)
      // Its field key names where it was moved to: the field keeps a slot by its key, so a copy moved elsewhere is a new well to it.
      return { key: copyKey(id, copy), id, plane, cores: copy.core, grid: gridOf(copy.core)!, at: { x: copy.bx, y: copy.by, z: copy.bz }, wild: copy, member: 0 }
    }
  }
  return null
}

/** The sandbox's wells as the walk's field applies them: at once, at full strength. */
export function appliedOf(wells: readonly SandboxWell[]): AppliedWell[] {
  return wells.map((w) => w.wild
    ? { key: w.key, at: { x: w.wild.bx, y: w.wild.by, z: w.wild.bz }, plane: w.plane, cores: w.cores, strength: 1, instant: true, move: { orbit: w.wild, member: w.member } }
    : { key: w.key, at: w.at, plane: w.plane, cores: w.cores, strength: 1, instant: true })
}

let started = false
let plantedRoom = ''
const unsubs: Array<() => void> = []

/** Plant the sandbox's wells round where you are now: the placed one, and the wild copy near it. */
function plant(): void {
  const cs = useCyberspace.getState()
  const here = cs.cursor ?? cs.position
  const plane = cs.plane
  const room = `${roomOf(here)}:${plane}`
  if (room === plantedRoom) return
  plantedRoom = room
  const at = placedFor(here, plane, readKept())
  writeKept(at, plane)
  const placed = placedWell(at, plane)
  const wells: SandboxWell[] = [placed]
  const t = wildClock.now()
  // Step 2 on the far side of the placed well's top from where you start, clear of it.
  const copy = wildCopyNear({ x: at.x, y: at.y + BigInt(SANDBOX_CORES), z: at.z }, at, plane, t)
  if (copy) wells.push(copy)
  useWellBuilds.setState({ wells })
  wellField.setSandbox(appliedOf(wells), performance.now())
  wellField.tick(t)
}

/** Start the sandbox, once, with the switch on: the wells planted, the walker's step told of the builds. */
export function startWellBuild(): void {
  if (started || !wellBuildOn()) return
  started = true
  wellHold.builds = wellBuildsHook
  plant()
  // Planted again under you only when you are in another room (the chain read after the page loads can move you).
  unsubs.push(useCyberspace.subscribe((s, b) => { if (s.cursor !== b.cursor || s.plane !== b.plane) plant() }))
}

/** For tests: everything forgotten. */
export function resetWellBuildForTest(): void {
  for (const u of unsubs.splice(0)) u()
  started = false
  plantedRoom = ''
  built.clear()
  models = null
  shardMemo = null
  resetWellNudge()
  solidFor.clear()
  wellHold.builds = null
  wellField.setSandbox([], performance.now())
  useWellBuilds.setState({ wells: [], version: 0 })
  wallsFor.clear()
  seatsFor.clear()
}

// ---------------------------------------------------------------------------
// WALKING (rule 7): the walker's step asks this, each substep, in gibsons from its anchor's middle.

const C = new Float64Array(3)
const A = new Float64Array(3)
const B = new Float64Array(3)

function wellsInPlane(plane: number): SandboxWell[] {
  return useWellBuilds.getState().wells.filter((w) => w.plane === plane)
}

/**
 * Whether a walker meets well `w`'s builds (WELL-SURFACE-SPEC-DRAFT.md §7): a well that holds still always; a moving
 * one only while it carries the walker (`carrier`, its field key). Another wild well's builds pass through it.
 */
function metBy(field: WellField, i: number, w: SandboxWell, carrier: string): boolean {
  return !field.isMoving(i) || w.key === carrier
}

export const wellBuildsHook: WellBuildsHook = {
  sweep(field: WellField, plane: number, p0: V3, p: V3, v: V3, grounded: boolean, n: V3, carrier: string): number {
    let on = -1
    for (const w of wellsInPlane(plane)) {
      const i = field.slotOf(w.key)
      if (i < 0 || !field.standing(i) || !metBy(field, i, w, carrier) || !field.centreOf(i, C)) continue
      const b = buildsOf(w.id)
      if (b.blocks.size === 0 && b.shards.size === 0) continue
      // Far from its layers: nothing to meet.
      const g = w.grid
      const dx = p[0] - C[0], dy = p[1] - C[1], dz = p[2] - C[2]
      if (Math.sqrt(dx * dx + dy * dy + dz * dz) > g.top + 3 + shardReach(w)) continue
      A[0] = p0[0] - C[0]; A[1] = p0[1] - C[1]; A[2] = p0[2] - C[2]
      B[0] = dx; B[1] = dy; B[2] = dz
      if (b.blocks.size > 0 && sweepBuilds(g, solidOf(w.id), A, B, v, grounded, n)) on = i
      // Its still shards' faces, as the world's shards' (lib/wellGrid/shardWalls.ts): a step up is one layer, as a block's.
      const walls = shardWallsOf(w)
      if (walls.length && sweepShardWalls(walls, A, B, v, grounded || on === i, n, g.h * 1.02, g.r)) on = i
      // The walker's width: BODY_ROOM off every face round it, the same every way (lib/wellGrid/bodyRoom.ts).
      keepBodyRoom(w, walls, B, v, grounded || on === i)
      p[0] = B[0] + C[0]; p[1] = B[1] + C[1]; p[2] = B[2] + C[2]
    }
    return on
  },
  snap(field: WellField, plane: number, p: V3, gap: number, n: V3, carrier: string): number {
    for (const w of wellsInPlane(plane)) {
      const i = field.slotOf(w.key)
      if (i < 0 || !field.standing(i) || !metBy(field, i, w, carrier) || !field.centreOf(i, C)) continue
      const b = buildsOf(w.id)
      if (b.blocks.size === 0 && b.shards.size === 0) continue
      B[0] = p[0] - C[0]; B[1] = p[1] - C[1]; B[2] = p[2] - C[2]
      if (!(b.blocks.size > 0 && snapToBuild(w.grid, solidOf(w.id), B, gap, n))) {
        const walls = shardWallsOf(w)
        if (!walls.length || !snapShardWalls(walls, B, gap, n)) continue
      }
      p[0] = B[0] + C[0]; p[1] = B[1] + C[1]; p[2] = B[2] + C[2]
      return i
    }
    return -1
  },
}

const roomAt = { w: null as SandboxWell | null, walls: [] as readonly ShardWall[], p: null as Float64Array | number[] | null, grounded: false }
const ROOM_SPAN = BODY_ROOM + 1.2

/** What the walker at roomAt.p meets along a level ray (lib/wellGrid/bodyRoom.ts RoomProbe): a block or a shard face, never one it would step onto. */
function roomProbe(o: readonly number[], d: readonly number[], reach: number, height: number): number {
  const w = roomAt.w!, p = roomAt.p!, g = w.grid
  let best = NaN
  const b = buildsOf(w.id)
  if (b.blocks.size > 0) {
    const solid = solidOf(w.id)
    const hit = rayWalk(g, o as [number, number, number], d as [number, number, number], reach, solid, false)
    if (hit && hit.through !== 'start') {
      const c = hit.cell
      const rise = g.r + (c.k + 1) * g.h - Math.hypot(p[0], p[1], p[2])
      // A single layer with room over it, stood beside: a step, as the sweep climbs it.
      const step = roomAt.grounded && hit.through === 'side' && rise <= g.h * 1.02 + 1e-4 && roomOver(g, solid, c.f, c.i, c.j, c.k)
      if (!step) best = hit.t
    }
  }
  if (roomAt.walls.length) {
    const hit = firstShardWall(roomAt.walls, o, [d[0] * reach, d[1] * reach, d[2] * reach])
    if (hit) {
      const t = hit.s * reach
      const step = roomAt.grounded && height < g.h * 1.02 && shardStepOnto(roomAt.walls, p, d, t, g.h * 1.02)
      if (!step && !(t >= best)) best = t
    }
  }
  return best
}

function roomInside(p: Float64Array | number[]): boolean {
  const w = roomAt.w!
  return (buildsOf(w.id).blocks.size > 0 && bodyIn(w.grid, solidOf(w.id), p)) || (roomAt.walls.length > 0 && insideShardWalls(roomAt.walls, p))
}

/** Whether a build of well `w` stands near the walker at `p` (its frame): a block in the cells round it, or a shard's box. */
function buildNear(w: SandboxWell, walls: readonly ShardWall[], p: Float64Array | number[]): boolean {
  for (const s of walls) {
    if (p[0] > s.min[0] - ROOM_SPAN && p[0] < s.max[0] + ROOM_SPAN && p[1] > s.min[1] - ROOM_SPAN && p[1] < s.max[1] + ROOM_SPAN && p[2] > s.min[2] - ROOM_SPAN && p[2] < s.max[2] + ROOM_SPAN) return true
  }
  const b = buildsOf(w.id)
  if (b.blocks.size === 0) return false
  const g = w.grid
  const r = Math.hypot(p[0], p[1], p[2])
  if (r - g.r > g.layers * g.h + ROOM_SPAN) return false
  const c = cellOf(g, p[0], p[1], p[2])
  const reach = Math.ceil(ROOM_SPAN / Math.min(g.h, (g.r * Math.PI) / 2 / g.N)) + 1
  for (let di = -reach; di <= reach; di++) for (let dj = -reach; dj <= reach; dj++) {
    const i = c.i + di, j = c.j + dj
    if (i < 0 || j < 0 || i >= g.N || j >= g.N) return true
    for (let k = Math.max(0, c.k - 1); k <= Math.min(g.layers - 1, c.k + 2); k++) if (b.blocks.has(`${c.f}:${i}:${j}:${k}`)) return true
  }
  return false
}

/** The walker at `p` (well `w`'s frame) held BODY_ROOM off its builds, level (lib/wellGrid/bodyRoom.ts keepRoom). */
function keepBodyRoom(w: SandboxWell, walls: readonly ShardWall[], p: Float64Array | number[], v: V3, grounded: boolean): void {
  if (!buildNear(w, walls, p)) return
  roomAt.w = w; roomAt.walls = walls; roomAt.p = p; roomAt.grounded = grounded
  keepRoom(p, v, roomProbe, roomInside)
  roomAt.w = null; roomAt.p = null; roomAt.walls = []
}

// ---------------------------------------------------------------------------
// STILL SHARDS' WALLS: each shard on a well stops a walker by its own faces, as in the world (owner, 2027-01-01).

/** Each model's walls, made once (lib/walkConstrain.ts wallMesh), its placed objects' added once they resolve. */
const meshFor = new WeakMap<ShardModel, { mesh: WallMesh }>()
/** Bumped when a model's placed objects resolve: the posed walls are made again. */
let partsVersion = 0

/** A model's walls: its own faces at once, with its placed objects' once they are known. As it publishes (OPAQUE by default). */
function meshOf(model: ShardModel): WallMesh {
  const held = meshFor.get(model)
  if (held) return held.mesh
  const m = withAuthoredConstrain(model)
  const e = { mesh: wallMesh(m, []) }
  meshFor.set(model, e)
  if (m.parts?.length) {
    void wellPending.partsOf(m).then((placed) => {
      if (!placed.length) return
      e.mesh = wallMesh(m, placed)
      partsVersion++
    }).catch(() => { /* its own faces only */ })
  }
  return e.mesh
}

const wallsFor = new Map<string, { stamp: string; models: unknown; walls: ShardWall[]; reach: number }>()

/**
 * The still shards' walls on well `w`, posed where each is drawn (scene/WellBuilds.tsx: its standing frame, its size,
 * its origin on the foot, or an older one's lowest point on its cell's floor), made again only when a build, a
 * workshop shard or a model's placed objects change.
 */
export function shardWallsOf(w: SandboxWell): ShardWall[] {
  const b = buildsOf(w.id)
  if (b.shards.size === 0) return []
  const stamp = `${useWellBuilds.getState().version}:${partsVersion}:${b.shards.size}`
  const models = wellPending.stamp()
  const held = wallsFor.get(w.id)
  if (held && held.stamp === stamp && held.models === models) return held.walls
  const walls: ShardWall[] = []
  let reach = 0
  for (const [key, id] of b.shards) {
    const model = shardModelOf(id)
    if (!model) continue
    const [f, i, j, k] = key.split(':').map(Number)
    const unit = b.units.get(key) ?? 0
    const s = 2 ** unit
    const mesh = meshOf(model)
    // Drawn with its origin on the foot; one kept before origins were (lifted) with its lowest point on its floor.
    let lift = 0
    if (b.lifted.has(key)) {
      const box = placedBounds(model, [])
      lift = box && Number.isFinite(box.min[1]) ? -box.min[1] * s : 0
    }
    const wall = poseShardWall(mesh, wellShardMatrix(w.grid, { f, i, j, k }, b.spins.get(key) ?? 0), lift, s)
    if (!wall) continue
    walls.push(wall)
    for (const q of [...wall.min, ...wall.max]) reach = Math.max(reach, Math.abs(q) - w.grid.top)
  }
  wallsFor.set(w.id, { stamp, models, walls, reach })
  return walls
}

/** How far past a well's top layer its shards reach, gibsons (0 for none): the walker and camera ask that far out. */
function shardReach(w: SandboxWell): number {
  if (buildsOf(w.id).shards.size === 0) return 0
  shardWallsOf(w)
  return Math.max(0, wallsFor.get(w.id)?.reach ?? 0)
}

// ---------------------------------------------------------------------------
// AIM, PLACE AND MINE: TERRAIN's, in the well frame.

/** What the cross points at on a well now (scene/TerrainLayer.tsx writes it each frame). */
export interface WellAim {
  well: SandboxWell
  hit: RayHit
  /** The cell PLACE would fill (the one before the face hit), or null. */
  target: Cell | null
  /**
   * Open-air PLACE (wellAirAt): nothing was met along the ray, and `target` is the cell at arm's length. `hit` then
   * names that same open cell (through 'start', no face): nothing is outlined and MINE takes nothing there.
   */
  air?: boolean
  /** The way the cross looks, a unit vector in the well's axes (the field's): a shard's default facing (shardPose.ts facingSpin). */
  look?: readonly [number, number, number]
}
export const wellAim: { now: WellAim | null } = { now: null }
/**
 * The build cursor's cell on a sandbox well while a shard is lined up (VIEW's cursor in third person, MAIN's aim when the
 * cross meets no cell): written each frame by scene/TerrainLayer.tsx, null when it is not inside a well's height.
 */
export const wellCursor: { now: WellAim | null } = { now: null }
/**
 * The camera's way in the field's axes (the wells' own), written each frame by scene/TerrainLayer.tsx while a shard is
 * lined up: what the placing cursor's arrows step by on a well (lib/wellGrid/wellStep.ts).
 */
export const wellLook: WellLook & { forward: [number, number, number]; right: [number, number, number]; up: [number, number, number] } = { forward: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0] }

/**
 * The placing cursor's arrows on a well (store/wellShardTurn.ts wellStepHook), in the well face's own frame:
 *
 * | Where | What an arrow does |
 * |---|---|
 * | MAIN (the cards over GO) | adds a step to `off`, held over the cross's cell as the world's MAIN holds its own over the cross (store/cursorStep.ts): it follows the look at that offset until the cards close |
 * | VIEW | moves `held`, the cell itself, as VIEW's cursor stays where it is put |
 *
 * `mode` names which; a switch between them, or the cards closing, starts again from the cross or the cursor.
 */
export const wellNudge: { off: WellOffset; held: { key: string; cell: Cell; cursor: Position } | null; mode: 'main' | 'view' | null; version: number } = {
  off: { away: 0, right: 0, up: 0 }, held: null, mode: null, version: 0,
}
/** The arrows' steps on wells forgotten (the cards closed, or opened anew). */
export function resetWellNudge(): void {
  if (wellNudge.mode === null && wellNudge.held === null && !wellNudge.off.away && !wellNudge.off.right && !wellNudge.off.up) return
  wellNudge.off = { away: 0, right: 0, up: 0 }
  wellNudge.held = null
  wellNudge.mode = null
  wellNudge.version++
}

const samePos = (a: Position, b: Position): boolean => a.x === b.x && a.y === b.y && a.z === b.z

/** An aim at cell `c` of well `w` placed by the arrows: a cell of the well's height, met by nothing (as the air's). */
const steppedAim = (w: SandboxWell, c: Cell, look: readonly [number, number, number] | undefined): WellAim =>
  ({ well: w, hit: { cell: c, prev: null, t: 0, normal: [0, 0, 0], through: 'start', core: false }, target: c, air: true, look: look ?? [wellLook.forward[0], wellLook.forward[1], wellLook.forward[2]] })

let shardMemo: { a: WellAim | null; c: WellAim | null; v: number; out: WellAim | null } | null = null

/**
 * Where a lined-up shard goes on a well now: the cross's cell in MAIN, else the build cursor's (wellCursor), with the
 * arrows' steps on top (wellNudge), or null.
 */
export function wellShardAim(): WellAim | null {
  const a = wellAim.now, c = wellCursor.now
  if (shardMemo && shardMemo.a === a && shardMemo.c === c && shardMemo.v === wellNudge.version) return shardMemo.out
  const base = a && a.target ? a : c
  let out = base
  const cs = useCyberspace.getState()
  const mode = cs.placeAim !== null ? 'main' : 'view'
  // Steps made in the other mode are not this one's.
  if (wellNudge.mode !== null && wellNudge.mode !== mode) resetWellNudge()
  const h = wellNudge.held
  // VIEW's held cell, while the cursor is where its last step put it; moved by anything else, the cursor's cell again.
  if (h && !samePos(h.cursor, cs.cursor)) resetWellNudge()
  const w = wellNudge.held ? useWellBuilds.getState().wells.find((x) => x.key === wellNudge.held!.key) : undefined
  if (wellNudge.held && w) out = steppedAim(w, wellNudge.held.cell, base?.look)
  else if (base && base.target && (wellNudge.off.away || wellNudge.off.right || wellNudge.off.up)) out = steppedAim(base.well, offsetCell(base.well.grid, base.target, wellNudge.off, wellLook, linedLowestSeat(base.well.grid)), base.look)
  shardMemo = { a, c, v: wellNudge.version, out }
  return out
}

/** A sandbox well's centre, in the field's frame (a cell d spans d to d + 1 from `origin`), into `out`. */
export function centreInField(w: SandboxWell, origin: Position, out: [number, number, number]): [number, number, number] {
  if (w.wild) {
    const p = new Float64Array(6), v = new Float64Array(6)
    stateAt(w.wild, wildClock.now(), p, v)
    const j = 3 * w.member
    out[0] = Number(w.wild.bx - origin.x) + p[j]
    out[1] = Number(w.wild.by - origin.y) + p[j + 1]
    out[2] = Number(w.wild.bz - origin.z) + p[j + 2]
    return out
  }
  out[0] = Number(w.at.x - origin.x) + 0.5
  out[1] = Number(w.at.y - origin.y) + 0.5
  out[2] = Number(w.at.z - origin.z) + 0.5
  return out
}

const cScratch: [number, number, number] = [0, 0, 0]

/**
 * The nearest well build (or bare core) along the ray from `from` along `toward` (the field's frame), within TERRAIN's
 * reach (CURSOR_REACH), in `plane`: null when none. Exact: lib/wellGrid rayWalk in each well's frame.
 */
export function wellAimAt(origin: Position, plane: number, from: { x: number; y: number; z: number }, toward: { x: number; y: number; z: number }): WellAim | null {
  if (!wellBuildOn()) return null
  const l = Math.hypot(toward.x, toward.y, toward.z)
  if (!(l > 0)) return null
  const d: [number, number, number] = [toward.x / l, toward.y / l, toward.z / l]
  let best: WellAim | null = null
  for (const w of wellsInPlane(plane)) {
    centreInField(w, origin, cScratch)
    const o: [number, number, number] = [from.x - cScratch[0], from.y - cScratch[1], from.z - cScratch[2]]
    if (Math.hypot(o[0], o[1], o[2]) > w.grid.top + CURSOR_REACH + 1) continue
    const hit = rayWalk(w.grid, o, d, CURSOR_REACH, aimSolidOf(w.id))
    if (!hit || hit.through === 'start') continue
    if (best && best.hit.t <= hit.t) continue
    const target = hit.prev && inLayers(w.grid, hit.prev) ? hit.prev : null
    best = { well: w, hit, target }
  }
  return best
}

// ---------------------------------------------------------------------------
// THE CAMERA: the builds as the chunk blocks (owner, 2026-12-29: "I can push into a wall and my camera sees through the
// blocks. We need to fix that so it behaves like the chunks"). The camera's own paths ask these where they ask the
// field's blocks: VIEW's room behind you and its black inside a block (scene/followRoom.ts), and the WALK eye kept out
// of the faces (scene/walkEyeRig.ts). A look only, by the same exact ray walk as the aim, in each well's frame.

const camFrom: [number, number, number] = [0, 0, 0]
const camWay: [number, number, number] = [0, 0, 0]

/**
 * How much of the segment from `from` along `way` is clear of the builds, 0 to 1 (1: none in the way, 0: it starts in
 * one). Gibsons, in the field's frame round `origin` (a cell d spans d to d + 1). Every sandbox well in `plane`: what is
 * drawn, so seen, moving or not.
 */
export function wellBuildsOpen(origin: Position, plane: number, from: readonly number[], way: readonly number[]): number {
  if (!wellBuildOn()) return 1
  const L = Math.hypot(way[0], way[1], way[2])
  if (!(L > 0)) return wellBuildAt(origin, plane, from) ? 0 : 1
  camWay[0] = way[0] / L; camWay[1] = way[1] / L; camWay[2] = way[2] / L
  let share = 1
  for (const w of wellsInPlane(plane)) {
    const b = buildsOf(w.id)
    if (b.blocks.size === 0 && b.shards.size === 0) continue
    centreInField(w, origin, cScratch)
    camFrom[0] = from[0] - cScratch[0]; camFrom[1] = from[1] - cScratch[1]; camFrom[2] = from[2] - cScratch[2]
    if (Math.hypot(camFrom[0], camFrom[1], camFrom[2]) > w.grid.top + L + shardReach(w)) continue
    if (b.blocks.size > 0) {
      const hit = rayWalk(w.grid, camFrom, camWay, L * share, solidOf(w.id), false)
      if (hit) {
        if (hit.through === 'start') return 0
        share = Math.min(share, hit.t / L)
      }
    }
    // Its still shards' faces, as the camera keeps out of the world's shards.
    const walls = shardWallsOf(w)
    if (walls.length) {
      const reach = L * share
      const hit = firstShardWall(walls, camFrom, [camWay[0] * reach, camWay[1] * reach, camWay[2] * reach])
      if (hit) share = Math.min(share, hit.s * share)
    }
  }
  return share
}

/** Whether the point `p` (the field's frame round `origin`) is inside a build of a sandbox well in `plane`. */
export function wellBuildAt(origin: Position, plane: number, p: readonly number[]): boolean {
  if (!wellBuildOn()) return false
  for (const w of wellsInPlane(plane)) {
    if (buildsOf(w.id).blocks.size === 0) continue
    centreInField(w, origin, cScratch)
    const c = cellOf(w.grid, p[0] - cScratch[0], p[1] - cScratch[1], p[2] - cScratch[2])
    if (inLayers(w.grid, c) && solidOf(w.id)(c.f, c.i, c.j, c.k)) return true
  }
  return false
}

/** Whether a sandbox well with builds stands within `reach` gibsons of its layers from `p` (the field's frame round `origin`): the camera need not ask otherwise. */
export function wellBuildsNear(origin: Position, plane: number, p: readonly number[], reach: number): boolean {
  if (!wellBuildOn()) return false
  for (const w of wellsInPlane(plane)) {
    const b = buildsOf(w.id)
    if (b.blocks.size === 0 && b.shards.size === 0) continue
    centreInField(w, origin, cScratch)
    if (Math.hypot(p[0] - cScratch[0], p[1] - cScratch[1], p[2] - cScratch[2]) < w.grid.top + reach + shardReach(w)) return true
  }
  return false
}

const airPoint: [number, number, number] = [0, 0, 0]

/**
 * TERRAIN's open-air PLACE on a well's grid (owner, 2026-12-30: "I can't do proper air placement unless I'm attaching to
 * the block or ground. needs to work in the air"): for a ray that meets nothing in reach (no build, no core, no block;
 * the caller asks), the cell at arm's length along it, `distance` blocks as world air place's ghost stands
 * (lib/terrain/airPlace.ts clampAirDistance), when that point is in a well's buildable shell (k from 0 to its top layer).
 * Null outside every shell: world air place goes on there as anywhere (scene/TerrainLayer.tsx). The field's frame.
 */
/**
 * The well cell holding the point `p` (the field's frame), when it is inside a sandbox well's height (layers 0 to
 * layers - 1), as an open-air aim, `look` (a unit vector) the way the player sees it from: else null.
 */
export function wellCellAt(origin: Position, plane: number, p: { x: number; y: number; z: number }, look: readonly [number, number, number], near = false): WellAim | null {
  if (!wellBuildOn()) return null
  for (const w of wellsInPlane(plane)) {
    centreInField(w, origin, cScratch)
    const x = p.x - cScratch[0], y = p.y - cScratch[1], z = p.z - cScratch[2]
    const c = cellOf(w.grid, x, y, z)
    // `near`: a point over the well's height, or in its core, within reach of it, is held to the nearest layer straight
    // under or over it, along the well's own up there: nothing beside a well is placed in the world's frame.
    if (!inLayers(w.grid, c) && near && Math.hypot(x, y, z) < w.grid.top + CURSOR_REACH + 1) c.k = Math.max(0, Math.min(w.grid.layers - 1, c.k))
    if (!inLayers(w.grid, c)) continue
    return { well: w, hit: { cell: c, prev: null, t: 0, normal: [0, 0, 0], through: 'start', core: false }, target: c, air: true, look }
  }
  return null
}

export function wellAirAt(origin: Position, plane: number, from: { x: number; y: number; z: number }, toward: { x: number; y: number; z: number }, distance: number): WellAim | null {
  if (!wellBuildOn()) return null
  const l = Math.hypot(toward.x, toward.y, toward.z)
  if (!(l > 0)) return null
  const d = clampAirDistance(distance)
  for (const w of wellsInPlane(plane)) {
    centreInField(w, origin, cScratch)
    airPoint[0] = from.x + (toward.x / l) * d - cScratch[0]
    airPoint[1] = from.y + (toward.y / l) * d - cScratch[1]
    airPoint[2] = from.z + (toward.z / l) * d - cScratch[2]
    const c = cellOf(w.grid, airPoint[0], airPoint[1], airPoint[2])
    if (!inLayers(w.grid, c)) continue
    return { well: w, hit: { cell: c, prev: null, t: d, normal: [0, 0, 0], through: 'start', core: false }, target: c, air: true }
  }
  return null
}

/**
 * What the cross points at on a gravity well, for a ray from `from` along `toward` (the field's frame): a well's cell or
 * core it meets, when no nearer than the world's block it met (`blockAt`, its distance along the ray, or null); else, with
 * nothing met at all and air placing on with something to place (`airOn`), the well's cell at arm's length when that is
 * in its shell (wellAirAt). Null: the world's, as ever (its block, or world air place's ghost). scene/TerrainLayer.tsx.
 */
export function wellPlaceAim(origin: Position, plane: number, from: { x: number; y: number; z: number }, toward: { x: number; y: number; z: number }, blockAt: number | null, airDistance: number, airOn: boolean): WellAim | null {
  const met = wellAimAt(origin, plane, from, toward)
  const aim = met ? (blockAt === null || met.hit.t <= blockAt ? met : null) : blockAt !== null || !airOn || !placeableOnWell() ? null : wellAirAt(origin, plane, from, toward, airDistance)
  if (aim) { const l = Math.hypot(toward.x, toward.y, toward.z) || 1; aim.look = [toward.x / l, toward.y / l, toward.z / l] }
  return aim
}

/** The spin a shard put in the aim's target now would keep: facing the player, and `quarters` quarter turns on top. */
export function aimSpin(aim: WellAim, quarters = 0): number {
  return aim.target ? shardSpin(facingSpin(aim.well.grid, aim.target, aim.look ?? [0, 0, 1]), quarters) : 0
}

/** Why open-air PLACE on a well will not take the block, in world air place's own words (lib/terrain/airPlace.ts airProblem), or null. */
export function wellAirRefusal(aim: WellAim): string | null {
  if (!aim.target) return AIR_OCCUPIED
  const seat = seatCell(aim.target)
  const key = cellKey(seat)
  const b = buildsOf(aim.well.id)
  return airProblem([0, 0, 0], () => b.blocks.has(key) || seatedIn(aim.well.id, b, key) !== undefined, inBody(aim.well, seat) ? [[0, 0, 0]] : [])
}

/** Whether `from` (the field's frame) is near enough a sandbox well that a block put in open air there would float by it: TERRAIN's air ghost is not offered (no world-aligned floating builds). */
export function nearWellBuild(origin: Position, plane: number, from: { x: number; y: number; z: number }): boolean {
  if (!wellBuildOn()) return false
  for (const w of wellsInPlane(plane)) {
    centreInField(w, origin, cScratch)
    if (Math.hypot(from.x - cScratch[0], from.y - cScratch[1], from.z - cScratch[2]) < w.grid.top + CURSOR_REACH + 1) return true
  }
  return false
}

/** The cells the walker's body takes on well `w`: its feet and over them, to a gibson up. None while the wells do not hold it. */
function bodyCells(w: SandboxWell): Cell[] {
  if (!wellHold.active) return []
  const i = wellField.slotOf(w.key)
  if (i < 0 || !wellField.centreOf(i, C)) return []
  const p = wellWalker.p
  const x = p[0] - C[0], y = p[1] - C[1], z = p[2] - C[2]
  const rho = Math.hypot(x, y, z)
  if (rho < 1e-9) return []
  const out: Cell[] = []
  for (const up of [0.05, 0.5, 0.95]) { const k = (rho + up) / rho; out.push(cellOf(w.grid, x * k, y * k, z * k)) }
  return out
}

/** Whether cell `c` of well `w` is one the walker's body takes now (PLACE refuses it, and no ghost is drawn there). */
export const inBody = (w: SandboxWell, c: Cell): boolean => bodyCells(w).some((b) => sameCell(b, c))

/** A shard in hand: the workshop shard's id, or null. */
export function shardInHand(): string | null {
  const e = heldInHand(useTerrain.getState().inventory)
  return e && e.kind === 'shard' ? e.id : null
}

/**
 * A plain terrain block in hand to set on a well, or null: never a tool, a charge, a flare, an Aurora, the Singularity
 * cores, nor a crafted material (its shapes are worked out on the world's grid, and crafted things are never blocks:
 * NOT BLOCK WORLD).
 */
export function blockForWell(): number | null {
  const id = placeable(useTerrain.getState().inventory)
  if (id === null || isQuarry(id) || isFlareSlot(id) || isAurora(id) || id === CORE_BLOCK || crafted(id) || !blockKind(id)) return null
  return id
}

/** Whether PLACE has anything to set on a well now (the ghost shows only then). */
export const placeableOnWell = (): boolean => blockForWell() !== null || shardInHand() !== null || wellPending.shard()

/**
 * Whether a shard is lined up to place (any source: the hand, the bag, the workshop, a copy from the shard feed), as
 * store/wellShardTurn.ts tells it (this store reads nothing of the placing).
 */
export const wellPending: {
  shard: () => boolean
  /** The shard lined up now, its model and the size the cards say, or null. */
  lined: () => { model: ShardModel; unit: number } | null
  unitOf: (id: string) => number
  modelOf: (id: string) => ShardModel | null
  /** What changes whenever a workshop shard does (its list): the walls of the shards on wells are posed again then. */
  stamp: () => unknown
  /** A shard's placed objects, resolved as its draw resolves them (lib/parts.ts resolvePartsShared): their walls too. */
  partsOf: (m: ShardModel) => Promise<readonly Placed[]>
} = { shard: () => false, lined: () => null, unitOf: () => 0, modelOf: () => null, stamp: () => null, partsOf: () => Promise.resolve([]) }

/**
 * Models of the shards standing on wells that the workshop does not hold (a copy from the shard feed), kept on this
 * device beside the cells, by the id they stand under: the scene draws a cell's shard from the workshop, else here.
 */
const MODELS_KEY = 'onosendai:well-build:models'
let models: Map<string, ShardModel> | null = null
function modelsNow(): Map<string, ShardModel> {
  if (models) return models
  models = new Map()
  try {
    const raw = JSON.parse(storage()?.getItem(MODELS_KEY) ?? 'null') as Record<string, ShardModel> | null
    for (const [k, v] of Object.entries(raw ?? {})) if (k.length < 256 && v && Array.isArray(v.vertices) && Array.isArray(v.faces)) models.set(k, v)
  } catch { /* none kept */ }
  return models
}
/** A shard model kept for the wells under `id`, or null. */
export function wellModel(id: string): ShardModel | null {
  return modelsNow().get(id) ?? null
}

/**
 * A shard into the aim's cell (a valid cell of the well's height, on the ground or in the air, nothing in it and not
 * your body's), standing at the spin it faces you with and `quarters` quarter turns on top; `model`, when given, kept
 * for the wells under `id` (a copy the workshop does not hold). True when it took the press (placed, or a refusal said).
 */
export function placeShardOnWell(aim: WellAim, id: string, model: ShardModel | null, quarters = 0, unit = 0): boolean {
  const st = useTerrain.getState()
  const t = aim.target
  if (!t) return true
  const b = buildsOf(aim.well.id)
  // Nudged under the ground, it comes out of the ground cell over its seat: that cell must be free (shardPose.ts seatCell).
  const seat = seatCell(t)
  const key = cellKey(seat)
  if (aim.air) {
    const why = wellAirRefusal(aim)
    if (why) { st.say(why); return true }
  }
  if (b.blocks.has(key) || seatedIn(aim.well.id, b, key) !== undefined) return true
  if (inBody(aim.well, seat)) { st.say('Step back to place it.'); return true }
  const spin = aimSpin(aim, quarters)
  // Kept by the cell its origin is in, settled so its lowest point is nearest the aimed cell's floor, within half a layer (shardPose.ts settleOrigin).
  const shape = model ?? shardModelOf(id)
  const origin = settledShardCell(aim.well.grid, t, spin, shape, unit)
  // Sunk out of sight there (a thin shard, settled half a layer down): not placed.
  // (Under the ground, over the ground itself: §6 "the shard must reach above the ground".)
  if (shape && buriedFrom(aim.well.grid, seat, origin, modelPoints(shape.vertices, 2 ** unit, TICKS_PER_UNIT, axesBox(shape)))) return true
  const at = cellKey(origin)
  // Another shard's origin is in that cell already: the two cannot both be kept there.
  if (b.shards.has(at)) return true
  if (model && !modelsNow().has(id)) {
    modelsNow().set(id, model)
    try { storage()?.setItem(MODELS_KEY, JSON.stringify(Object.fromEntries(modelsNow()))) } catch { /* this visit's own */ }
  }
  b.shards.set(at, id)
  b.spins.set(at, spin)
  b.units.set(at, unit)
  keep(aim.well.id)
  sfx.play('place')
  return true
}

/** A shard's model by the id it stands under: your workshop's, else one kept for the wells (a copy from the feed). */
export function shardModelOf(id: string): ShardModel | null {
  return wellPending.modelOf(id) ?? wellModel(id)
}

/**
 * The cell a shard's origin goes into when placed into `seat` at `spin` and size `unit` (a model unit 2^unit gibsons):
 * its lowest point nearest the seat's floor (lib/wellGrid/shardPose.ts settleOrigin); the seat itself without a model.
 */
export function settledShardCell(g: WellGrid, seat: Cell, spin: number, model: ShardModel | null, unit: number): Cell {
  if (!model) return { ...seat }
  const origin = settleOrigin(g, seat, spin, modelPoints(model.vertices, 2 ** unit, TICKS_PER_UNIT, axesBox(model)))
  return shardLayer(g, origin.k) ? origin : { ...seat }
}

/**
 * The lowest seat the lined-up shard's arrows may step down to, under the ground (lib/wellGrid/shardPose.ts lowestSeat):
 * 0 with none lined up, or none that reaches that far.
 */
export function linedLowestSeat(g: WellGrid): number {
  const lined = wellPending.lined()
  if (!lined) return 0
  return lowestSeat(g, modelPoints(lined.model.vertices, 2 ** lined.unit, TICKS_PER_UNIT, axesBox(lined.model)))
}

/**
 * PLACE on a well: the block in hand, or the shard in hand, into the target cell, a shard facing the player with
 * `quarters` quarter turns on top (the lined-up TURN card's Y: store/wellShardTurn.ts). True when it took the press.
 */
export function placeOnWell(aim: WellAim, quarters = 0): boolean {
  const st = useTerrain.getState()
  const t = aim.target
  if (!t) return true
  const b = buildsOf(aim.well.id)
  const key = cellKey(t)
  if (aim.air) {
    // In open air, refused as world air place refuses (lib/terrain/airPlace.ts).
    const why = wellAirRefusal(aim)
    if (why) { st.say(why); return true }
  }
  if (b.blocks.has(key) || seatedIn(aim.well.id, b, key) !== undefined) return true
  if (inBody(aim.well, t)) { st.say('Step back to place it.'); return true }
  const shard = shardInHand()
  if (shard) return placeShardOnWell(aim, shard, null, quarters, wellPending.unitOf(shard))
  const id = blockForWell()
  if (id === null) return false
  if (!st.spend(id)) return true
  b.blocks.set(key, id)
  keep(aim.well.id)
  sfx.play('place')
  return true
}

/** MINE on a well: a built cell back into the bag (a shard just goes). The core is never dug. True when it took the press. */
export function mineOnWell(aim: WellAim): boolean {
  if (aim.hit.core || aim.air) return true
  const b = buildsOf(aim.well.id)
  const key = cellKey(aim.hit.cell)
  // A shard is met at its seat, and kept by its origin's cell.
  const seated = seatedIn(aim.well.id, b, key)
  if (seated !== undefined && b.shards.delete(seated)) { b.spins.delete(seated); b.units.delete(seated); b.lifted.delete(seated); keep(aim.well.id); sfx.play('mine'); return true }
  const id = b.blocks.get(key)
  if (id === undefined) return true
  b.blocks.delete(key)
  keep(aim.well.id)
  useTerrain.getState().carry(id, 1)
  sfx.play('mine')
  return true
}
