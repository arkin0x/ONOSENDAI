/**
 * walls.ts - the field's blocks as walls WALK walks on (owner, 2026-11-24:
 * "WALK should also collide with those blocks, so you can walk on them").
 *
 * WALK's walls (store/walkWalls.ts) are the faces of placed shards. Each
 * loaded chunk's blocks are given to it as shards of their own: one per 8 by
 * 8 by 8 cube that has a face, holding exactly the faces between a block and
 * open space (across cube and chunk borders too), as unit boxes centred on
 * their gibsons, the way WALK's walker stands on gibson points. Placed at
 * the cube's corner at height 3, so WALK only ever asks the cubes a step can
 * reach (regionReached). A cube's shard is made again only when what it is
 * made from changed (its cells and the layer round it), so mining one block
 * remakes one cube or a few, and WALK builds only those walls again
 * (entryFor keys on the shard object).
 *
 * The crafted materials (lib/materials/craft) are not cubes: each piece's walls are boxes that match what is drawn, so
 * a thin plate has no invisible block round it (craftWallItems).
 *
 * Nothing is drawn from these: the scene draws the chunks' own meshes
 * (scene/TerrainLayer.tsx). Only WALK's collision reads them.
 */

import { newShard, type ShardModel, type ShardVertex } from 'sno-core/shards'
import type { WallItem } from '../../store/walkWalls'
import { clearTable, solid } from './blocks'
import { aroundIndex } from './light'
import { NEIGHBOURS, type ChunkSlot, type TerrainWorld } from './world'
import { Cells, crafted, fieldSide, PAD } from '../materials/craft/cells'
import { chunkField, placeOf, slotHasCraft } from '../materials/craft/field'
import { BOXES_CUBE, cubeAt, planOf, type Plan } from '../materials/craft/limit'
import { solidBoxes } from '../materials/craft/solid'

/** Whether a cell's block is a wall that fills it. A crafted piece is a shape of its own (craftWallItems). */
const fills = (id: number): boolean => solid(id) && !crafted(id)

const CUBE = 8
const PER_CHUNK = 32 / CUBE
/** Cells a cube's solidity holds: its own and the layer round its six sides. */
const SOLIDITY = CUBE * CUBE * CUBE + 6 * CUBE * CUBE

/** One cube as last made: its solidity and its item (null when it has no face). */
interface MadeCube { solid: Uint8Array; item: WallItem | null }

/**
 * One chunk's walls, as last made: its version, the blocks array they were read from, each neighbour's version
 * (-1 where none is held, or not generated), its items, and each cube's solidity and item.
 */
interface Made { version: number; blocks: Uint8Array; neighbours: Float64Array; held: Float64Array; items: WallItem[]; cubes: MadeCube[] }
const made = new WeakMap<ChunkSlot, Made>()

/** A number for each chunk slot object, so a neighbour let go and loaded again (a new slot) is told apart without keeping the old one. */
const serials = new WeakMap<ChunkSlot, number>()
let nextSerial = 1
function serialOf(slot: ChunkSlot): number {
  let n = serials.get(slot)
  if (n === undefined) serials.set(slot, (n = nextSerial++))
  return n
}

/** Scratch for a cube's solidity and a chunk's neighbour versions, filled again at every use (no garbage per cube or per frame). */
const scratch = new Uint8Array(SOLIDITY)
const stampNow = new Float64Array(6)
const heldNow = new Float64Array(6)

/**
 * Which cells a cube's faces are made from are solid, into `out`: its 8 cubed cells (x first, then z, then y), and then,
 * six a pair (a, b), the layer of cells round its six sides (sideAt). Read from the chunk's own blocks, and through the
 * world only past its border.
 */
