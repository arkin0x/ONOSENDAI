/**
 * shardOriginCorner.test.ts - a shard's origin is drawn at its gibson's LOW
 * CORNER (DECK-0003 §1.12; owner, 2026-11-28: "let's go with A"), so a shard
 * built on whole units lines up with the blocks (DECK-0009 §2.1: a block at
 * G spans G to G + 1). The low corner is the shard's own: a SNO object's +Z
 * is Cyberspace's -Z (DECK-0003 §2), so it is (x, y, z + 1) in Cyberspace's
 * axes (space.ts shardOriginPoint), and a cube built from its origin toward
 * its own +X, +Y and +Z fills the coordinate's own gibson.
 *
 * Before, the origin was drawn at the gibson's centre, G + 1/2: a 1 by 1 by 1
 * workshop cube hidden at G sat half a gibson off block cell G on every axis,
 * at every zoom. These tests pin the new place, that the deploy ghost shows
 * it, that WALK's walls are exactly where the shard is drawn, that the
 * region cut is the region's walls (owner, 2026-11-28), that a moving
 * platform's walls (WALK rides, #1006), and a moving part's inside an
 * assembly (#1012), follow it from the same corner, and
 * that the blocks' own walls did not move.
 */

import { describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import { flatten, fromPayload, newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { placedPose } from '../../lib/pose'
import { fieldMatrix } from '../TerrainLayer'
import { placeShard } from '../WorldShards'
import { useCyberspace, alignedOrigin } from '../../store/useCyberspace'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import { cellCentre, deployPoint, itemCentre, shardOrigin, type AxisName, type Position, type ViewAxes } from '../../lib/space'
import { withConstrain } from '../../lib/walkConstrain'
import { clearWalls, entryFor, setWallTime, stepLimit, wallsBuilt, type WallItem } from '../../store/walkWalls'
import { withAnim } from '../../lib/anim'
import { motionOffset, walkMotionOf } from '../../lib/walkMotion'
import { TerrainWorld } from '../../lib/terrain/world'
import { chunkWallItems } from '../../lib/terrain/walls'
import { generate } from '../../lib/terrain/generate'
import { chunkOf } from '../../lib/terrain/coords'
import { solid } from '../../lib/terrain/blocks'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes
/** The view frame WorldShards draws in by default: render Z is cyberspace -Z. */
const FLIPPED: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } } as ViewAxes

/** A closed box from lo to hi, in model units, wound outward, that holds a walker. */
function box(lo: number[], hi: number[], unit = 0): ShardModel {
  const vertices = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]])
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
  const faces = quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]])
  const s = fromPayload({ v: 2, name: 'box', unit, mode: 'solid', vertices, colors: vertices.map(() => 1), faces }, `box-${lo}-${hi}-${unit}`)
  if (!s) throw new Error('box')
  return withConstrain(s, 'all')
}

/** Where `shard` hidden at `at` is drawn, as the scene draws it (placeShard and its pose), in render units: low and high corners. */
function drawnBounds(shard: ShardModel, at: Position, anchor: Position, scaleExp: number, axes: ViewAxes): [number[], number[]] {
  const p = placeShard({ key: 'k', at, height: 10, plane: 0, shard }, alignedOrigin(anchor, scaleExp), scaleExp, axes)
  const pos = flatten(shard, placedPose(axes)).positions
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let j = 0; j < pos.length; j += 3) for (let i = 0; i < 3; i++) {
    const v = p.centre[i] + pos[j + i] * p.scale
    lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v)
  }
  return [lo, hi]
}

