/**
 * shardOriginAdditive.test.ts - a shard's origin is chosen by its own
 * `origin` field (DECK-0003 §1.21; owner's go, 2026-11-30: the additive
 * design).
 *
 * - Absent, or any value but the exact word "corner": the gibson's CENTRE,
 *   cut half a gibson outside its region's walls, exactly as every shard was
 *   drawn before the field. No shard already hidden moves.
 * - "corner": the gibson's LOW CORNER in Cyberspace's axes, (x, y, z), cut
 *   at the region's walls. A shape built on whole units from it along
 *   Cyberspace's +X, +Y and +Z, as the workshop's bench builds, fills whole
 *   blocks' cells (DECK-0009 §2.1).
 *
 * The two conventions live side by side in one world here: an old centre
 * shard and a new corner shard, each drawn, cut, ghosted and walled where its
 * own field says. Also: a moving platform (#1006) and a moving part inside an
 * assembly (#1012) from the corner, the game's walls, a chest's look, and the
 * field carried through sno-core's read and write.
 */

import { describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import { flatten, fromPayload, newShard, toPayload, type ShardModel, type ShardVertex } from 'sno-core/shards'
import { placedPose } from '../../lib/pose'
import { fieldMatrix } from '../TerrainLayer'
import { placeShard } from '../WorldShards'
import { lookCorner, lookFrame } from '../ChestLooks'
import { useCyberspace, alignedOrigin } from '../../store/useCyberspace'
import { commitAnchor, commitScale } from '../../lib/renderFrame'
import { alignTo, cellCentre, cornerDeployPoint, deployPoint, itemCentre, placedCornerStep, placedStep, placedStepOf, shardDeployPoint, shardOrigin, type AxisName, type Position, type ViewAxes } from '../../lib/space'
import { cornerTurnShift, turnForDeploy, type Turns } from '../../lib/turn'
import { ticksOf } from 'sno-core/shards'
import { FRAME_CENTRE, REGION_CUT_MARGIN, WALK_CUT_MARGIN, regionBox, shardCut, shardRegionBox, walkCutMargin } from '../../lib/clip'
import { ORIGIN_CORNER, originIsCorner, withOrigin } from '../../lib/shardOrigin'
import { withConstrain } from '../../lib/walkConstrain'
import { clearWalls, entryFor, setWallTime, stepLimit, wallsBuilt, type WallItem } from '../../store/walkWalls'
import { withAnim } from '../../lib/anim'
import { motionOffset, walkMotionOf } from '../../lib/walkMotion'
import { blocked } from '../../lib/games/play'
import { posedLook, posedWrapper, type Look } from '../../lib/looks'
import { pendingCorner, type LookChoice } from '../../store/useShards'

const AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes
/** The view frame WorldShards draws in by default: render Z is cyberspace -Z. */
const FLIPPED: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } } as ViewAxes

/** A model coordinate as whole units and ticks (120 a unit), as lib/terrain/walls.ts writes one. */
function vtx(x: number, y: number, z: number): ShardVertex {
  const p: [number, number, number] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const t: [number, number, number] = [Math.round((x - p[0]) * 120), Math.round((y - p[1]) * 120), Math.round((z - p[2]) * 120)]
  return t.some((v) => v !== 0) ? { p, t, c: [1, 1, 1] } : { p, c: [1, 1, 1] }
}

/**
 * A closed box from lo to hi, wound outward, that holds a walker; "corner"
 * when `corner`, no field otherwise. In sno-core's model frame, which is the
 * workshop bench's: Cyberspace's axes, the wire's Z negated (DECK-0003 §2),
 * so a box from [0, 0, 0] to [1, 1, 1] is the block the bench stamps at its
 * origin (review of #988, B1; benchCornerLanding.test.ts builds it with the
 * bench's own STAMP).
 */
function box(lo: number[], hi: number[], corner: boolean, unit = 0): ShardModel {
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => vtx(i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]))
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
  const faces = quads.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]] as Array<[number, number, number]>)
  const s: ShardModel = { ...newShard(`box ${lo} ${hi} ${unit} ${corner}`), unit, extent: 16, mode: 'solid', vertices: corners, faces }
  return withOrigin(withConstrain(s, 'all'), corner)
}