function cubeSolidity(world: TerrainWorld, slot: ChunkSlot, cx: number, cy: number, cz: number, out: Uint8Array): Uint8Array {
  const lx = CUBE * cx, ly = CUBE * cy, lz = CUBE * cz
  const ox = 32 * slot.off[0], oy = 32 * slot.off[1], oz = 32 * slot.off[2], blocks = slot.blocks!
  const own = world.slotAt(slot.off[0], slot.off[1], slot.off[2]) === slot
  const at = (x: number, y: number, z: number): number =>
    fills(own && x >= 0 && x < 32 && y >= 0 && y < 32 && z >= 0 && z < 32 ? blocks[x | (z << 5) | (y << 10)] : world.blockCs(ox + x, oy + y, oz + z)) ? 1 : 0
  let n = 0
  for (let y = 0; y < CUBE; y++) for (let z = 0; z < CUBE; z++) for (let x = 0; x < CUBE; x++) out[n++] = at(lx + x, ly + y, lz + z)
  for (let a = 0; a < CUBE; a++) for (let b = 0; b < CUBE; b++) {
    out[n++] = at(lx - 1, ly + a, lz + b)
    out[n++] = at(lx + CUBE, ly + a, lz + b)
    out[n++] = at(lx + a, ly - 1, lz + b)
    out[n++] = at(lx + a, ly + CUBE, lz + b)
    out[n++] = at(lx + a, ly + b, lz - 1)
    out[n++] = at(lx + a, ly + b, lz + CUBE)
  }
  return out
}
/** Where cubeSolidity put a cell of the cube, and one of the layer past side f (-x +x -y +y -z +z) beside the cell (a, b) of that side. */
const cellAt = (x: number, y: number, z: number): number => x + CUBE * (z + CUBE * y)
const sideAt = (f: number, a: number, b: number): number => CUBE ** 3 + 6 * (CUBE * a + b) + f

function same(a: Uint8Array | Float64Array, b: Uint8Array | Float64Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** The ticks and the colour of a corner that lies between cells on every axis, as every corner of a whole block does: one of each for all, as a chunk has thousands. */
const HALF: [number, number, number] = [60, 60, 60]
const WHITE: [number, number, number] = [1, 1, 1]

/** A half-integer model coordinate as whole units and ticks (120 a unit). */
function vertex(x: number, y: number, z: number): ShardVertex {
  const p: [number, number, number] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  if (x - p[0] === 0.5 && y - p[1] === 0.5 && z - p[2] === 0.5) return { p, t: HALF, c: WHITE }
  const t: [number, number, number] = [Math.round((x - p[0]) * 120), Math.round((y - p[1]) * 120), Math.round((z - p[2]) * 120)]
  return t.some((v) => v !== 0) ? { p, t, c: WHITE } : { p, c: WHITE }
}

/** Whether an 8-cube has any face: a solid cell with an open one beside it. */
function anyFace(s: Uint8Array): boolean {
  const E = CUBE - 1
  for (let y = 0; y < CUBE; y++) for (let z = 0; z < CUBE; z++) for (let x = 0; x < CUBE; x++) {
    if (!s[cellAt(x, y, z)]) continue
    if (!s[x > 0 ? cellAt(x - 1, y, z) : sideAt(0, y, z)] || !s[x < E ? cellAt(x + 1, y, z) : sideAt(1, y, z)]
      || !s[y > 0 ? cellAt(x, y - 1, z) : sideAt(2, x, z)] || !s[y < E ? cellAt(x, y + 1, z) : sideAt(3, x, z)]
      || !s[z > 0 ? cellAt(x, y, z - 1) : sideAt(4, x, y)] || !s[z < E ? cellAt(x, y, z + 1) : sideAt(5, x, y)]) return true
  }
  return false
}

/**
 * The faces of one 8-cube of a chunk as a shard, from what of it and round it is solid (cubeSolidity; kept, never
 * written again). They are laid out when first read: WALK reads those of the cubes a step can reach, of the thousands
 * round you, and flying by them was most of what a flight made and threw away.
 */
function cubeShard(s: Uint8Array): ShardModel | null {
  if (!anyFace(s)) return null
  let laid: Pick<ShardModel, 'vertices' | 'faces'> | null = null
  // A plain solid object at a gibson's unit, blocking walkers: WALK's walls read its faces.
  return {
    ...newShard('Blocks'), unit: 0, extent: 16, mode: 'solid',
    get vertices() { return (laid ??= cubeFaces(s)).vertices },
    get faces() { return (laid ??= cubeFaces(s)).faces },
    up: false, spin: 0, extra: { constrain: 'all' },
  }
}

/** Two triangles per open face, unit boxes centred on the cells. */
function cubeFaces(s: Uint8Array): Pick<ShardModel, 'vertices' | 'faces'> {
  const vertices: ShardVertex[] = []
  const faces: Array<[number, number, number]> = []
  const quad = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number): void => {
    const n = vertices.length
    vertices.push(vertex(ax, ay, az), vertex(bx, by, bz), vertex(cx, cy, cz), vertex(dx, dy, dz))
    faces.push([n, n + 1, n + 2], [n, n + 2, n + 3])
  }
  const E = CUBE - 1
  for (let y = 0; y < CUBE; y++) for (let z = 0; z < CUBE; z++) for (let x = 0; x < CUBE; x++) {
    if (!s[cellAt(x, y, z)]) continue
    // Model coordinates from the cube's corner: the cell (x, y, z) spans x - 0.5 .. x + 0.5.
    const x0 = x - 0.5, x1 = x + 0.5, y0 = y - 0.5, y1 = y + 0.5, z0 = z - 0.5, z1 = z + 0.5
    if (!s[x > 0 ? cellAt(x - 1, y, z) : sideAt(0, y, z)]) quad(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0)
    if (!s[x < E ? cellAt(x + 1, y, z) : sideAt(1, y, z)]) quad(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1)
    if (!s[y > 0 ? cellAt(x, y - 1, z) : sideAt(2, x, z)]) quad(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1)
    if (!s[y < E ? cellAt(x, y + 1, z) : sideAt(3, x, z)]) quad(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0)
    if (!s[z > 0 ? cellAt(x, y, z - 1) : sideAt(4, x, y)]) quad(x0, y0, z0, x0, y1, z0, x1, y1, z0, x1, y0, z0)
    if (!s[z < E ? cellAt(x, y, z + 1) : sideAt(5, x, y)]) quad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1)
  }
  return { vertices, faces }
}