describe('a workshop cube hidden at G fills block cell G', () => {
  // The field's origin: a chunk corner.
  const ORIGIN = { x: 0x1000000n, y: 0x2000000n, z: 0x3000000n, plane: 0 }
  const field = { world: { origin: ORIGIN } } as never

  for (const scaleExp of [0, 1, 3]) {
    it(`at zoom 2^${scaleExp}`, () => {
      const anchor = { x: ORIGIN.x + 40n, y: ORIGIN.y + 10n, z: ORIGIN.z + 40n }
      useCyberspace.setState({ anchor, scaleExp })
      commitAnchor(anchor)
      commitScale(scaleExp)
      const k = 2 ** scaleExp
      // The block at (44, 12, 37) from the field's origin: gibson G.
      const d: [number, number, number] = [44, 12, 37]
      const G = { x: ORIGIN.x + 44n, y: ORIGIN.y + 12n, z: ORIGIN.z + 37n }
      const m = fieldMatrix(field, AXES, scaleExp, new Matrix4())
      const blockLow = new Vector3(d[0], d[1], d[2]).applyMatrix4(m)
      const blockHigh = new Vector3(d[0] + 1, d[1] + 1, d[2] + 1).applyMatrix4(m)
      // A unit-0 cube from lattice 0 to 1, hidden at G, measured where it is drawn.
      const [lo, hi] = drawnBounds(box([0, 0, 0], [1, 1, 1]), G, anchor, scaleExp, AXES)
      // In gibsons: no offset at all, at the low corner or the high one.
      for (let i = 0; i < 3; i++) {
        expect((lo[i] - blockLow.getComponent(i)) * k).toBeCloseTo(0, 9)
        expect((hi[i] - blockHigh.getComponent(i)) * k).toBeCloseTo(0, 9)
      }
    })
  }

  it('fills it along a flipped axis too, and in the view frame the world draws in', () => {
    const anchor = { x: ORIGIN.x + 40n, y: ORIGIN.y + 10n, z: ORIGIN.z + 40n }
    const G = { x: ORIGIN.x + 44n, y: ORIGIN.y + 12n, z: ORIGIN.z + 37n }
    const m = fieldMatrix(field, FLIPPED, 0, new Matrix4())
    const a = new Vector3(44, 12, 37).applyMatrix4(m), b = new Vector3(45, 13, 38).applyMatrix4(m)
    const [lo, hi] = drawnBounds(box([0, 0, 0], [1, 1, 1]), G, anchor, 0, FLIPPED)
    for (let i = 0; i < 3; i++) {
      expect(lo[i]).toBeCloseTo(Math.min(a.getComponent(i), b.getComponent(i)), 9)
      expect(hi[i]).toBeCloseTo(Math.max(a.getComponent(i), b.getComponent(i)), 9)
    }
  })

  it('is half a gibson from where a mark of the same gibson is drawn (itemCentre), on every axis', () => {
    const anchor = { x: ORIGIN.x + 40n, y: ORIGIN.y + 10n, z: ORIGIN.z + 40n }
    const G = { x: ORIGIN.x + 44n, y: ORIGIN.y + 12n, z: ORIGIN.z + 37n }
    for (const axes of [AXES, FLIPPED]) {
      const corner = shardOrigin(G, alignedOrigin(anchor, 0), 0, axes)
      const centre = itemCentre(G, alignedOrigin(anchor, 0), 0, axes)
      // Back half a gibson on X and Y, on to the far side on Z: (x, y, z + 1).
      ;[axes.right, axes.up, axes.out].forEach((a, i) => expect(centre[i] - corner[i]).toBe((a.axis === 'z' ? -0.5 : 0.5) * a.dir))
    }
  })
})

describe('the deploy ghost fills the cursor cube at 2^0', () => {
  it('draws a 1 by 1 by 1 cube exactly over the cursor cell, along forward and flipped axes', () => {
    const anchor: Position = { x: (5n << 40n) + 3n, y: (7n << 40n) + 9n, z: (9n << 40n) + 1n }
    const cursor: Position = { x: anchor.x + 4n, y: anchor.y - 2n, z: anchor.z + 7n }
    const origin = alignedOrigin(anchor, 0)
    for (const axes of [AXES, FLIPPED]) {
      // At 2^0 the deploy point is the cursor's own gibson, whatever the bag's height.
      const at = deployPoint(cursor, 0, 6)
      expect(at).toEqual(cursor)
      const [lo, hi] = drawnBounds(box([0, 0, 0], [1, 1, 1]), at, anchor, 0, axes)
      const c = cellCentre(cursor, origin, 0, axes)
      for (let i = 0; i < 3; i++) {
        expect(lo[i]).toBeCloseTo(c[i] - 0.5, 9)
        expect(hi[i]).toBeCloseTo(c[i] + 0.5, 9)
      }
    }
  })
})