/** A unit cube built from its origin on whole units: the workshop's new shard, lined up with blocks. */
const cornerCube = (unit = 0): ShardModel => box([0, 0, 0], [1, 1, 1], true, unit)
/** A unit cube built about its origin: how a builder lined a shard up with the gibsons before the field. */
const centreCube = (unit = 0): ShardModel => box([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5], false, unit)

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

describe('the field is read forgiving, and carried', () => {
  it('reads only the exact word "corner" as the corner; everything else is the centre', () => {
    const cases: Array<[unknown, boolean, string]> = [
      [undefined, false, 'absent: every shard hidden before the field'],
      ['corner', true, 'the word'],
      ['Corner', false, 'another case'],
      ['CORNER', false, 'upper case'],
      [' corner', false, 'a space'],
      ['', false, 'empty'],
      ['centre', false, 'a word the field does not have'],
      ['center', false, 'nor this one'],
      ['low-corner', false, 'a word a later revision may add'],
      [1, false, 'a number'],
      [true, false, 'a boolean'],
      [['corner'], false, 'an array'],
      [{ origin: 'corner' }, false, 'an object'],
      [null, false, 'null'],
    ]
    for (const [value, want, why] of cases) {
      const s: ShardModel = value === undefined ? newShard('x') : { ...newShard('x'), extra: { origin: value } }
      expect(originIsCorner(s), why).toBe(want)
    }
    expect(originIsCorner(null)).toBe(false)
  })

  it('withOrigin writes the word or takes the field away, and leaves the same object when it already says so', () => {
    const plain = newShard('plain')
    const on = withOrigin(plain, true)
    expect(on.extra?.origin).toBe(ORIGIN_CORNER)
    expect(withOrigin(on, true)).toBe(on)
    expect(withOrigin(plain, false)).toBe(plain)
    const off = withOrigin({ ...on, extra: { ...on.extra, glow: ['light', 60, 50] } }, false)
    expect(off.extra).toEqual({ glow: ['light', 60, 50] })
    // An unknown word is taken away when the author chooses the centre.
    expect(withOrigin({ ...plain, extra: { origin: 'low-corner' } }, false).extra).toBeUndefined()
  })

  it('withOrigin clears a field a later sno-core lifts to the top level, which would outvote `extra` (review of #988, L5)', () => {
    const lifted = { ...newShard('lifted'), origin: 'corner' } as ShardModel & { origin?: unknown }
    expect(originIsCorner(lifted)).toBe(true)
    // Already the corner: untouched.
    expect(withOrigin(lifted, true)).toBe(lifted)
    // Off: gone from both places, so the centre is read.
    const off = withOrigin({ ...lifted, extra: { origin: 'corner', glow: ['light', 60, 50] } }, false) as typeof lifted
    expect('origin' in off).toBe(false)
    expect(off.extra).toEqual({ glow: ['light', 60, 50] })
    expect(originIsCorner(off)).toBe(false)
    // On over another word at the top level: that word goes, and the corner is written where this client writes it.
    const on = withOrigin({ ...newShard('w'), origin: 'low-corner' } as ShardModel, true) as typeof lifted
    expect('origin' in on).toBe(false)
    expect(on.extra?.origin).toBe(ORIGIN_CORNER)
    expect(originIsCorner(on)).toBe(true)
  })

  it('travels through sno-core read and write untouched, as a field it does not know', () => {
    const wire = { v: 2, name: 'c', unit: 0, mode: 'solid', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], colors: [1, 1, 1], faces: [[0, 1, 2]], origin: 'corner' }
    const read = fromPayload(wire, 'c')!
    expect(originIsCorner(read)).toBe(true)
    expect((toPayload(read) as { origin?: unknown }).origin).toBe('corner')
    // An old payload without it is written back without it: an edit never moves an old shard.
    const { origin: _, ...old } = wire
    void _
    expect('origin' in (toPayload(fromPayload(old, 'o')!) as object)).toBe(false)
  })
})

