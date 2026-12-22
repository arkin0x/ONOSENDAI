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
import { chunkField, hasCraft, placeOf } from '../materials/craft/field'
import { solidBoxes, type SolidBox } from '../materials/craft/solid'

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

/** Which cells a cube's faces are made from are solid, into `out`: its 8 cubed cells and the layer of cells round its six sides. */
function cubeSolidity(world: TerrainWorld, slot: ChunkSlot, cx: number, cy: number, cz: number, out: Uint8Array): Uint8Array {
  const ox = 32 * slot.off[0] + CUBE * cx, oy = 32 * slot.off[1] + CUBE * cy, oz = 32 * slot.off[2] + CUBE * cz
  let n = 0
  for (let y = 0; y < CUBE; y++) for (let z = 0; z < CUBE; z++) for (let x = 0; x < CUBE; x++) out[n++] = fills(world.blockCs(ox + x, oy + y, oz + z)) ? 1 : 0
  for (let a = 0; a < CUBE; a++) for (let b = 0; b < CUBE; b++) {
    out[n++] = fills(world.blockCs(ox - 1, oy + a, oz + b)) ? 1 : 0
    out[n++] = fills(world.blockCs(ox + CUBE, oy + a, oz + b)) ? 1 : 0
    out[n++] = fills(world.blockCs(ox + a, oy - 1, oz + b)) ? 1 : 0
    out[n++] = fills(world.blockCs(ox + a, oy + CUBE, oz + b)) ? 1 : 0
    out[n++] = fills(world.blockCs(ox + a, oy + b, oz - 1)) ? 1 : 0
    out[n++] = fills(world.blockCs(ox + a, oy + b, oz + CUBE)) ? 1 : 0
  }
  return out
}

function same(a: Uint8Array | Float64Array, b: Uint8Array | Float64Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** A half-integer model coordinate as whole units and ticks (120 a unit). */
function vertex(x: number, y: number, z: number): ShardVertex {
  const p: [number, number, number] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const t: [number, number, number] = [Math.round((x - p[0]) * 120), Math.round((y - p[1]) * 120), Math.round((z - p[2]) * 120)]
  return t.some((v) => v !== 0) ? { p, t, c: [1, 1, 1] } : { p, c: [1, 1, 1] }
}

/** The faces of one 8-cube of a chunk as a shard: two triangles per open face, unit boxes centred on the cells. */
function cubeShard(world: TerrainWorld, slot: ChunkSlot, cx: number, cy: number, cz: number): ShardModel | null {
  const blocks = slot.blocks
  if (!blocks) return null
  const vertices: ShardVertex[] = []
  const faces: Array<[number, number, number]> = []
  const ox = 32 * slot.off[0] + CUBE * cx, oy = 32 * slot.off[1] + CUBE * cy, oz = 32 * slot.off[2] + CUBE * cz
  const quad = (a: number[], b: number[], c: number[], d: number[]): void => {
    const n = vertices.length
    vertices.push(vertex(a[0], a[1], a[2]), vertex(b[0], b[1], b[2]), vertex(c[0], c[1], c[2]), vertex(d[0], d[1], d[2]))
    faces.push([n, n + 1, n + 2], [n, n + 2, n + 3])
  }
  for (let y = 0; y < CUBE; y++) for (let z = 0; z < CUBE; z++) for (let x = 0; x < CUBE; x++) {
    const lx = CUBE * cx + x, ly = CUBE * cy + y, lz = CUBE * cz + z
    if (!fills(blocks[lx | (lz << 5) | (ly << 10)])) continue
    const gx = ox + x, gy = oy + y, gz = oz + z
    const open = (dx: number, dy: number, dz: number): boolean => !fills(world.blockCs(gx + dx, gy + dy, gz + dz))
    // Model coordinates from the cube's corner: the cell (x, y, z) spans x - 0.5 .. x + 0.5.
    const x0 = x - 0.5, x1 = x + 0.5, y0 = y - 0.5, y1 = y + 0.5, z0 = z - 0.5, z1 = z + 0.5
    if (open(-1, 0, 0)) quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0])
    if (open(1, 0, 0)) quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1])
    if (open(0, -1, 0)) quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1])
    if (open(0, 1, 0)) quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0])
    if (open(0, 0, -1)) quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0])
    if (open(0, 0, 1)) quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])
  }
  if (faces.length === 0) return null
  // A plain solid object at a gibson's unit, blocking walkers: WALK's walls read its faces.
  return { ...newShard('Blocks'), unit: 0, extent: 16, mode: 'solid', vertices, faces, up: false, spin: 0, extra: { constrain: 'all' } }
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
  const blocks = slot.blocks
  if (!blocks) return []
  const stamp = neighbourStamp(world, slot, stampNow, heldNow)
  const had = made.get(slot)
  if (had && had.version === slot.version && same(had.neighbours, stamp)) return had.items
  // The sides whose neighbour changed, as bits; all six (and every cube) when the chunk itself may have.
  // had.blocks and the held-at-its-offset check are defensive: today contents never change without a version bump,
  // and terrainWallItems only passes held chunks. Known and kept from before: a neighbour dropped and reloaded with
  // different blocks at the same version is not noticed here (serialOf catches the reload only when it is asked).
  let sides = 63
  if (had && had.version === slot.version && had.blocks === blocks && world.slotAt(slot.off[0], slot.off[1], slot.off[2]) === slot) {
    sides = 0
    for (let f = 0; f < 6; f++) if (had.neighbours[f] !== stamp[f] || had.held[f] !== heldNow[f]) sides |= 1 << f
  }
  const items: WallItem[] = []
  const cubes: MadeCube[] = []
  for (let cy = 0; cy < PER_CHUNK; cy++) for (let cz = 0; cz < PER_CHUNK; cz++) for (let cx = 0; cx < PER_CHUNK; cx++) {
    const c = cubes.length
    const was = had?.cubes[c]
    let cube: MadeCube
    let look = sides === 63 || !was
    for (let f = 0; f < 6 && !look; f++) if (sides & (1 << f) && onSide(f, cx, cy, cz)) look = true
    if (!look) cube = was!
    else {
      const solidity = cubeSolidity(world, slot, cx, cy, cz, scratch)
      if (was && same(was.solid, solidity)) cube = was
      else {
        const shard = cubeShard(world, slot, cx, cy, cz)
        const at = { x: slot.base.x + BigInt(CUBE * cx), y: slot.base.y + BigInt(CUBE * cy), z: slot.base.z + BigInt(CUBE * cz) }
        const item: WallItem | null = shard ? { key: `terrain:${slot.key}:${cx}${cy}${cz}`, at, height: 3, plane: slot.base.plane as WallItem['plane'], shard, mine: true, terrain: true } : null
        cube = { solid: solidity.slice(), item }
      }
    }
    cubes.push(cube)
    if (cube.item) items.push(cube.item)
  }
  made.set(slot, { version: slot.version, blocks, neighbours: stamp.slice(), held: heldNow.slice(), items, cubes })
  return items
}

