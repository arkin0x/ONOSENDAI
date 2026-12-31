/**
 * workPad.ts - a ship's WORK PAD (owner, 2026-12-28, final: "a 16 x 16 block HOLOGRAM floor like floating glass, with
 * floating metal guards around its edge. A virtual 'works anywhere' vibe"; shipDef.ts ShipKind pad). The rework after
 * flying slice 2 (owner, 2026-12-29: "Deploying the workpad freezes the ship, puts your avatar on the workpad. Returning
 * to the ship (tap hotbar) puts you back in, but you need to stow the workpad to move"). The store is
 * store/workPadStore.ts, the look scene/UtilityFx.tsx and scene/ParkedShip.tsx.
 *
 * Everything here is plain: no store, no scene. Cells are field cells (cs offsets from the field's origin).
 *
 * | Part | What it is |
 * |---|---|
 * | the floor | the layer of gibsons under the ship's gibson, side x side, square to the grid and to down, set out behind the ship (padBehind: owner, 2026-12-29, "deployed out the back of the ship, or off to one side if the ship is turned somewhat ... the ship should be outside the cordons"); the glass is drawn on its top face, a hair above it (PAD_RAISE) |
 * | the area | the floor and the side gibsons above it (side x side x side): what is the pad's, and where its blocks stand. What you walk out of is that and the way back to the ship (padReach) |
 * | room | the layer the ship stands in and the ROOM_LAYERS - 1 over it free of blocks, and every block the pad holds free to stand where it goes (padRoom). Blocks under the floor never matter: it deploys anywhere |
 * | the wall | WALK's: the floor as a solid slab under the glass, and a cube for each block the pad holds, cut into one wall for each aligned 32-cube it reaches (padWallItems), given to WALK as its extra solids (store/walkWalls.ts setExtraWalls) |
 * | blocks | the pad's own (owner, RULED 2026-12-29: "blocks the pad holds itself"): kept as a layout in the pad's own axes (PadLayout), never in the chunks, never published |
 * | where you stand | on the floor by its edge nearest the ship, facing into the pad (padSpot) |
 * | calling the ship | where you stand, with room for its hull round you (shipRoom); never a search for room elsewhere (owner, 2026-12-29: "no") |
 */

import { newShard, type ShardModel, type ShardVertex } from 'sno-core/shards'
import type { WallItem } from '../../store/walkWalls'
import type { AxisDirection } from '../space'

/** The pad as set down: its floor's gibsons, field cells, low and high corners (inclusive), and its down. */
export interface PadBox { lo: [number, number, number]; hi: [number, number, number]; down: AxisDirection }

/**
 * The blocks a pad holds, in its own axes (padAxes): u along the first other axis, v along the second, h up from the
 * floor (0 the layer the ship stands in), each from the pad's low corner, and the block. Flat: u, h, v, id, four a
 * block. `t` is when it last changed (ms since 1970): of two copies the later wins (lib/inventoryRecord.ts).
 */
export interface PadLayout { t: number; b: number[] }

const AXES = { x: 0, y: 1, z: 2 } as const

/** How far the glass is drawn over the floor's top face, in gibsons: clear of the block tops it lies on, so it never tears against them. WALK's floor is there too (padWallItems), so the feet stand on the glass. */
export const PAD_RAISE = 0.025
/** How high the pilot's eye stands over the feet, in gibsons: written by your avatar as you sit (scene/Avatar.tsx), what a ship left on its pad is drawn round (scene/ships/ParkedShip.tsx). */
export const parkedEye = { eye: 1.5 }

/**
 * The most blocks a pad holds (coordinator, 2026-12-29, after the review): plenty for a work bench, and its one layout
 * stays a few thousand characters in the inventory record (lib/inventoryRecord.ts PADS, MAX_RECORD_CHARS). PLACE
 * past it is refused with PAD_FULL.
 */
export const PAD_MAX_BLOCKS = 512
/** What the field's line says when a pad already holds PAD_MAX_BLOCKS. */
export const PAD_FULL = 'The work pad is full.'

