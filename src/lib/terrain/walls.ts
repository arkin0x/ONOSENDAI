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
 * Nothing is drawn from these: the scene draws the chunks' own meshes
 * (scene/TerrainLayer.tsx). Only WALK's collision reads them.
 */

import { newShard, type ShardModel, type ShardVertex } from 'sno-core/shards'
import type { WallItem } from '../../store/walkWalls'
import { solid } from './blocks'
import { NEIGHBOURS, type ChunkSlot, type TerrainWorld } from './world'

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
  for (let y = 0; y < CUBE; y++) for (let z = 0; z < CUBE; z++) for (let x = 0; x < CUBE; x++) out[n++] = solid(world.blockCs(ox + x, oy + y, oz + z)) ? 1 : 0
  for (let a = 0; a < CUBE; a++) for (let b = 0; b < CUBE; b++) {
    out[n++] = solid(world.blockCs(ox - 1, oy + a, oz + b)) ? 1 : 0
    out[n++] = solid(world.blockCs(ox + CUBE, oy + a, oz + b)) ? 1 : 0
    out[n++] = solid(world.blockCs(ox + a, oy - 1, oz + b)) ? 1 : 0
    out[n++] = solid(world.blockCs(ox + a, oy + CUBE, oz + b)) ? 1 : 0
    out[n++] = solid(world.blockCs(ox + a, oy + b, oz - 1)) ? 1 : 0
    out[n++] = solid(world.blockCs(ox + a, oy + b, oz + CUBE)) ? 1 : 0
  }
  return out
}

function same(a: Uint8Array | Float64Array, b: Uint8Array | Float64Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** The ticks and the colour of every corner here (each lies between two cells): one of each for all, as a chunk has thousands of corners. */
const HALF: [number, number, number] = [60, 60, 60]
const WHITE: [number, number, number] = [1, 1, 1]

/** A half-integer model coordinate as whole units and ticks (120 a unit). */
function vertex(x: number, y: number, z: number): ShardVertex {
  const p: [number, number, number] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  return { p, t: HALF, c: WHITE }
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
    if (!solid(blocks[lx | (lz << 5) | (ly << 10)])) continue
    const gx = ox + x, gy = oy + y, gz = oz + z
    const open = (dx: number, dy: number, dz: number): boolean => !solid(world.blockCs(gx + dx, gy + dy, gz + dz))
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
        const shard = cubeShard(world, slot, cx, cy, cz)
        const place = { x: slot.base.x + BigInt(CUBE * cx), y: slot.base.y + BigInt(CUBE * cy), z: slot.base.z + BigInt(CUBE * cz) }
        const item: WallItem | null = shard ? { key: `terrain:${slot.key}:${cx}${cy}${cz}`, at: place, height: 3, plane: slot.base.plane as WallItem['plane'], shard, mine: true, terrain: true } : null
        cube = { solid: solidity.slice(), item }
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

/** Whether a chunk's walls are made and none of what they were read from has changed. */
function wallsMade(world: TerrainWorld, slot: ChunkSlot): boolean {
  const had = made.get(slot)
  return !!had && had.version === slot.version && same(had.neighbours, neighbourStamp(world, slot, stampNow, heldNow))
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
const WALLS_MS = 4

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
  for (const slot of world.slots) if (slot.blocks) out.push(...(waits.has(slot) ? made.get(slot)?.items ?? [] : chunkWallItems(world, slot)))
  return out
}