describe('an old centre shard and a new corner shard in one world', () => {
  // The field's origin: a chunk corner.
  const ORIGIN = { x: 0x1000000n, y: 0x2000000n, z: 0x3000000n, plane: 0 }
  const field = { world: { origin: ORIGIN } } as never
  const anchor = { x: ORIGIN.x + 40n, y: ORIGIN.y + 10n, z: ORIGIN.z + 40n }
  // Two neighbouring gibsons: the old shard at G1, the new one at G2.
  const d1: [number, number, number] = [44, 12, 37]
  const d2: [number, number, number] = [46, 12, 37]
  const G = (d: number[]): Position => ({ x: ORIGIN.x + BigInt(d[0]), y: ORIGIN.y + BigInt(d[1]), z: ORIGIN.z + BigInt(d[2]) })

  for (const scaleExp of [0, 1, 3]) for (const axes of [AXES, FLIPPED]) {
    it(`each fills its own block cell, at zoom 2^${scaleExp}, ${axes.out.dir === 1 ? 'forward' : 'flipped'} Z`, () => {
      useCyberspace.setState({ anchor, scaleExp })
      commitAnchor(anchor)
      commitScale(scaleExp)
      const k = 2 ** scaleExp
      const m = fieldMatrix(field, axes, scaleExp, new Matrix4())
      for (const [shard, d] of [[centreCube(), d1], [cornerCube(), d2]] as const) {
        const a = new Vector3(d[0], d[1], d[2]).applyMatrix4(m), b = new Vector3(d[0] + 1, d[1] + 1, d[2] + 1).applyMatrix4(m)
        const [lo, hi] = drawnBounds(shard, G(d), anchor, scaleExp, axes)
        for (let i = 0; i < 3; i++) {
          expect((lo[i] - Math.min(a.getComponent(i), b.getComponent(i))) * k, shard.name).toBeCloseTo(0, 9)
          expect((hi[i] - Math.max(a.getComponent(i), b.getComponent(i))) * k, shard.name).toBeCloseTo(0, 9)
        }
      }
    })
  }

  it('an old shard is drawn exactly where it always was: at its gibson\'s centre (itemCentre)', () => {
    for (const axes of [AXES, FLIPPED]) for (const scaleExp of [0, 2, 9]) {
      const origin = alignedOrigin(anchor, scaleExp)
      // Built on whole units from its origin, without the field: half a gibson off the blocks, as it was hidden.
      const old = box([0, 0, 0], [1, 1, 1], false)
      expect(placeShard({ key: 'old', at: G(d1), height: 10, plane: 0, shard: old }, origin, scaleExp, axes).centre).toEqual(itemCentre(G(d1), origin, scaleExp, axes))
    }
  })

  it('the same cube drawn from the corner is half a gibson from the centre on every axis: back on X, Y and Z, to (x, y, z)', () => {
    for (const axes of [AXES, FLIPPED]) {
      const corner = shardOrigin(G(d1), alignedOrigin(anchor, 0), 0, axes, true)
      const centre = shardOrigin(G(d1), alignedOrigin(anchor, 0), 0, axes, false)
      expect(centre).toEqual(itemCentre(G(d1), alignedOrigin(anchor, 0), 0, axes))
      ;[axes.right, axes.up, axes.out].forEach((a, i) => expect(centre[i] - corner[i]).toBe(0.5 * a.dir))
    }
  })

  it('cuts each at its own region cut: the old one half a gibson outside the walls, the new one at the walls', () => {
    // Hidden one gibson in from the low corner of a 2^4 region on X.
    const at: Position = { x: (7n << 4n) + 1n, y: (3n << 4n) + 8n, z: (5n << 4n) + 4n }
    const old = placeShard({ key: 'old', at, height: 4, plane: 0, shard: centreCube() }, at, 0, FLIPPED)
    const fresh = placeShard({ key: 'new', at, height: 4, plane: 0, shard: cornerCube() }, at, 0, FLIPPED)
    // From the centre (1.5 gibsons from the low wall), half a gibson out: -2. From the corner (1 from it), at it: -1.
    expect(old.clip.min[0]).toBe(-2)
    expect(old.clip.max[0]).toBe(15)
    expect(fresh.clip.min[0]).toBe(-1)
    expect(fresh.clip.max[0]).toBe(15)
    // Z, flipped in this frame: the corner frame sits at z, the walls at -4 and +12 about it, so -12 and +4, flipped.
    expect(fresh.clip.min[2]).toBe(-12)
    expect(fresh.clip.max[2]).toBe(4)
    // The old cut is exactly what every reader cut before the field (regionBox's default).
    expect(old.clip).toEqual(regionBox(at, 4, 0, FLIPPED))
    expect(shardCut(false)).toEqual({ margin: REGION_CUT_MARGIN, from: FRAME_CENTRE })
  })
})