/** The layers that must be free of blocks to set a pad down: the ship's own and the two over it. */
export const ROOM_LAYERS = 3
/** The clear gibsons between the hull's reach (ShipKind pad.hull) and the pad's near edge, so the hull stands outside the guards. */
export const PAD_GAP = 1
/** How far in from the pad's edge nearest the ship you are stood when it is set down: one row, off the guards. */
export const SPOT_IN = 1
/** The room calling the ship needs round you: this many gibsons each way level, and this many layers up from your own. */
export const SHIP_ROOM_HALF = 2
export const SHIP_ROOM_UP = 3

/** The pad's axes: `a` the down axis, `b` and `c` the other two in order, and which way is up along `a`. */
export function padAxes(down: AxisDirection): { a: 0 | 1 | 2; b: 0 | 1 | 2; c: 0 | 1 | 2; up: 1 | -1 } {
  const a = AXES[down.axis]
  const [b, c] = ([0, 1, 2] as const).filter((i) => i !== a) as Array<0 | 1 | 2>
  return { a, b, c, up: down.dir < 0 ? 1 : -1 }
}

/** The pad under a ship at `cell`, `side` gibsons a side, square to `down`: the layer just under its gibson. */
export function padBox(cell: readonly number[], down: AxisDirection, side: number): PadBox {
  const a = AXES[down.axis]
  const lo: [number, number, number] = [0, 0, 0], hi: [number, number, number] = [0, 0, 0]
  const half = Math.floor(side / 2)
  for (let i = 0; i < 3; i++) {
    if (i === a) { lo[i] = hi[i] = cell[i] + down.dir; continue }
    lo[i] = cell[i] - half
    hi[i] = cell[i] - half + side - 1
  }
  return { lo, hi, down }
}

/**
 * Which way a pad goes from its ship: the level grid direction (of the four across `down`) nearest the ship's back, from
 * its level heading `fwd` (owner, 2026-12-29: "out the back of the ship, or off to one side if the ship is turned
 * somewhat"). `i` the axis, `dir` the way along it.
 */
export function padBack(fwd: readonly number[], down: AxisDirection): { i: 0 | 1 | 2; dir: 1 | -1 } {
  const ahead = levelAxis(fwd, down)
  return { i: ahead.i, dir: ahead.dir > 0 ? -1 : 1 }
}

/** How many gibsons from the ship's gibson to the pad's nearest row: past the hull's reach `hull` and PAD_GAP (each cell spans half a gibson either side). */
export const padClear = (hull: number): number => Math.ceil(hull + PAD_GAP + 0.5)

/**
 * The pad of a ship at `cell` heading `fwd`, `side` gibsons a side, square to the grid and to `down`: the layer just
 * under the ship's gibson, set out behind it (padBack) with its nearest row padClear(hull) gibsons away, centred on the
 * ship across that way. The ship's hull (reaching `hull` gibsons round its gibson, whichever way it is turned) stands
 * outside the pad and its guards.
 */
export function padBehind(cell: readonly number[], down: AxisDirection, fwd: readonly number[], pad: { side: number; hull: number }): PadBox {
  const back = padBack(fwd, down)
  const half = Math.floor(pad.side / 2)
  const clear = padClear(pad.hull)
  const centre = [cell[0], cell[1], cell[2]]
  // padBox's low row is centre - half, its high row centre - half + side - 1.
  centre[back.i] += back.dir > 0 ? clear + half : -(clear + pad.side - 1 - half)
  return padBox(centre, down, pad.side)
}

/**
 * What you walk out of to leave a pad behind (owner's brief, 2026-12-29: "if you walk out of the pad's 16x16x16 area,
 * the ship and pad stay put"; coordinator, the same day: stepping between the ship and the pad is never leaving): the
 * pad's area, and the way across to the ship at `ship` (its gibson with SHIP_ROOM_HALF round it), as one box of field
 * cells, inclusive.
 */
