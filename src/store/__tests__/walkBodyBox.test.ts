/**
 * walkBodyBox.test.ts - the walker collides with its avatar's box, not its
 * feet alone (arkinox, 2026-12-08, item #33; store/walkStep.ts, the body;
 * lib/avatar.ts avatarBodyHeight; store/walkBody.ts walkerBody).
 *
 * TERRAIN's blocks (lib/terrain/walls.ts), a floor with, along +z at x 8:
 * blocks at head height, a gap one block tall, a gap two blocks tall, a block
 * to step up onto, and a ceiling three blocks up to jump under. With the
 * point alone, the head went into the block over it and the eye with it:
 *
 * - a block at any height the body fills holds it, walking and flying;
 * - a gap lower than the avatar is never squeezed through, one as tall
 *   passes;
 * - the feet still stand on the floor, settle, climb and jump, and a jump
 *   or a flight up stops with the head under the ceiling.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { TerrainWorld, CHUNK_CELLS } from '../../lib/terrain/world'
import { terrainWallItems } from '../../lib/terrain/walls'
import { chunkOf } from '../../lib/terrain/coords'
import { avatarBodyHeight } from '../../lib/avatar'
import type { Position } from '../../lib/space'
import { clearWalls, type WallItem } from '../walkWalls'
import { standing, walkStep } from '../walkStep'
import { jumpRise, JUMP_HEIGHT } from '../walkGravity'
import { BODY_MIN, bodyOf, setTriedAvatar, walkerBody } from '../walkBody'

const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as const
const STONE = 1

/** The floor's blocks are at cs y FLOOR_Y; the walker's point is a gibson over them, its feet on their tops. */
const FLOOR_Y = 10
const S = FLOOR_Y + 1

/** The Ship's height (his avatar: 0.8 to 1.4 gibsons over its origin), a two-block avatar, and the default icosahedron. */
const SHIP = 1.4
const TWO = 2
const ICO = 1

let origin: { x: bigint; y: bigint; z: bigint }

/**
 * The field: a floor at y 10, x 4 to 12, z 2 to 29, and over it along x 8
 * two blocks hanging at head height (y 12 and 13, z 6: too high a riser to
 * step onto); a roof two blocks thick a block over the walker (y 12 and 13,
 * z 10 to 11: a gap one block tall), one two blocks over (y 13 and 14, z 15
 * to 16: two blocks tall) with a block lower at x 11 z 17; a block on the
 * floor (y 11, z 21) to step up onto; a ceiling three blocks over (y 14,
 * z 25). At x 6 z 6 one block floats at head height, its top a step up.
 */
function field(): WallItem[] {
  return fieldWith(() => {})
}

/** The field, changed by `edit` before its walls are made. */
function fieldWith(edit: (world: TerrainWorld) => void): WallItem[] {
  const base = chunkOf(0x1234560n, 0x2345670n, 0x3456780n, 0)
  origin = base
  const world = new TerrainWorld(base, AXES as never)
  const slot = world.slotAt(0, 0, 0, true)!
  world.setBlocks(slot.key, new Uint8Array(CHUNK_CELLS), new Uint8Array(CHUNK_CELLS))
  for (let x = 4; x <= 12; x++) {
    for (let z = 2; z <= 29; z++) world.setCs(x, FLOOR_Y, z, STONE)
    for (let z = 10; z <= 11; z++) { world.setCs(x, S + 1, z, STONE); world.setCs(x, S + 2, z, STONE) }
    for (let z = 15; z <= 16; z++) { world.setCs(x, S + 2, z, STONE); world.setCs(x, S + 3, z, STONE) }
  }
  world.setCs(11, S + 1, 17, STONE)
  world.setCs(8, S + 1, 6, STONE)
  world.setCs(8, S + 2, 6, STONE)
  world.setCs(6, S + 1, 6, STONE)
  world.setCs(8, S, 21, STONE)
  world.setCs(8, S + 3, 25, STONE)
  edit(world)
  return terrainWallItems(world)
}