/** One chunk's crafted walls as last made: the versions of the chunk and its 26 neighbours they were made from, and the cells themselves. */
interface MadeCraft { stamp: string; items: WallItem[]; cells: Uint8Array }
const madeCraft = new WeakMap<ChunkSlot, MadeCraft>()
/** Whether a chunk holds crafted blocks, as of a version of it. */
const holdsCraft = new WeakMap<ChunkSlot, { blocks: Uint8Array; version: number; any: boolean }>()
let sees: Uint8Array | null = null

/** The boxes of one 8-cube's crafted cells as a shard, every side of each. */
function boxShard(boxes: ReadonlyArray<{ x: number; y: number; z: number; b: SolidBox }>): ShardModel {
  const vertices: ShardVertex[] = []
  const faces: Array<[number, number, number]> = []
  for (const { x, y, z, b } of boxes) {
    const n = vertices.length
    // Corner i: its x, y and z from the low or the high side by its three bits.
    for (let i = 0; i < 8; i++) vertices.push(vertex(x + b[i & 1 ? 3 : 0], y + b[i & 2 ? 4 : 1], z + b[i & 4 ? 5 : 2]))
    for (const [p, q, r, t] of [[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]]) faces.push([n + p, n + q, n + r], [n + p, n + r, n + t])
  }
  return { ...newShard('Blocks'), unit: 0, extent: 16, mode: 'solid', vertices, faces, up: false, spin: 0, extra: { constrain: 'all' } }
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

/** One chunk's crafted pieces as walls. Only the cubes a change could have touched are made again, and one whose boxes are the same keeps its item. */
export function craftWallItems(world: TerrainWorld, slot: ChunkSlot): WallItem[] {
  const blocks = slot.blocks
  if (!blocks) return []
  let holds = holdsCraft.get(slot)
  if (!holds || holds.version !== slot.version || holds.blocks !== blocks) { holds = { blocks, version: slot.version, any: hasCraft(blocks) }; holdsCraft.set(slot, holds) }
  if (!holds.any) return []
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
  const g = new Cells(field, (sees ??= clearTable()))
  const cubes = new Map<string, Array<{ x: number; y: number; z: number; b: SolidBox }>>()
  for (let c = 0; c < blocks.length; c++) {
    if (!crafted(blocks[c])) continue
    const x = c & 31, z = (c >> 5) & 31, y = c >> 10, k = `${x >> 3}${y >> 3}${z >> 3}`
    if (hit && !hit(x >> 3, y >> 3, z >> 3)) continue
    let list = cubes.get(k)
    if (!list) cubes.set(k, (list = []))
    for (const b of solidBoxes(g, [x, y, z])) list.push({ x: x & 7, y: y & 7, z: z & 7, b })
  }
  const cubeOf = (i: WallItem): [number, number, number] => { const k = i.key.slice(-3); return [Number(k[0]), Number(k[1]), Number(k[2])] }
  const items: WallItem[] = hit ? had!.items.filter((i) => !hit(...cubeOf(i))) : []
  for (const [k, boxes] of cubes) {
    // A cube whose boxes did not change keeps its item, and with it the walls WALK built from it.
    const key = `terrain:${slot.key}:craft:${k}`, was = had?.items.find((i) => i.key === key)
    const shard = boxShard(boxes)
    if (was && JSON.stringify(was.shard.vertices) === JSON.stringify(shard.vertices)) { items.push(was); continue }
    items.push({ key, at: { x: slot.base.x + BigInt(CUBE * Number(k[0])), y: slot.base.y + BigInt(CUBE * Number(k[1])), z: slot.base.z + BigInt(CUBE * Number(k[2])) }, height: 3, plane: slot.base.plane as WallItem['plane'], shard, mine: true, terrain: true })
  }
  madeCraft.set(slot, { stamp, items, cells: field.blocks })
  return items
}

/** Every loaded chunk's walls. */
export function terrainWallItems(world: TerrainWorld): WallItem[] {
  const out: WallItem[] = []
  for (const slot of world.slots) if (slot.blocks) out.push(...chunkWallItems(world, slot), ...craftWallItems(world, slot))
  return out
}