export function padReach(p: PadBox, ship: readonly number[]): { lo: [number, number, number]; hi: [number, number, number] } {
  const { a, up } = padAxes(p.down)
  const side = padSide(p)
  const lo: [number, number, number] = [p.lo[0], p.lo[1], p.lo[2]], hi: [number, number, number] = [p.hi[0], p.hi[1], p.hi[2]]
  // Along down: the side layers over the floor.
  const first = p.lo[a] + up, last = p.lo[a] + up * side
  lo[a] = Math.min(first, last); hi[a] = Math.max(first, last)
  for (let i = 0; i < 3; i++) {
    if (i === a) continue
    lo[i] = Math.min(lo[i], ship[i] - SHIP_ROOM_HALF)
    hi[i] = Math.max(hi[i], ship[i] + SHIP_ROOM_HALF)
  }
  return { lo, hi }
}

/** Whether a field cell is within padReach: you have not left the pad (and its ship) behind. */
export function nearPad(p: PadBox, ship: readonly number[], x: number, y: number, z: number): boolean {
  const r = padReach(p, ship)
  const c = [x, y, z]
  return c.every((v, i) => v >= r.lo[i] && v <= r.hi[i])
}

/** How many gibsons a side a pad is. */
export const padSide = (p: PadBox): number => { const { b } = padAxes(p.down); return p.hi[b] - p.lo[b] + 1 }

/** Whether a gibson is in the pad's floor. */
export const onPad = (p: PadBox, x: number, y: number, z: number): boolean =>
  x >= p.lo[0] && x <= p.hi[0] && y >= p.lo[1] && y <= p.hi[1] && z >= p.lo[2] && z <= p.hi[2]

/** A cell of the pad's area by its own axes (u, h, v: PadLayout). */
export function padCell(p: PadBox, u: number, h: number, v: number): [number, number, number] {
  const { a, b, c, up } = padAxes(p.down)
  const out: [number, number, number] = [0, 0, 0]
  out[a] = p.lo[a] + up * (h + 1)
  out[b] = p.lo[b] + u
  out[c] = p.lo[c] + v
  return out
}

/** A field cell in the pad's own axes (u, h, v), or null when it is outside the pad's area (the floor and `side` layers over it). */
export function padLocal(p: PadBox, x: number, y: number, z: number): [number, number, number] | null {
  const { a, b, c, up } = padAxes(p.down)
  const cell = [x, y, z]
  const side = padSide(p)
  const u = cell[b] - p.lo[b], v = cell[c] - p.lo[c], h = (cell[a] - p.lo[a]) * up - 1
  if (u < 0 || u >= side || v < 0 || v >= side || h < 0 || h >= side) return null
  return [u, h, v]
}

/** Whether a field cell is in the pad's area (the floor and the side gibsons above it): leaving it leaves the ship and pad behind. */
export const inPadArea = (p: PadBox, x: number, y: number, z: number): boolean => padLocal(p, x, y, z) !== null

/** Each block of a layout: its u, h, v and id. Malformed entries are skipped. */
export function* layoutBlocks(l: PadLayout | null | undefined, side = 16): Generator<[number, number, number, number]> {
  const b = l?.b ?? []
  for (let i = 0; i + 3 < b.length; i += 4) {
    const u = b[i], h = b[i + 1], v = b[i + 2], id = b[i + 3]
    if (![u, h, v, id].every(Number.isInteger) || u < 0 || u >= side || h < 0 || h >= side || v < 0 || v >= side || id <= 0 || id > 255) continue
    yield [u, h, v, id]
  }
}

/** A layout as read from anywhere, or null: a time and whole numbers four a block, each in the pad, at most one block a cell. */
export function validLayout(o: unknown, side = 16): PadLayout | null {
  if (!o || typeof o !== 'object') return null
  const { t, b } = o as { t?: unknown; b?: unknown }
  if (typeof t !== 'number' || !Number.isFinite(t) || t < 0 || !Array.isArray(b)) return null
  const seen = new Set<number>()
  const out: number[] = []
  for (const [u, h, v, id] of layoutBlocks({ t, b: b as number[] }, side)) {
    const k = (u * side + h) * side + v
    if (seen.has(k)) continue
    seen.add(k)
    out.push(u, h, v, id)
  }
  return { t, b: out }
}

/** The layout with the block at (u, h, v) set to `id` (0 takes it away), stamped `t`. */
export function layoutWith(l: PadLayout | null | undefined, u: number, h: number, v: number, id: number, t: number): PadLayout {
  const out: number[] = []
  for (const [bu, bh, bv, bid] of layoutBlocks(l)) if (bu !== u || bh !== h || bv !== v) out.push(bu, bh, bv, bid)
  if (id > 0) out.push(u, h, v, id)
  return { t, b: out }
}