/**
 * What a chunk's neighbours are now, into `out` (NEIGHBOURS' order): each one's version, -1 where none is held or
 * it is not generated. A neighbour changing changes this chunk's border faces. Into `held`, which slot each is
 * (serialOf; 0 for none), so a partial look (chunkWallItems) also looks again at a side whose neighbour was replaced.
 */
function neighbourStamp(world: TerrainWorld, slot: ChunkSlot, out: Float64Array, held: Float64Array): Float64Array {
  for (let f = 0; f < 6; f++) {
    const [ax, ay, az] = NEIGHBOURS[f]
    const n = world.slotAt(slot.off[0] + ax, slot.off[1] + ay, slot.off[2] + az)
    out[f] = n?.blocks ? n.version : -1
    held[f] = n ? serialOf(n) : 0
  }
  return out
}

/** Whether a cube reads the neighbour on side f (NEIGHBOURS' order: -x +x -y +y -z +z): only a cube on that side does. */
function onSide(f: number, cx: number, cy: number, cz: number): boolean {
  const v = f < 2 ? cx : f < 4 ? cy : cz
  return (f & 1) === 0 ? v === 0 : v === PER_CHUNK - 1
}

/**
 * One chunk's walls, looked at again only when it or a neighbour changed, and each cube made again only when its
 * solidity did. When only neighbours changed (the chunk's own version and blocks array are as they were, and it is
 * still the chunk held at its offset), only the cubes on the sides whose neighbour changed or was replaced are looked
 * at again: a cube reads cells of its own chunk and of the neighbour across its own face only, so every other cube's
 * solidity is the same (Swarm Pod barrage, 2026-12-18: a strike's six neighbours look at 16 cubes each, not 64).
 */
export function chunkWallItems(world: TerrainWorld, slot: ChunkSlot): WallItem[] {
  return makeWalls(world, slot, Infinity)!
}

/** Walls begun and not done: what they are made from, as in Made, and the cubes done, in order. Let go once done, or once what they were made from is not what is there. */
interface Making { version: number; blocks: Uint8Array; neighbours: Float64Array; held: Float64Array; sides: number; items: WallItem[]; cubes: MadeCube[]; /** Those done before a change, to look at first. */ before?: MadeCube[] }
const making = new WeakMap<ChunkSlot, Making>()