/** The field with the one-block gap's roof a single block thick at x 9 (its y 13 cells there taken away). */
function thinRoof(): WallItem[] {
  return fieldWith((world) => { for (let z = 10; z <= 11; z++) world.setCs(9, S + 2, z, 0) })
}

/** The field with a ceiling over z 20 at x 8, its underside 2.5 over the floor's top (y 13): two fits standing, not lifted a gibson. */
function lowOverRiser(): WallItem[] {
  return fieldWith((world) => world.setCs(8, S + 2, 20, STONE))
}

const cs = (x: number, y: number, z: number): Position => ({ x: origin.x + BigInt(x), y: origin.y + BigInt(y), z: origin.z + BigInt(z) })
const anywhere = (): boolean => true

/** A level walk of `n` presses of one gibson along z from `from`, under gravity or not, with a body: where it ends. */
function walk(from: Position, dir: 1 | -1, n: number, items: readonly WallItem[], gravity: boolean, body: number): { to: Position; by: WallItem | null } {
  let at = from
  let by: WallItem | null = null
  for (let k = 0; k < n; k++) {
    const s = walkStep(at, 'z', dir, 1n, items, gravity, undefined, body)
    by = s.by ?? by
    at = s.to
  }
  return { to: at, by }
}

beforeEach(() => clearWalls())

describe('a block at head height holds the body', () => {
  it('the Ship and a two-block avatar stop before it, walking and flying, the block named', () => {
    const items = field()
    for (const gravity of [true, false]) {
      for (const body of [SHIP, TWO]) {
        clearWalls()
        const s = walk(cs(8, S, 3), 1, 4, items, gravity, body)
        expect(s.to).toEqual(cs(8, S, 5))
        expect(s.by?.terrain).toBe(true)
      }
    }
  })

  it('the point alone went in under it, as did the icosahedron, a block tall, which fits there', () => {
    const items = field()
    expect(walk(cs(8, S, 3), 1, 4, items, false, 0).to).toEqual(cs(8, S, 7))
    expect(walk(cs(8, S, 3), 1, 4, items, true, ICO).to).toEqual(cs(8, S, 7))
  })

  it('one block floating at head height, its top 2 over the feet: held, walking and flying, never stepped up onto (arkinox, 2026-12-10)', () => {
    const items = field()
    for (const body of [SHIP, TWO]) {
      for (const gravity of [true, false]) {
        clearWalls()
        const s = walkStep(cs(6, S, 5), 'z', 1, 1n, items, gravity, undefined, body)
        expect(s.to).toEqual(cs(6, S, 5))
        expect(s.by?.terrain).toBe(true)
      }
    }
  })

  it('a roof a block thick over a gap a block tall: held at its mouth, never stepped up onto its top', () => {
    // At x 9 the one-block gap's roof (y 12 and 13, z 10 to 11) is thinned to one block: only y 12 is left there.
    const thin = thinRoof()
    for (const body of [SHIP, TWO]) {
      clearWalls()
      expect(walk(cs(9, S, 7), 1, 4, thin, true, body).to).toEqual(cs(9, S, 9))
    }
  })

  it('the lift is clear for the whole body: a ceiling over where you stand holds the step up a riser would give', () => {
    // A riser of 1 at z 21 (x 8), and a ceiling a body's height over the floor at z 20 only: the head would pass through it lifting.
    const items = lowOverRiser()
    expect(walkStep(cs(8, S, 20), 'z', 1, 1n, items, true, undefined, TWO).to).toEqual(cs(8, S, 20))
    // With the head clear (the icosahedron, a gibson tall, fits the 2 under it lifted by 1) it climbs as before.
    clearWalls()
    expect(walkStep(cs(8, S, 20), 'z', 1, 1n, items, true, undefined, ICO).to).toEqual(cs(8, S + 1, 21))
  })

  it('a press of several gibsons at a coarser zoom stops there too', () => {
    const items = field()
    expect(walkStep(cs(8, S, 3), 'z', 1, 4n, items, true, undefined, TWO).to).toEqual(cs(8, S, 5))
    expect(walkStep(cs(8, S, 3), 'z', 1, 4n, items, false, undefined, TWO).to).toEqual(cs(8, S, 5))
  })
})