/** The block a layout holds at (u, h, v), or 0. */
export function layoutAt(l: PadLayout | null | undefined, u: number, h: number, v: number): number {
  for (const [bu, bh, bv, id] of layoutBlocks(l)) if (bu === u && bh === h && bv === v) return id
  return 0
}

/** How many blocks a layout holds. */
export const layoutCount = (l: PadLayout | null | undefined): number => [...layoutBlocks(l)].length

/** A lookup of a pad's blocks by field cell, for the many reads a frame makes: 0 where it holds none. */
export function padReader(p: PadBox, l: PadLayout | null | undefined): (x: number, y: number, z: number) => number {
  const side = padSide(p)
  const cells = new Map<number, number>()
  for (const [u, h, v, id] of layoutBlocks(l, side)) cells.set((u * side + h) * side + v, id)
  if (!cells.size) return () => 0
  return (x, y, z) => {
    const at = padLocal(p, x, y, z)
    return at ? cells.get((at[0] * side + at[1]) * side + at[2]) ?? 0 : 0
  }
}

/**
 * Whether a pad fits where it would be set down (owner, RULED 2026-12-29: "no room, no pad"): every gibson of the
 * ROOM_LAYERS over the floor free of blocks, and every block it holds free to stand where it goes. What is under the
 * floor never matters.
 */
export function padRoom(p: PadBox, solidAt: (x: number, y: number, z: number) => boolean, l?: PadLayout | null): boolean {
  const side = padSide(p)
  for (let h = 0; h < ROOM_LAYERS; h++) for (let u = 0; u < side; u++) for (let v = 0; v < side; v++) if (solidAt(...padCell(p, u, h, v))) return false
  for (const [u, h, v] of layoutBlocks(l, side)) if (h >= ROOM_LAYERS && solidAt(...padCell(p, u, h, v))) return false
  return true
}

/** The level axis a forward direction leans along most (cyberspace x, y, z), across `down`, and which way. */
export function levelAxis(fwd: readonly number[], down: AxisDirection): { i: 0 | 1 | 2; dir: 1 | -1 } {
  const a = AXES[down.axis]
  let best: 0 | 1 | 2 = a === 0 ? 2 : 0
  for (const i of [0, 1, 2] as const) if (i !== a && Math.abs(fwd[i] ?? 0) > Math.abs(fwd[best] ?? 0)) best = i
  return { i: best, dir: (fwd[best] ?? 0) < 0 ? -1 : 1 }
}

/**
 * Where you stand on a pad just set down (coordinator, 2026-12-29: "near its edge closest to the ship, facing into the
 * pad"): SPOT_IN rows in from the edge nearest the ship at `ship`, across from it, in the layer it stands in; or the
 * nearest gibson of that layer to there with room to stand (it and the one over it free). The way to face is padBack's.
 */
export function padSpot(p: PadBox, ship: readonly number[], fwd: readonly number[], free: (x: number, y: number, z: number) => boolean): [number, number, number] {
  const back = padBack(fwd, p.down)
  const side = padSide(p)
  const want = [ship[0], ship[1], ship[2]]
  want[back.i] = back.dir > 0 ? p.lo[back.i] + SPOT_IN : p.hi[back.i] - SPOT_IN
  const { b, c } = padAxes(p.down)
  const clamp = (n: number): number => Math.max(0, Math.min(side - 1, n))
  const at = [clamp(want[b] - p.lo[b]), 0, clamp(want[c] - p.lo[c])]
  const roomy = (u: number, v: number): boolean => free(...padCell(p, u, 0, v)) && free(...padCell(p, u, 1, v))
  for (let r = 0; r < side; r++) {
    for (let du = -r; du <= r; du++) for (let dv = -r; dv <= r; dv++) {
      if (Math.max(Math.abs(du), Math.abs(dv)) !== r) continue
      const u = at[0] + du, v = at[2] + dv
      if (u < 0 || v < 0 || u >= side || v >= side) continue
      if (roomy(u, v)) return padCell(p, u, 0, v)
    }
  }
  return padCell(p, at[0], 0, at[2])
}