/** chunkWallItems, for as long as `until` (performance.now) allows, a cube at least: null when more is left, which the next call goes on with. */
function makeWalls(world: TerrainWorld, slot: ChunkSlot, until: number): WallItem[] | null {
  const blocks = slot.blocks
  if (!blocks) return []
  const stamp = neighbourStamp(world, slot, stampNow, heldNow)
  const had = made.get(slot)
  if (had && had.version === slot.version && same(had.neighbours, stamp)) return had.items
  let at = making.get(slot)
  if (!at || at.version !== slot.version || at.blocks !== blocks || !same(at.neighbours, stamp) || !same(at.held, heldNow)) {
    // The sides whose neighbour changed, as bits; all six (and every cube) when the chunk itself may have.
    // had.blocks and the held-at-its-offset check are defensive: today contents never change without a version bump,
    // and terrainWallItems only passes held chunks. Known and kept from before: a neighbour dropped and reloaded with
    // different blocks at the same version is not noticed here (serialOf catches the reload only when it is asked).
    let sides = 63
    if (had && had.version === slot.version && had.blocks === blocks && world.slotAt(slot.off[0], slot.off[1], slot.off[2]) === slot) {
      sides = 0
      for (let f = 0; f < 6; f++) if (had.neighbours[f] !== stamp[f] || had.held[f] !== heldNow[f]) sides |= 1 << f
    }
    at = { version: slot.version, blocks, neighbours: stamp.slice(), held: heldNow.slice(), sides, items: [], cubes: [], before: at?.cubes }
    making.set(slot, at)
  }
  const { sides, items, cubes, before } = at
  while (cubes.length < PER_CHUNK ** 3) {
    const c = cubes.length
    const cx = c % PER_CHUNK, cz = Math.floor(c / PER_CHUNK) % PER_CHUNK, cy = Math.floor(c / PER_CHUNK ** 2)
    const own = had?.cubes[c], was = own ?? before?.[c]
    let cube: MadeCube
    let look = sides === 63 || !own
    for (let f = 0; f < 6 && !look; f++) if (sides & (1 << f) && onSide(f, cx, cy, cz)) look = true
    if (!look) cube = own!
    else {
      const solidity = cubeSolidity(world, slot, cx, cy, cz, scratch)
      if (was && same(was.solid, solidity)) cube = was
      else {
        const kept = solidity.slice(), shard = cubeShard(kept)
        const place = { x: slot.base.x + BigInt(CUBE * cx), y: slot.base.y + BigInt(CUBE * cy), z: slot.base.z + BigInt(CUBE * cz) }
        const item: WallItem | null = shard ? { key: `terrain:${slot.key}:${cx}${cy}${cz}`, at: place, height: 3, plane: slot.base.plane as WallItem['plane'], shard, mine: true, terrain: true } : null
        cube = { solid: kept, item }
      }
    }
    cubes.push(cube)
    if (cube.item) items.push(cube.item)
    if (until !== Infinity && cubes.length < PER_CHUNK ** 3 && performance.now() >= until) return null
  }
  making.delete(slot)
  made.set(slot, { version: at.version, blocks, neighbours: at.neighbours, held: at.held, items, cubes })
  return items
}

/** One 8-cube's crafted cells as boxes, six numbers each from the cube's corner, and the item made of them. */
interface CraftCube { boxes: Float64Array; item: WallItem | null }
/** One chunk's crafted walls as last made: the versions of the chunk and its 26 neighbours they were made from, the cells themselves, and which cubes are walked on as whole cells. */
interface MadeCraft { stamp: string; items: WallItem[]; cells: Uint8Array; plan: Plan; cubes: CraftCube[] }
const madeCraft = new WeakMap<ChunkSlot, MadeCraft>()
let sees: Uint8Array | null = null

/** Boxes as a shard, every side of each. */
function boxShard(boxes: Float64Array): ShardModel {
  const vertices: ShardVertex[] = []
  const faces: Array<[number, number, number]> = []
  for (let o = 0; o < boxes.length; o += 6) {
    const n = vertices.length
    // Corner i: its x, y and z from the low or the high side by its three bits.
    for (let i = 0; i < 8; i++) vertices.push(vertex(boxes[o + (i & 1 ? 3 : 0)], boxes[o + (i & 2 ? 4 : 1)], boxes[o + (i & 4 ? 5 : 2)]))
    for (const [p, q, r, t] of [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]]) faces.push([n + p, n + q, n + r], [n + p, n + r, n + t])
  }
  return { ...newShard('Blocks'), unit: 0, extent: 16, mode: 'solid', vertices, faces, up: false, spin: 0, extra: { constrain: 'all' } }
}