describe("WALK's walls are where the shard is drawn", () => {
  const AT: Position = { x: (1n << 60n) + 16n, y: (3n << 58n) + 16n, z: (5n << 57n) + 16n }
  const off = (dx: number, dy: number, dz: number): Position => ({ x: AT.x + BigInt(dx), y: AT.y + BigInt(dy), z: AT.z + BigInt(dz) })
  const AX: AxisName[] = ['x', 'y', 'z']

  async function wallsOf(shard: ShardModel, at: Position = AT, height = 12): Promise<WallItem[]> {
    clearWalls()
    const item: WallItem = { key: `k-${Math.random()}`, at, height, plane: 1, shard }
    entryFor(item)
    await wallsBuilt()
    return [item]
  }
  /** Every gibson a walker can step into, one step at a time from `start`, inside lo..hi (offsets from AT). */
  function reachable(items: WallItem[], start: number[], lo: number[], hi: number[]): Set<string> {
    const seen = new Set([start.join(',')])
    const q = [start]
    while (q.length) {
      const c = q.shift()!
      for (let a = 0; a < 3; a++) for (const d of [1, -1] as const) {
        const n = [...c]; n[a] += d
        if (n.some((v, k) => v < lo[k] || v > hi[k]) || seen.has(n.join(','))) continue
        if (stepLimit(off(c[0], c[1], c[2]), AX[a], d, 1n, items).reach === 1n) { seen.add(n.join(',')); q.push(n) }
      }
    }
    return seen
  }

  it('a unit cube hidden at G keeps a walker out of gibson G and no other', async () => {
    const items = await wallsOf(box([0, 0, 0], [1, 1, 1]))
    const free = reachable(items, [-2, -2, -2], [-2, -2, -2], [2, 2, 2])
    expect(free.has('0,0,0')).toBe(false)
    expect(free.size).toBe(5 ** 3 - 1)
    // From each of its six neighbours, a step into it is held, and a step along it is not.
    for (let a = 0; a < 3; a++) for (const d of [1, -1] as const) {
      const n = [0, 0, 0]; n[a] = -d
      expect(stepLimit(off(n[0], n[1], n[2]), AX[a], d, 3n, items).reach).toBe(0n)
      const along = AX[(a + 1) % 3]
      expect(stepLimit(off(n[0], n[1], n[2]), along, 1, 1n, items).reach).toBe(1n)
    }
    // On it: a walker in the gibson above it is held from falling into it.
    expect(stepLimit(off(0, 1, 0), 'y', -1, 1n, items, true).reach).toBe(0n)
  })

  it('a two-gibson cube (unit 1) hidden at G keeps a walker out of the eight gibsons it is drawn over', async () => {
    // From (x, y, z + 1) toward its own +X, +Y and +Z: X and Y from G up two, Cyberspace's Z from z + 1 down two.
    const items = await wallsOf(box([0, 0, 0], [1, 1, 1], 1))
    const free = reachable(items, [-2, -2, -2], [-2, -2, -3], [3, 3, 2])
    for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) for (let z = -1; z < 1; z++) expect(free.has(`${x},${y},${z}`)).toBe(false)
    expect(free.size).toBe(6 ** 3 - 8)
  })

  it('a floor whose top is at its origin holds a walker in the gibson on it, half a gibson above its face', async () => {
    // Before, a walker on such a floor stood a gibson higher, at origin y + 1.
    const items = await wallsOf(box([-4, -1, -4], [4, 0, 4]))
    expect(stepLimit(off(0, 0, 0), 'y', -1, 1n, items, true).reach).toBe(0n)
    expect(stepLimit(off(0, 1, 0), 'y', -1, 1n, items, true).reach).toBe(1n)
    // An 8-wide floor holds walkers on exactly 8 gibsons across, -4 to 3: they partition as blocks do.
    const held = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4].filter((x) => stepLimit(off(x, 0, 0), 'y', -1, 1n, items, true).reach === 0n)
    expect(held).toEqual([-4, -3, -2, -1, 0, 1, 2, 3])
  })

  it('a cube at the top gibson of its region holds a walker coming back from the next region, as it is drawn there', async () => {
    // Hidden at the last gibson of a 2^4 region on x: drawn whole, its high face on the region wall.
    const top = off(15, 0, 0)
    const base = { ...top, x: (top.x >> 4n) << 4n }
    const last = { ...top, x: base.x + 15n }
    const items = await wallsOf(box([0, 0, 0], [1, 1, 1]), last, 4)
    const next = { ...last, x: last.x + 1n }
    expect(stepLimit(next, 'x', -1, 1n, items).reach).toBe(0n)
    // The part cut away at the wall holds nothing: a box three long from the same gibson is cut at the wall, and its far face is no wall.
    const past = await wallsOf(box([0, 0, 0], [3, 1, 1]), last, 4)
    const beyond = { ...last, x: last.x + 3n }
    expect(stepLimit(beyond, 'x', -1, 1n, past).reach).toBe(1n)
  })
})