/** Whether there is room round you for the ship called to you: the box SHIP_ROOM_HALF each way level, SHIP_ROOM_UP layers up from yours, free of blocks. */
export function shipRoom(cell: readonly number[], down: AxisDirection, solidAt: (x: number, y: number, z: number) => boolean): boolean {
  const { a, b, c, up } = padAxes(down)
  const at = [0, 0, 0]
  for (let h = 0; h < SHIP_ROOM_UP; h++) for (let i = -SHIP_ROOM_HALF; i <= SHIP_ROOM_HALF; i++) for (let j = -SHIP_ROOM_HALF; j <= SHIP_ROOM_HALF; j++) {
    at[a] = cell[a] + up * h; at[b] = cell[b] + i; at[c] = cell[c] + j
    if (solidAt(at[0], at[1], at[2])) return false
  }
  return true
}

/**
 * Whether a ship at `cell` is landed: still (`speed` under a tenth of a gibson a second) with a solid gibson right under
 * it, along `down`. (No longer asked before a pad is set down: it deploys anywhere.)
 */
export function shipLanded(cell: readonly number[], down: AxisDirection, speed: number, solidAt: (x: number, y: number, z: number) => boolean): boolean {
  if (!(Math.abs(speed) < 0.1)) return false
  const a = AXES[down.axis]
  const u = [cell[0], cell[1], cell[2]]
  u[a] += down.dir
  return solidAt(u[0], u[1], u[2])
}

function vertex(x: number, y: number, z: number): ShardVertex {
  const p: [number, number, number] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const t: [number, number, number] = [Math.round((x - p[0]) * 120), Math.round((y - p[1]) * 120), Math.round((z - p[2]) * 120)]
  return t.some((v) => v !== 0) ? { p, t, c: [1, 1, 1] } : { p, c: [1, 1, 1] }
}

/**
 * The height of the aligned cubes the pad's walls are cut into (32 gibsons a side, a chunk's). WALK reads a wall only
 * inside its region, the aligned cube of its height round where it is placed (store/walkWalls.ts regionReached, the
 * walls' region clip), as the field's blocks are read in aligned 8-cubes (lib/terrain/walls.ts). A pad set down
 * anywhere straddles those borders, so it is one wall for each cube it reaches, placed at that cube's corner: one wall
 * placed off a corner was solid only where it overlapped its region, and you fell through the rest (owner,
 * 2026-12-29: "when i turn on gravity, i fall through the build pad").
 */
export const PAD_WALL_HEIGHT = 5

/** Which faces of a box to leave out: low x, high x, low y, high y, low z, high z (bits 0 to 5). */
const LOW = (i: number): number => 1 << (2 * i)
const HIGH = (i: number): number => 1 << (2 * i + 1)

/**
 * A solid box's faces in model coordinates, `size` gibsons along each axis from cell `from` (cells are centred on
 * gibsons, as a solid cell's are: lib/terrain/walls.ts cubeFaces), facing out; the faces in `skip` left out (where it
 * meets more of the same solid).
 */
function boxFaces(from: readonly number[], size: readonly number[], vertices: ShardVertex[], faces: Array<[number, number, number]>, skip = 0): void {
  const [x0, y0, z0] = [from[0] - 0.5, from[1] - 0.5, from[2] - 0.5]
  const [x1, y1, z1] = [x0 + size[0], y0 + size[1], z0 + size[2]]
  const quad = (q: number[][]): void => {
    const n = vertices.length
    for (const v of q) vertices.push(vertex(v[0], v[1], v[2]))
    faces.push([n, n + 1, n + 2], [n, n + 2, n + 3])
  }
  if (!(skip & HIGH(0))) quad([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]])
  if (!(skip & LOW(0))) quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]])
  if (!(skip & HIGH(1))) quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]])
  if (!(skip & LOW(1))) quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]])
  if (!(skip & HIGH(2))) quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]])
  if (!(skip & LOW(2))) quad([[x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]])
}