const whole = new Uint8Array(CUBE * CUBE * CUBE)
/** The cells marked in `whole` as boxes, as large as they join to; the marks are used up. */
function joined(out: number[]): void {
  const at = (x: number, y: number, z: number): number => x + CUBE * (z + CUBE * y)
  for (let y = 0; y < CUBE; y++) for (let z = 0; z < CUBE; z++) for (let x = 0; x < CUBE; x++) {
    if (!whole[at(x, y, z)]) continue
    let w = 1, d = 1, h = 1
    while (x + w < CUBE && whole[at(x + w, y, z)]) w++
    const rowOn = (yy: number, zz: number): boolean => { for (let i = 0; i < w; i++) if (!whole[at(x + i, yy, zz)]) return false; return true }
    while (z + d < CUBE && rowOn(y, z + d)) d++
    const sheetOn = (yy: number): boolean => { for (let k = 0; k < d; k++) if (!rowOn(yy, z + k)) return false; return true }
    while (y + h < CUBE && sheetOn(y + h)) h++
    for (let j = 0; j < h; j++) for (let k = 0; k < d; k++) for (let i = 0; i < w; i++) whole[at(x + i, y + j, z + k)] = 0
    out.push(x - 0.5, y - 0.5, z - 0.5, x + w - 0.5, y + h - 0.5, z + d - 0.5)
  }
}

/** One 8-cube's crafted cells as boxes: each piece's own, or whole cells where it is drawn plain (materials/craft/limit.ts) or would ask for too many. */
function craftBoxes(g: Cells, cx: number, cy: number, cz: number, plain: boolean): Float64Array {
  const out: number[] = []
  let any = false
  const pass = (all: boolean): void => {
    for (let y = 0; y < CUBE; y++) for (let z = 0; z < CUBE; z++) for (let x = 0; x < CUBE; x++) {
      const p: [number, number, number] = [CUBE * cx + x, CUBE * cy + y, CUBE * cz + z]
      if (!crafted(g.id(p))) continue
      if (all) { whole[x + CUBE * (z + CUBE * y)] = 1; any = true; continue }
      for (const b of solidBoxes(g, p)) {
        if (b.every((v, i) => v === (i < 3 ? -0.5 : 0.5))) { whole[x + CUBE * (z + CUBE * y)] = 1; any = true; continue }
        out.push(x + b[0], y + b[1], z + b[2], x + b[3], y + b[4], z + b[5])
      }
      if (out.length > 6 * BOXES_CUBE) return
    }
  }
  pass(plain)
  if (out.length > 6 * BOXES_CUBE) { out.length = 0; pass(true) }
  if (any) joined(out)
  return new Float64Array(out)
}

/** Which of a chunk's 8-cubes a change could have touched: those within PAD cells of where two fields differ. Null when they are the same. */
function touched(was: Uint8Array, now: Uint8Array): ((cx: number, cy: number, cz: number) => boolean) | null {
  const n = fieldSide(32), lo = [n, n, n], hi = [-1, -1, -1]
  for (let i = 0; i < now.length; i++) {
    if (was[i] === now[i]) continue
    const at = [i % n, Math.floor(i / (n * n)), Math.floor(i / n) % n]
    for (let a = 0; a < 3; a++) { if (at[a] < lo[a]) lo[a] = at[a]; if (at[a] > hi[a]) hi[a] = at[a] }
  }
  // In the field, whose own cells begin at PAD: cube c holds cells PAD + 8c on, and reads PAD more each way.
  return hi[0] < 0 ? null : (...c) => c.every((v, a) => CUBE * v <= hi[a] && CUBE * v + 2 * PAD + CUBE - 1 >= lo[a])
}