describe("a moving platform's walls are where it is drawn, from the same corner", () => {
  const AT: Position = { x: (1n << 60n) + 16n, y: (3n << 58n) + 16n, z: (5n << 57n) + 16n }
  const off = (dx: number, dy: number, dz: number): Position => ({ x: AT.x + BigInt(dx), y: AT.y + BigInt(dy), z: AT.z + BigInt(dz) })
  /** The owner's elevator's lift (walkRide.test.ts): 16 gibsons up at unit 0, 15 s a cycle, 3 s at each stop. */
  const LIFT = [['lift', 'y', 1920, 20, 1, 15, 0]]
  /** A Unix second at the start of a cycle: the car at its bottom stop. */
  const T0 = 1_800_000_000
  const AX: AxisName[] = ['x', 'y', 'z']

  it('a unit cube on a lift keeps a walker out of the gibson it is drawn over, at the bottom stop and at the top', async () => {
    const car = withAnim(box([0, 0, 0], [1, 1, 1]), LIFT).shard
    const motions = walkMotionOf(car)
    expect(motions).not.toBeNull()
    clearWalls()
    setWallTime(T0)
    const items: WallItem[] = [{ key: 'lift-car', at: AT, height: 12, plane: 1, shard: car }]
    entryFor(items[0])
    await wallsBuilt()
    // At rest it is drawn exactly over gibson G (the cube tests above), and so are its walls.
    const [restLo, restHi] = drawnBounds(car, AT, AT, 0, AXES)
    for (const t of [T0 + 1, T0 + 9]) {
      setWallTime(t)
      // Where the scene draws it then: the rest bounds moved by the motion (AXES: render is cyberspace).
      const o = motionOffset({ motions: motions!, unit: car.unit, pose: null }, t, false)
      const lo = restLo.map((v, i) => v + o[i]), hi = restHi.map((v, i) => v + o[i])
      // A whole gibson at each stop: 0 at the bottom, 16 at the top.
      expect(o.map((v) => v + 0)).toEqual([0, t === T0 + 1 ? 0 : 16, 0])
      for (let i = 0; i < 3; i++) expect(hi[i] - lo[i]).toBeCloseTo(1, 12)
      const held = [0, 1, 2].map((i) => Math.round(lo[i] - restLo[i]))
      // The gibson it is drawn over holds a walker out from every side; the gibsons round it do not.
      for (let a = 0; a < 3; a++) for (const d of [1, -1] as const) {
        const n = [...held]; n[a] -= d
        expect(stepLimit(off(n[0], n[1], n[2]), AX[a], d, 3n, items).reach).toBe(0n)
        const along = AX[(a + 1) % 3]
        expect(stepLimit(off(n[0], n[1], n[2]), along, 1, 1n, items).reach).toBe(1n)
      }
      // A walker on it, in the gibson over it, is held from falling in.
      expect(stepLimit(off(held[0], held[1] + 1, held[2]), 'y', -1, 1n, items, true).reach).toBe(0n)
      // Where it was at the other stop, nothing holds a walker now.
      const other = t === T0 + 1 ? 16 : 0
      expect(stepLimit(off(0, other + 1, 0), 'y', -1, 1n, items, true).reach).toBe(1n)
    }
  })
})