describe('gaps: a block tall holds a taller avatar, two blocks tall lets a two-block avatar through', () => {
  it('a one-block gap holds a two-block avatar and the Ship at its mouth, walking and flying', () => {
    const items = field()
    for (const gravity of [true, false]) {
      for (const body of [SHIP, TWO]) {
        clearWalls()
        const s = walk(cs(8, S, 7), 1, 6, items, gravity, body)
        expect(s.to).toEqual(cs(8, S, 9))
        expect(s.by?.terrain).toBe(true)
      }
    }
  })

  it('the icosahedron, a block tall, goes through the one-block gap', () => {
    const items = field()
    expect(walk(cs(8, S, 8), 1, 6, items, true, ICO).to).toEqual(cs(8, S, 14))
    expect(walk(cs(8, S, 8), 1, 6, items, false, ICO).to).toEqual(cs(8, S, 14))
  })

  it('a two-block gap lets a two-block avatar through; a taller one is held at its mouth', () => {
    const items = field()
    for (const gravity of [true, false]) {
      clearWalls()
      expect(walk(cs(8, S, 13), 1, 6, items, gravity, TWO).to).toEqual(cs(8, S, 19))
      clearWalls()
      expect(walk(cs(8, S, 13), 1, 6, items, gravity, 2.5).to).toEqual(cs(8, S, 14))
    }
  })

  it('a body already short of room (HOPped in) walks along and out, never trapped, but not into a gap a block lower', () => {
    const items = field()
    // A three-block avatar in the two-block gap: out either way.
    expect(walk(cs(8, S, 15), 1, 4, items, true, 3).to).toEqual(cs(8, S, 19))
    expect(walk(cs(8, S, 16), -1, 4, items, true, 3).to).toEqual(cs(8, S, 12))
    // At x 11 the gap drops to one block at z 17: held before it.
    expect(walk(cs(11, S, 15), 1, 4, items, true, 3).to).toEqual(cs(11, S, 16))
  })
})

describe('the feet still stand on the floor, climb and jump', () => {
  it('a two-block avatar stands on the floor, walks along it at its height, and a press down stops on it', () => {
    const items = field()
    expect(standing(cs(8, S, 3), items, true)).toBe(true)
    const s = walk(cs(5, S, 3), 1, 5, items, true, TWO)
    expect(s.to).toEqual(cs(5, S, 8))
    expect(standing(s.to, items, true)).toBe(true)
    expect(walkStep(cs(5, S + 6, 4), 'y', -1, 16n, items, false, undefined, TWO).to).toEqual(cs(5, S, 4))
  })

  it('the step up onto a block is as it was, with a body or without', () => {
    const items = field()
    for (const body of [0, ICO, SHIP, TWO]) {
      clearWalls()
      expect(walkStep(cs(8, S, 20), 'z', 1, 1n, items, true, undefined, body).to).toEqual(cs(8, S + 1, 21))
    }
  })

  it('a jump in the open rises its full height, with a body or without', () => {
    const items = field()
    expect(jumpRise(cs(5, S, 4), items, anywhere, JUMP_HEIGHT, undefined, TWO).rise).toBe(BigInt(JUMP_HEIGHT))
    expect(jumpRise(cs(5, S, 4), items, anywhere).rise).toBe(BigInt(JUMP_HEIGHT))
  })

  it('a jump under a ceiling three blocks up stops with the head under it, not the point', () => {
    const items = field()
    // The point alone rises to a gibson under the ceiling: 2.
    expect(jumpRise(cs(8, S, 25), items, anywhere).rise).toBe(2n)
    // A two-block avatar rises 1, the Ship 1, the icosahedron 2.
    const two = jumpRise(cs(8, S, 25), items, anywhere, JUMP_HEIGHT, undefined, TWO)
    expect(two.rise).toBe(1n)
    expect(two.by?.terrain).toBe(true)
    expect(jumpRise(cs(8, S, 25), items, anywhere, JUMP_HEIGHT, undefined, SHIP).rise).toBe(1n)
    expect(jumpRise(cs(8, S, 25), items, anywhere, JUMP_HEIGHT, undefined, ICO).rise).toBe(2n)
  })

  it('flying up under the two-block gap\'s ceiling: a two-block avatar stays, the icosahedron rises a gibson', () => {
    const items = field()
    expect(walkStep(cs(8, S, 15), 'y', 1, 1n, items, false, undefined, TWO).to).toEqual(cs(8, S, 15))
    expect(walkStep(cs(8, S, 15), 'y', 1, 4n, items, false, undefined, ICO).to).toEqual(cs(8, S + 1, 15))
  })
})