/** One chunk's crafted pieces as walls. Only the cubes a change could have touched are made again, and one whose boxes are the same keeps its item, and with it the walls WALK built from it. */
export function craftWallItems(world: TerrainWorld, slot: ChunkSlot): WallItem[] {
  if (!slotHasCraft(slot)) return []
  const around: Array<Uint8Array | null> = new Array(27).fill(null)
  let stamp = ''
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const n = world.slotAt(slot.off[0] + dx, slot.off[1] + dy, slot.off[2] + dz)
    around[aroundIndex(dx, dy, dz)] = n?.blocks ?? null
    stamp += n?.blocks ? `${serialOf(n)}.${n.version},` : ','
  }
  const had = madeCraft.get(slot)
  if (had && had.stamp === stamp) return had.items
  const field = chunkField(around, placeOf(slot.base)), hit = had && touched(had.cells, field.blocks)
  if (had && !hit) { had.stamp = stamp; return had.items }
  const see = (sees ??= clearTable()), g = new Cells(field, see), plan = planOf(field, see)
  const plain = (p: Plan, c: number): boolean => p === 'blocks' || (p !== null && p[c] === 1)
  const cubes: CraftCube[] = []
  for (let cy = 0; cy < PER_CHUNK; cy++) for (let cz = 0; cz < PER_CHUNK; cz++) for (let cx = 0; cx < PER_CHUNK; cx++) {
    const c = cubeAt(CUBE * cx, CUBE * cy, CUBE * cz), was = had?.cubes[c]
    if (was && !hit!(cx, cy, cz) && plain(had.plan, c) === plain(plan, c)) { cubes.push(was); continue }
    const boxes = craftBoxes(g, cx, cy, cz, plain(plan, c))
    if (was && same(was.boxes, boxes)) { cubes.push(was); continue }
    const at = { x: slot.base.x + BigInt(CUBE * cx), y: slot.base.y + BigInt(CUBE * cy), z: slot.base.z + BigInt(CUBE * cz) }
    cubes.push({ boxes, item: boxes.length ? { key: `terrain:${slot.key}:craft:${cx}${cy}${cz}`, at, height: 3, plane: slot.base.plane as WallItem['plane'], shard: boxShard(boxes), mine: true, terrain: true } : null })
  }
  const items = cubes.flatMap((c) => c.item ?? [])
  madeCraft.set(slot, { stamp, items, cells: field.blocks, plan, cubes })
  return items
}

/** Whether a chunk's walls are made and none of what they were read from has changed. */
export function wallsMade(world: TerrainWorld, slot: ChunkSlot): boolean {
  const had = made.get(slot)
  return !!had && had.version === slot.version && same(had.neighbours, neighbourStamp(world, slot, stampNow, heldNow))
}

/** Whether a chunk has walls of the blocks it holds now, whatever its neighbours did since: what WALK has of it (a ground vehicle's look ahead, store/groundAhead.ts). */
export function wallsHeld(slot: ChunkSlot): boolean {
  const had = made.get(slot)
  return !!had && had.version === slot.version && had.blocks === slot.blocks
}

/**
 * Whether all that changed since a chunk's walls were made is that neighbours came where none was held. Its old walls
 * then have every face it needs, and some between it and them that nothing can reach: they hold as well.
 */
function onlyCame(world: TerrainWorld, slot: ChunkSlot): boolean {
  const had = made.get(slot)
  if (!had || had.version !== slot.version || had.blocks !== slot.blocks) return false
  const stamp = neighbourStamp(world, slot, stampNow, heldNow)
  for (let f = 0; f < 6; f++) if (stamp[f] !== had.neighbours[f] && had.neighbours[f] !== -1) return false
  return true
}

/** How long a call goes on making walls that can wait, ms. */
const WALLS_MS = 3

/**
 * Every loaded chunk's walls. A chunk's are 64 cubes looked at, some milliseconds, so where `now` says a chunk can wait
 * (the field reaches further ahead than anyone can step), those not made yet are made one at a time, `ms` of it a call,
 * the one `now` ranks lowest first, and one it ranks Infinity not at all. One that cannot wait (null) does all the same, before the others, while
 * the walls it has hold as well (onlyCame). `owed` is told when any is left out, and whether one is to be made at the
 * next call. Until its turn a chunk keeps the walls it had, or is as one not loaded.
 */
export function terrainWallItems(world: TerrainWorld, now?: (slot: ChunkSlot) => number | null, owed?: (more: boolean) => void, ms = WALLS_MS): WallItem[] {
  const out: WallItem[] = []
  let next: ChunkSlot | null = null, first = Infinity, turns = 0
  const waits = new Set<ChunkSlot>()
  if (now) for (const slot of world.slots) {
    if (!slot.blocks) continue
    if (wallsMade(world, slot)) continue
    const rank = now(slot) ?? (onlyCame(world, slot) ? -1 : null)
    if (rank === null) continue
    waits.add(slot)
    if (rank < Infinity) turns++
    if (rank < first) { first = rank; next = slot }
  }
  if (next && makeWalls(world, next, performance.now() + ms)) { waits.delete(next); turns-- }
  if (waits.size) owed?.(turns > 0)
  for (const slot of world.slots) if (slot.blocks) out.push(...(waits.has(slot) ? [...made.get(slot)?.items ?? [], ...madeCraft.get(slot)?.items ?? []] : [...chunkWallItems(world, slot), ...craftWallItems(world, slot)]))
  return out
}