/**
 * The pad as one solid box in model coordinates (`size` gibsons along each axis from `from`, the faces in `skip` left
 * out), and a unit cube for each of `cubes` (model cells, each with the faces it shares with another left out): solid
 * to walk on and to build against.
 */
export function padShard(from: readonly number[], size: readonly number[], cubes: ReadonlyArray<readonly number[]> = [], skip = 0): ShardModel {
  const vertices: ShardVertex[] = []
  const faces: Array<[number, number, number]> = []
  if (size.every((v) => v > 0)) boxFaces(from, size, vertices, faces, skip)
  const held = new Set(cubes.map((c) => c.join(',')))
  for (const c of cubes) {
    let shared = 0
    for (let i = 0; i < 3; i++) for (const d of [-1, 1]) {
      const n = [c[0], c[1], c[2]]
      n[i] += d
      if (held.has(n.join(','))) shared |= d < 0 ? LOW(i) : HIGH(i)
    }
    boxFaces(c, [1, 1, 1], vertices, faces, shared)
  }
  return { ...newShard('Work pad'), unit: 0, extent: 64, mode: 'solid', vertices, faces, up: false, spin: 0, extra: { constrain: 'all' } }
}

/**
 * The pad as WALK's walls: one for each aligned cube of PAD_WALL_HEIGHT it reaches (absolute, `origin` the field's),
 * placed at that cube's corner, holding the part of the floor in it (its top PAD_RAISE over the floor layer's face,
 * where the glass is drawn: the feet stand on the glass) and a cube for each block the pad holds there. Faces where
 * one part of the floor meets the next are left out, so nothing catches a foot at a seam. Mine, so trusted; never a
 * block of the field.
 */
export function padWallItems(p: PadBox, origin: { x: bigint; y: bigint; z: bigint }, plane: number, l?: PadLayout | null): WallItem[] {
  const H = BigInt(PAD_WALL_HEIGHT), side = 1n << H
  const o = [origin.x, origin.y, origin.z]
  const lo = p.lo.map((v, i) => o[i] + BigInt(v)), hi = p.hi.map((v, i) => o[i] + BigInt(v))
  const cubeOf = (v: bigint): bigint => (v >> H) << H
  const a = AXES[p.down.axis]
  const pieces = new Map<string, { corner: bigint[]; lo: bigint[] | null; hi: bigint[] | null; cubes: number[][] }>()
  const piece = (corner: bigint[]): { corner: bigint[]; lo: bigint[] | null; hi: bigint[] | null; cubes: number[][] } => {
    const k = corner.join(',')
    let got = pieces.get(k)
    if (!got) pieces.set(k, (got = { corner, lo: null, hi: null, cubes: [] }))
    return got
  }
  // The floor, cut at the cubes' borders.
  for (let cx = cubeOf(lo[0]); cx <= hi[0]; cx += side) for (let cy = cubeOf(lo[1]); cy <= hi[1]; cy += side) for (let cz = cubeOf(lo[2]); cz <= hi[2]; cz += side) {
    const c = [cx, cy, cz]
    const f = piece(c)
    f.lo = c.map((v, i) => (lo[i] > v ? lo[i] : v))
    f.hi = c.map((v, i) => (hi[i] < v + side - 1n ? hi[i] : v + side - 1n))
  }
  // Its blocks, each in the cube that holds it.
  for (const [u, h, v] of layoutBlocks(l, padSide(p))) {
    const cell = padCell(p, u, h, v).map((n, i) => o[i] + BigInt(n))
    const f = piece(cell.map(cubeOf))
    f.cubes.push(cell.map((n, i) => Number(n - f.corner[i])))
  }
  const items: WallItem[] = []
  for (const f of pieces.values()) {
    let from = [0, 0, 0], size = [0, 0, 0], skip = 0
    if (f.lo && f.hi) {
      from = f.lo.map((v, i) => Number(v - f.corner[i]))
      size = f.lo.map((v, i) => Number(f.hi![i] - v) + 1)
      for (let i = 0; i < 3; i++) {
        if (f.lo[i] > lo[i]) skip |= LOW(i)
        if (f.hi[i] < hi[i]) skip |= HIGH(i)
      }
      size[a] += PAD_RAISE
      if (p.down.dir > 0) from[a] -= PAD_RAISE
    }
    items.push({
      key: `workpad:${f.corner.join(',')}:${lo.join(',')}:${p.down.axis}${p.down.dir}:${l?.t ?? 0}`,
      at: { x: f.corner[0], y: f.corner[1], z: f.corner[2] },
      height: PAD_WALL_HEIGHT,
      plane: plane as WallItem['plane'],
      shard: padShard(from, size, f.cubes, skip),
      mine: true,
    })
  }
  return items
}