describe('the avatar\'s box (lib/avatar.ts avatarBodyHeight, store/walkBody.ts)', () => {
  /** A shard with vertices at these heights, in gibsons at unit 0 (multiples of 1/120). */
  const shape = (ys: number[], unit = 0): ShardModel => ({
    ...newShard('Avatar'),
    unit,
    vertices: ys.map((y) => {
      const t = Math.round(y * 120)
      const p = Math.floor(t / 120)
      const r = t - p * 120
      return r !== 0 ? { p: [0, p, 0], t: [0, r, 0], c: [1, 1, 1] } : { p: [0, p, 0], c: [1, 1, 1] }
    }) as ShardModel['vertices'],
  })

  it('the top of its own vertices over its origin, in gibsons; what is under the origin holds nothing', () => {
    expect(avatarBodyHeight(shape([0.8, 1.4]))).toBeCloseTo(1.4, 9)
    expect(avatarBodyHeight(shape([-0.5, 0.5]))).toBeCloseTo(0.5, 9)
    expect(avatarBodyHeight(shape([-2, -1]))).toBe(0)
  })

  it('scaled by its unit, and shrunk with an avatar past the size limit, as it is drawn', () => {
    expect(avatarBodyHeight(shape([0, 1], 1))).toBeCloseTo(2, 9)
    // Reaching 8 gibsons from its centre: shrunk to MAX_AVATAR_RADIUS, 4.
    expect(avatarBodyHeight(shape([0, 8]))).toBeCloseTo(4, 9)
  })

  it('no avatar, or a shape with no vertices: the icosahedron, a gibson tall', () => {
    expect(avatarBodyHeight(null)).toBe(1)
    expect(avatarBodyHeight(shape([]))).toBe(1)
  })

  it('the body is never less than a gibson, nor than the eye: a flat avatar, or one wholly under its origin, still needs room', () => {
    expect(BODY_MIN).toBe(1)
    expect(bodyOf(shape([0, 0.1]))).toBe(1)
    expect(bodyOf(shape([-2, -1]))).toBe(1)
    expect(bodyOf(null)).toBe(1)
    expect(bodyOf(shape([0, 1.4]))).toBeCloseTo(1.4, 9)
    // An eye chosen above the box (2.5 gibsons): the body reaches it.
    expect(bodyOf({ ...shape([0, 1]), extra: { eye: [0, 300, 0] } })).toBeCloseTo(2.5, 9)
    setTriedAvatar(() => shape([-2, -1]))
    expect(walkerBody()).toBe(1)
    setTriedAvatar(() => null)
  })

  it('walkerBody reads the avatar worn, or the one TRY WALK walks as', () => {
    expect(walkerBody()).toBe(1)
    setTriedAvatar(() => shape([0, 1.5]))
    expect(walkerBody()).toBeCloseTo(1.5, 9)
    setTriedAvatar(() => null)
  })
})