describe('the deploy ghost shows where each lands', () => {
  it('at 2^0, a corner cube built from its origin and an old cube built about it both fill the cursor cell', () => {
    const anchor: Position = { x: (5n << 40n) + 3n, y: (7n << 40n) + 9n, z: (9n << 40n) + 1n }
    const cursor: Position = { x: anchor.x + 4n, y: anchor.y - 2n, z: anchor.z + 7n }
    const origin = alignedOrigin(anchor, 0)
    for (const axes of [AXES, FLIPPED]) {
      const at = deployPoint(cursor, 0, 6)
      expect(at).toEqual(cursor)
      const c = cellCentre(cursor, origin, 0, axes)
      for (const shard of [cornerCube(), centreCube()]) {
        const [lo, hi] = drawnBounds(shard, at, anchor, 0, axes)
        for (let i = 0; i < 3; i++) {
          expect(lo[i]).toBeCloseTo(c[i] - 0.5, 9)
          expect(hi[i]).toBeCloseTo(c[i] + 0.5, 9)
        }
        // The ghost is sealed by the same box the placed shard is (ShardGhost shardRegionBox).
        expect(shardRegionBox(at, 6, 0, axes, originIsCorner(shard))).toEqual(placeShard({ key: 'g', at, height: 6, plane: 0, shard }, origin, 0, axes).clip)
      }
    }
  })
})

describe("WALK's walls are where each shard is drawn, both in one world", () => {
  const AT: Position = { x: (1n << 60n) + 16n, y: (3n << 58n) + 16n, z: (5n << 57n) + 16n }
  const off = (dx: number, dy: number, dz: number, at: Position = AT): Position => ({ x: at.x + BigInt(dx), y: at.y + BigInt(dy), z: at.z + BigInt(dz) })
  const AX: AxisName[] = ['x', 'y', 'z']

  async function wallsOf(list: Array<{ shard: ShardModel; at: Position; height?: number }>): Promise<WallItem[]> {
    clearWalls()
    const items: WallItem[] = list.map((w, n) => ({ key: `k-${n}-${Math.random()}`, at: w.at, height: w.height ?? 12, plane: 1, shard: w.shard }))
    for (const w of items) entryFor(w)
    await wallsBuilt()
    return items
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

  it('an old centre cube at G and a new corner cube at G + 3 each keep a walker out of their own gibson and no other', async () => {
    const items = await wallsOf([{ shard: centreCube(), at: AT }, { shard: cornerCube(), at: off(3, 0, 0) }])
    const free = reachable(items, [-2, -2, -2], [-2, -2, -2], [5, 2, 2])
    expect(free.has('0,0,0')).toBe(false)
    expect(free.has('3,0,0')).toBe(false)
    expect(free.size).toBe(8 * 5 * 5 - 2)
    for (const at of [[0, 0, 0], [3, 0, 0]]) {
      // From each of its six neighbours, a step into it is held, and a step along it is not.
      for (let a = 0; a < 3; a++) for (const d of [1, -1] as const) {
        const n = [...at]; n[a] -= d
        expect(stepLimit(off(n[0], n[1], n[2]), AX[a], d, 1n, items).reach).toBe(0n)
        expect(stepLimit(off(n[0], n[1], n[2]), AX[(a + 1) % 3], 1, 1n, items).reach).toBe(1n)
      }
      // On it: a walker in the gibson above is held from falling in.
      expect(stepLimit(off(at[0], 1, at[2]), 'y', -1, 1n, items, true).reach).toBe(0n)
    }
  })

  it('a two-gibson corner cube (unit 1) keeps a walker out of the eight gibsons it is drawn over: up X, Y and Z from G', async () => {
    const items = await wallsOf([{ shard: cornerCube(1), at: AT }])
    const free = reachable(items, [-2, -2, -2], [-2, -2, -3], [3, 3, 2])
    for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) expect(free.has(`${x},${y},${z}`)).toBe(false)
    expect(free.size).toBe(6 ** 3 - 8)
  })

  it('a corner cube at the top gibson of its region holds a walker coming back from the next region; what is cut away holds nothing', async () => {
    const last = { ...AT, x: ((AT.x >> 4n) << 4n) + 15n }
    const items = await wallsOf([{ shard: cornerCube(), at: last, height: 4 }])
    expect(stepLimit(off(1, 0, 0, last), 'x', -1, 1n, items).reach).toBe(0n)
    // Three long from the same gibson: cut at the region's wall, so its far face is no wall.
    const past = await wallsOf([{ shard: box([0, 0, 0], [3, 1, 1], true), at: last, height: 4 }])
    expect(stepLimit(off(3, 0, 0, last), 'x', -1, 1n, past).reach).toBe(1n)
    // WALK cuts a corner shard at the walls, and an old one a hair inside its half-gibson cut, as before.
    expect(walkCutMargin(true)).toBe(0)
    expect(walkCutMargin(false)).toBe(WALK_CUT_MARGIN)
  })
})