describe("a moving part's walls inside an assembly are where it is drawn, from the assembly's corner", () => {
  const AT: Position = { x: (1n << 60n) + 16n, y: (3n << 58n) + 16n, z: (5n << 57n) + 16n }
  const off = (dx: number, dy: number, dz: number): Position => ({ x: AT.x + BigInt(dx), y: AT.y + BigInt(dy), z: AT.z + BigInt(dz) })
  const LIFT = [['lift', 'y', 1920, 20, 1, 15, 0]]
  const T0 = 1_800_000_000
  const AX: AxisName[] = ['x', 'y', 'z']
  const PK = 'a'.repeat(64)
  const ADDR = `33331:${PK}:car`

  it('a lifting unit cube placed at the origin of an assembly hidden at G holds a walker out of gibson G at the bottom stop and G + 16 at the top', async () => {
    // An assembly that is nothing but the arrangement (DECK-0003 §1.9), carrying its one object, so nothing is fetched.
    const car = withAnim(box([0, 0, 0], [1, 1, 1]), LIFT).shard
    const asm = withConstrain({
      ...newShard('Lift assembly'), mode: 'solid', vertices: [], faces: [], author: PK,
      refs: [['a', ADDR]], parts: [{ ref: 0, at: [0, 0, 0], turn: [0, 0, 0], step: 0 }],
      objects: { [ADDR]: toPayload({ ...car, author: PK }) },
    } as ShardModel, 'off')
    clearWalls()
    setWallTime(T0)
    const items: WallItem[] = [{ key: 'lift-asm', at: AT, height: 12, plane: 1, shard: asm }]
    entryFor(items[0])
    for (let n = 0; n < 20; n++) await new Promise((r) => setTimeout(r, 0))
    expect(entryFor(items[0]).movers).toHaveLength(1)
    for (const [t, y] of [[T0 + 1, 0], [T0 + 9, 16]] as const) {
      setWallTime(t)
      for (let a = 0; a < 3; a++) for (const d of [1, -1] as const) {
        const n = [0, y, 0]; n[a] -= d
        expect(stepLimit(off(n[0], n[1], n[2]), AX[a], d, 3n, items).reach).toBe(0n)
        const along = AX[(a + 1) % 3]
        expect(stepLimit(off(n[0], n[1], n[2]), along, 1, 1n, items).reach).toBe(1n)
      }
      expect(stepLimit(off(0, y + 1, 0), 'y', -1, 1n, items, true).reach).toBe(0n)
      // Where it was at the other stop, nothing holds a walker now.
      expect(stepLimit(off(0, 16 - y + 1, 0), 'y', -1, 1n, items, true).reach).toBe(1n)
    }
  })
})

describe("the blocks' own walls did not move", () => {
  it('holds a walker out of a solid block and on top of a surface block', async () => {
    const AX = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as const
    const origin = chunkOf(0x1234560n, 0x2345670n, 0x3456780n, 0)
    const world = new TerrainWorld(origin, AX as never)
    const slot = world.slotAt(0, 0, 0, true)!
    const g = generate(origin)
    world.setBlocks(slot.key, g.blocks, g.blocks.slice())
    const items = chunkWallItems(world, slot)
    clearWalls()
    for (const w of items) entryFor(w)
    await wallsBuilt()
    // A solid cell with open air above it and beside it on -x, inside the chunk.
    let found: [number, number, number] | null = null
    for (let y = 2; y < 30 && !found; y++) for (let z = 2; z < 30 && !found; z++) for (let x = 2; x < 30 && !found; x++) {
      if (solid(world.blockCs(x, y, z)) && !solid(world.blockCs(x, y + 1, z)) && !solid(world.blockCs(x - 1, y, z))) found = [x, y, z]
    }
    expect(found).not.toBeNull()
    const [x, y, z] = found!
    const P = (dx: number, dy: number, dz: number): Position => ({ x: slot.base.x + BigInt(x + dx), y: slot.base.y + BigInt(y + dy), z: slot.base.z + BigInt(z + dz) })
    // Standing on it, in the gibson above: held from falling in.
    expect(stepLimit(P(0, 1, 0), 'y', -1, 1n, items, true).reach).toBe(0n)
    // Beside it: held from stepping in.
    expect(stepLimit(P(-1, 0, 0), 'x', 1, 1n, items).reach).toBe(0n)
  })
})