/**
 * The pad set down now, for the field it is in (store/workPadStore.ts writes it): WALK's wall (useTerrain's walls read
 * it), the field it was worked out for, and its blocks by field cell (the cursor, SMASH, MINE and PLACE read them).
 */
export const padWall: { items: WallItem[]; field: unknown; block: ((x: number, y: number, z: number) => number) | null; floor: PadBox | null } = { items: [], field: null, block: null, floor: null }

/** The block the pad set down in field `s` holds at a cell, or 0. */
export const padBlockAt = (s: unknown, x: number, y: number, z: number): number => (padWall.field === s && padWall.block ? padWall.block(x, y, z) : 0)

/** What the cursor meets of the pad as it aims (stone, 1, for the floor's own gibsons: the glass stops it, so a block can be placed on it). */
export const PAD_FLOOR_AIM = 1

/** What the cursor meets of the pad set down in field `s` at a cell: a block it holds, its floor, or 0. Only where the field's own cell is open. */
export function padAimAt(s: unknown, x: number, y: number, z: number): number {
  if (padWall.field !== s) return 0
  const f = padWall.floor
  if (f && onPad(f, x, y, z)) return PAD_FLOOR_AIM
  return padWall.block ? padWall.block(x, y, z) : 0
}

/** A field's blocks as the cursor, SMASH and the craft pieces read them: the pad's blocks over the field's own. */
export function withPadBlocks(s: { world: { blockCs: (x: number, y: number, z: number) => number } }): (x: number, y: number, z: number) => number {
  return (x, y, z) => padBlockAt(s, x, y, z) || s.world.blockCs(x, y, z)
}

/** A cell of a pad set down: the ship whose pad it is (its kind's id, the bag's key for its layout), and the cell in the pad's own axes. */
export interface PadSpot { kind: string; u: number; h: number; v: number }

/**
 * What the field's own code asks of the pad (store/workPadStore.ts answers; lib and store modules below it import
 * nothing of the store): whether a cell is in the area of the pad set down in field `s`, for PLACE, MINE and a smash.
 */
export const padHooks = {
  area: null as ((s: unknown, x: number, y: number, z: number) => PadSpot | null) | null,
  /** Whether a cell is in the room of the ship left standing by its pad in field `s` (inShipRoom): nothing is placed in it. */
  ship: null as ((s: unknown, x: number, y: number, z: number) => boolean) | null,
}

/** What the field's line says when PLACE would put a block inside the ship left standing by its pad. */
export const SHIP_IN_WAY = 'The ship is in the way.'

/** Whether a cell is in the room a ship at `ship` takes (shipRoom's box: SHIP_ROOM_HALF each way level, SHIP_ROOM_UP layers up from its own). */
export function inShipRoom(ship: readonly number[], down: AxisDirection, x: number, y: number, z: number): boolean {
  const { a, b, c, up } = padAxes(down)
  const cell = [x, y, z]
  const h = (cell[a] - ship[a]) * up
  return h >= 0 && h < SHIP_ROOM_UP && Math.abs(cell[b] - ship[b]) <= SHIP_ROOM_HALF && Math.abs(cell[c] - ship[c]) <= SHIP_ROOM_HALF
}

/** Whether the ship left standing by its pad in field `s` takes a cell. */
export const shipTakes = (s: unknown, x: number, y: number, z: number): boolean => padHooks.ship?.(s, x, y, z) ?? false

/** The cell of the pad set down in field `s`, or null where there is none. */
export const padAreaAt = (s: unknown, x: number, y: number, z: number): PadSpot | null => padHooks.area?.(s, x, y, z) ?? null