describe("a moving corner platform's walls follow it from the corner (#1006)", () => {
  const AT: Position = { x: (1n << 60n) + 16n, y: (3n << 58n) + 16n, z: (5n << 57n) + 16n }
  const off = (dx: number, dy: number, dz: number): Position => ({ x: AT.x + BigInt(dx), y: AT.y + BigInt(dy), z: AT.z + BigInt(dz) })
  /** The owner's elevator's lift (walkRide.test.ts): 16 gibsons up at unit 0, 15 s a cycle, 3 s at each stop. */
  const LIFT = [['lift', 'y', 1920, 20, 1, 15, 0]]
  const T0 = 1_800_000_000
  const AX: AxisName[] = ['x', 'y', 'z']

  it('a corner unit cube on a lift keeps a walker out of the gibson it is drawn over, at the bottom stop and at the top', async () => {
    const car = withAnim(cornerCube(), LIFT).shard
    const motions = walkMotionOf(car)
    expect(motions).not.toBeNull()
    clearWalls()
    setWallTime(T0)
    const items: WallItem[] = [{ key: 'lift-car', at: AT, height: 12, plane: 1, shard: car }]
    entryFor(items[0])
    await wallsBuilt()
    const [restLo] = drawnBounds(car, AT, AT, 0, AXES)
    for (const t of [T0 + 1, T0 + 9]) {
      setWallTime(t)
      const o = motionOffset({ motions: motions!, unit: car.unit, pose: null }, t, false)
      expect(o.map((v) => v + 0)).toEqual([0, t === T0 + 1 ? 0 : 16, 0])
      const held = [0, 1, 2].map((i) => Math.round(restLo[i] + o[i] - restLo[i]))
      for (let a = 0; a < 3; a++) for (const d of [1, -1] as const) {
        const n = [...held]; n[a] -= d
        expect(stepLimit(off(n[0], n[1], n[2]), AX[a], d, 3n, items).reach).toBe(0n)
        expect(stepLimit(off(n[0], n[1], n[2]), AX[(a + 1) % 3], 1, 1n, items).reach).toBe(1n)
      }
      expect(stepLimit(off(held[0], held[1] + 1, held[2]), 'y', -1, 1n, items, true).reach).toBe(0n)
      const other = t === T0 + 1 ? 16 : 0
      expect(stepLimit(off(0, other + 1, 0), 'y', -1, 1n, items, true).reach).toBe(1n)
    }
  })
})

describe("a moving part inside a corner assembly follows the assembly's corner, whatever the part says (#1012)", () => {
  const AT: Position = { x: (1n << 60n) + 16n, y: (3n << 58n) + 16n, z: (5n << 57n) + 16n }
  const off = (dx: number, dy: number, dz: number): Position => ({ x: AT.x + BigInt(dx), y: AT.y + BigInt(dy), z: AT.z + BigInt(dz) })
  const LIFT = [['lift', 'y', 1920, 20, 1, 15, 0]]
  const T0 = 1_800_000_000
  const AX: AxisName[] = ['x', 'y', 'z']
  const PK = 'a'.repeat(64)
  const ADDR = `33331:${PK}:car`

  // The part carries no field and is built on whole units from its origin: a placed object ignores the field,
  // so where it lands is the assembly's placement alone, from the assembly's own corner.
  it('a lifting unit cube placed at the origin of a corner assembly hidden at G holds a walker out of G at the bottom and G + 16 at the top', async () => {
    const car = withAnim(box([0, 0, 0], [1, 1, 1], false), LIFT).shard
    const asm = withOrigin(withConstrain({
      ...newShard('Lift assembly'), mode: 'solid', vertices: [], faces: [], author: PK,
      refs: [['a', ADDR]], parts: [{ ref: 0, at: [0, 0, 0], turn: [0, 0, 0], step: 0 }],
      objects: { [ADDR]: toPayload({ ...car, author: PK }) },
    } as ShardModel, 'off'), true)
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
        expect(stepLimit(off(n[0], n[1], n[2]), AX[(a + 1) % 3], 1, 1n, items).reach).toBe(1n)
      }
      expect(stepLimit(off(0, y + 1, 0), 'y', -1, 1n, items, true).reach).toBe(0n)
      expect(stepLimit(off(0, 16 - y + 1, 0), 'y', -1, 1n, items, true).reach).toBe(1n)
    }
  })
})

describe("the game's walls follow each shard's field (lib/games/play.ts)", () => {
  it('an old centre cube and a new corner cube in one game world each block a step into their own gibson only', () => {
    const base: Position = { x: 1n << 40n, y: 1n << 40n, z: 1n << 40n }
    const at = (dx: number, dy: number, dz: number): Position => ({ x: base.x + BigInt(dx), y: base.y + BigInt(dy), z: base.z + BigInt(dz) })
    const world = [
      { key: 'old', shard: centreCube(), at: at(4, 4, 4), height: 6 },
      { key: 'new', shard: cornerCube(), at: at(8, 4, 4), height: 6 },
    ]
    for (const x of [4, 8]) {
      expect(blocked(at(x - 1, 4, 4), 'x', 1, world)).toBe(true)
      expect(blocked(at(x + 1, 4, 4), 'x', -1, world)).toBe(true)
      expect(blocked(at(x, 5, 4), 'y', -1, world)).toBe(true)
      expect(blocked(at(x, 4, 3), 'z', 1, world)).toBe(true)
      expect(blocked(at(x, 4, 5), 'z', -1, world)).toBe(true)
      // Beside it, along it: free.
      expect(blocked(at(x - 1, 4, 4), 'y', 1, world)).toBe(false)
    }
    // Between them, nothing.
    expect(blocked(at(6, 4, 4), 'x', 1, world)).toBe(false)
  })
})

describe("a chest's look is placed and cut as its own field says (DECK-0004 §3.6)", () => {
  it('a custom corner look is cut at its region\'s walls, an old one half a gibson outside them', () => {
    const at: Position = { x: (7n << 4n) + 1n, y: (3n << 4n) + 8n, z: (5n << 4n) + 4n }
    const w = { key: 'chest', at, height: 4, plane: 1 as const, author: 'b'.repeat(64) }
    for (const corner of [true, false]) {
      const closed = withOrigin({ ...newShard('Look'), mode: 'solid', vertices: [], faces: [] } as ShardModel, corner)
      const look = { name: 'custom', kind: 'chest', closed } as unknown as Look
      const f = lookFrame(w, look, closed, [0, 0, 0], 0, AXES, new Map())
      expect(f.clip).toEqual(shardRegionBox(at, 4, 0, FLIPPED, corner))
      expect(f.clip!.min[0]).toBe(corner ? -1 : -2)
    }
  })
})

describe('the deploy keeps a corner shard in the cursor\'s cube', () => {
  /** A model's bounds in its own model frame (the wire's Z negated), in units. */
  function bounds(s: ShardModel): [number[], number[]] {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
    for (const v of s.vertices) { const t = ticksOf(v); for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], t[a] / 120); hi[a] = Math.max(hi[a], t[a] / 120) } }
    return [lo, hi]
  }

  it('a turned corner cube is moved back onto its own cell, for every quarter turn about each axis and a mix', () => {
    const turns: Turns[] = []
    for (let axis = 0; axis < 3; axis++) for (let q = 1; q < 4; q++) { const t: Turns = [0, 0, 0]; t[axis] = q; turns.push(t) }
    turns.push([1, 1, 0], [1, 2, 3], [3, 1, 2])
    for (const t of turns) {
      const out = turnForDeploy(cornerCube(), t, true)
      // The cell from its origin along Cyberspace's +X, +Y and +Z: [0, 1] on every axis in this frame.
      expect(bounds(out), `turn ${t}`).toEqual([[0, 0, 0], [1, 1, 1]])
      // Whole units, so whole gibsons at any unit.
      for (const c of cornerTurnShift(t)) expect(Number.isInteger(c)).toBe(true)
    }
  })

  it('a turned shape keeps its turn: a 2 by 1 by 1 bar turned a quarter about Y lies along Z, starting in the cursor\'s cell', () => {
    const bar = box([0, 0, 0], [2, 1, 1], true)
    // In this frame, a quarter turn about Y takes +Z toward +X: the bar along X turns to lie along this frame's -Z,
    // its first unit moved back onto the cursor's cell [0, 1] and its second in the cell past it.
    expect(bounds(turnForDeploy(bar, [0, 1, 0], true))).toEqual([[0, 0, -1], [1, 1, 1]])
  })

  it('a centre shard is turned about its gibson\'s centre and never moved, and no turn is no change', () => {
    const c = centreCube()
    expect(bounds(turnForDeploy(c, [0, 1, 0], false))).toEqual(bounds(c))
    const k = cornerCube()
    expect(turnForDeploy(k, [0, 0, 0], true)).toBe(k)
  })

  for (const k of [0, 1, 3]) {
    it(`at step ${k}, a unit cube at unit ${k} deployed from the corner fills the cursor's cube exactly, and the ghost is sealed where it lands`, () => {
      const anchor: Position = { x: (5n << 40n) + 3n, y: (7n << 40n) + 9n, z: (9n << 40n) + 1n }
      const cursor: Position = { x: anchor.x + 13n, y: anchor.y - 6n, z: anchor.z + 21n }
      for (const axes of [AXES, FLIPPED]) {
        const at = cornerDeployPoint(cursor, k, 6)
        expect(shardDeployPoint(cursor, k, 6, true)).toEqual(at)
        expect(shardDeployPoint(cursor, k, 6, false)).toEqual(deployPoint(cursor, k, 6))
        // The hidden gibson is inside the cursor's block, so the region holds it.
        for (const a of ['x', 'y', 'z'] as const) expect(alignTo(at[a], k)).toBe(alignTo(cursor[a], k))
        const [lo, hi] = drawnBounds(cornerCube(k), at, anchor, k, axes)
        const c = cellCentre(cursor, alignedOrigin(anchor, k), k, axes)
        for (let i = 0; i < 3; i++) {
          expect(lo[i]).toBeCloseTo(c[i] - 0.5, 9)
          expect(hi[i]).toBeCloseTo(c[i] + 0.5, 9)
        }
      }
    })
  }

  it('one rule for a look: only a custom look whose model says corner', () => {
    const corner = withOrigin({ ...newShard('L'), mode: 'solid', vertices: [], faces: [] } as ShardModel, true)
    expect(lookCorner({ name: 'custom', closed: corner })).toBe(true)
    expect(lookCorner({ name: 'treasure', closed: corner })).toBe(false)
    expect(lookCorner({ name: 'custom', closed: withOrigin(corner, false) })).toBe(false)
  })

  it("a look reads one origin, its closed model's, open or closed, everywhere (review of #988, L1, L2)", () => {
    const closed = withOrigin({ ...newShard('closed'), mode: 'solid', vertices: [], faces: [] } as ShardModel, true)
    const open = withOrigin(closed, false)
    // An open model that says otherwise does not move the chest as it opens.
    expect(lookCorner({ name: 'custom', closed })).toBe(true)
    expect(lookCorner({ name: 'custom', closed: open })).toBe(false)
    // Placing a chest: a built-in look never snaps to the corner, whatever its model says; a custom one by its closed model.
    const pendingFor = (look: LookChoice) => pendingCorner({ pending: { type: 'chest', look } as never, pendingShard: () => null })
    expect(pendingFor({ from: 'model', closed, open })).toBe(true)
    expect(pendingFor({ from: 'model', closed: open, open: closed })).toBe(false)
    expect(pendingFor({ from: 'builtin', name: 'treasure' })).toBe(false)
  })
})

describe('EDIT starts a corner shard\'s ghost exactly on it', () => {
  it('the step is the largest whose corner snap is the item\'s own point, so PLACE moves nothing', () => {
    const base = 1n << 40n
    // The reviewer's case: a corner shard at (9, 9, 9) snaps nowhere coarser; the centre rule would say step 1, ghost at (8, 8, 9).
    const odd = { x: base + 9n, y: base + 9n, z: base + 9n }
    expect(placedStep(odd, 6)).toBe(1)
    expect(placedCornerStep(odd, 6)).toBe(0)
    expect(placedStepOf(odd, 6, true)).toBe(0)
    expect(placedStepOf(odd, 6, false)).toBe(1)
    for (const k of [0, 1, 2, 3]) {
      const cursor = { x: base + 37n, y: base + 21n, z: base + 50n }
      const at = cornerDeployPoint(cursor, k, 6)
      const step = placedCornerStep(at, 6)
      expect(step).toBeGreaterThanOrEqual(k)
      expect(cornerDeployPoint(at, step, 6)).toEqual(at)
    }
  })
})

describe('a turned corner look lands where its ghost and the compose preview show it', () => {
  /** A model's bounds in its own model frame, in units. */
  function bounds(s: ShardModel): [number[], number[]] {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
    for (const v of s.vertices) { const t = ticksOf(v); for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], t[a] / 120); hi[a] = Math.max(hi[a], t[a] / 120) } }
    return [lo, hi]
  }
  it('a Y quarter turn: the posed look (the landing) equals turnForDeploy (the ghost and ChestCompose), in its own cell', () => {
    const look = box([0, 0, 0], [2, 1, 1], true)
    const landed = posedLook(look, { unit: 0, turn: [0, 1, 0], constrain: 'opaque' })
    const shown = turnForDeploy(look, [0, 1, 0], true)
    expect(landed.vertices).toEqual(shown.vertices)
    expect(bounds(landed)).toEqual([[0, 0, -1], [1, 1, 1]])
    // A look without the field turns about its centre, as before.
    const old = box([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5], false)
    expect(bounds(posedLook(old, { unit: 0, turn: [0, 1, 0], constrain: 'opaque' }))).toEqual(bounds(old))
  })
  it('a feed wrapper that carries the field moves its placement by whole units, as the ghost does', () => {
    const wrapper = withOrigin({ ...newShard('W'), mode: 'solid', vertices: [], faces: [], refs: [['a', `33331:${'a'.repeat(64)}:x`]], parts: [{ ref: 0, at: [0, 0, 0], turn: [0, 0, 0], step: 0 }] } as ShardModel, true)
    const posed = posedWrapper(wrapper, { unit: 0, turn: [0, 1, 0] })
    expect(posed.parts![0].at).toEqual(turnForDeploy(wrapper, [0, 1, 0], true).parts![0].at)
    expect(posed.parts![0].at).toEqual([0, 0, 120])
  })
})
