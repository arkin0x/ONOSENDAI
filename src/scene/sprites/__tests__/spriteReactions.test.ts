/** The sprites' reactions in the scene (reactionInputs.ts): drawn as you see them, the engine's frame never changed. */
import { describe, expect, it } from 'vitest'
import { avatarDrawn } from '../../../lib/avatarDrawn'
import { EYE_AHEAD, extentOf, eyeInFrame, LandedHops, meInFrame, RING_SHARE, ringClear, SpriteReactions, type FieldAxes, type ReactableFrame } from '../reactionInputs'
import type { FieldSprite } from '../spriteField'

const at = { x: 1000n, y: 2000n, z: 3000n }
const AXES: FieldAxes = { cell: 1, axis: [0, 1, 2], dir: [1, 1, 1], matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }

function sprite(i: number, b18: number): FieldSprite {
  const digest = new Uint8Array(32).fill(128)
  digest[18] = b18
  return { id: `s${i}`, idBytes: new Uint8Array(33), lights: 5, reachQ: 200, boidSeed: Uint8Array.of(i, 2, 3, 4), side: 'blue', hardness: 6, hue: 128, digest }
}

function frameOf(sprites: FieldSprite[], centres: number[], cls: number[], block = 100): ReactableFrame {
  const n = sprites.length
  return {
    count: n, sprites, block, centre: Float64Array.from(centres),
    units: Float64Array.from(centres.map((c) => c * 65536 + 7)), drawn: Float64Array.from(centres.map((c) => c * 65536 + 7)),
    show: new Uint8Array(n).fill(1), rho: new Float32Array(n).fill(1), cls: Uint8Array.from(cls),
  }
}

/** You at gibson (x, y, z) from the view's corner: the avatar's world point (field cell centre is 0.5 in). */
const standAt = (x: number, y: number, z: number, now: number): void => { avatarDrawn.at.set(x - 0.5, y - 0.5, z - 0.5); avatarDrawn.stamp = now }

describe('SpriteReactions', () => {
  it('a shy sprite near you is drawn moved away; the engine\'s own frame, which cards and sightings read, is untouched', () => {
    const r = new SpriteReactions()
    const f = frameOf([sprite(0, 10)], [20, 0, 0], [3])
    const before = Float64Array.from(f.centre), unitsBefore = Float64Array.from(f.units)
    let out = r.step(f, at, 0, AXES, 0, 0, 0, 0)
    for (let k = 1; k <= 60; k++) { standAt(10, 0, 0, k * 33); out = r.step(f, at, 0, AXES, k / 30, 1 / 30, k * 33, 0) }
    expect(out.centre[0]).toBeGreaterThan(20.5)
    // Its units move with it, by the same gibsons, so its speed reads true.
    expect((out.units[0] - f.units[0]) / 65536).toBeCloseTo(out.centre[0] - 20, 6)
    expect(out.mood![0]).toBeLessThan(-0.1)
    expect(Array.from(f.centre)).toEqual(Array.from(before))
    expect(Array.from(f.units)).toEqual(Array.from(unitsBefore))
  })

  it('the landfall swarm is drawn where it is; with you unknown nothing near moves', () => {
    const r = new SpriteReactions()
    const f = frameOf([sprite(0, 10), sprite(1, 10)], [12, 0, 0, 0, 12, 0], [7, 3])
    let out = r.step(f, at, 0, AXES, 0, 0, 0, 0)
    for (let k = 1; k <= 30; k++) { standAt(10, 0, 0, k * 33); out = r.step(f, at, 0, AXES, k / 30, 1 / 30, k * 33, 0) }
    expect(out.centre[0]).toBe(12)
    // Your avatar's place a long while old: not known.
    const r2 = new SpriteReactions()
    for (let k = 1; k <= 30; k++) out = r2.step(f, at, 0, AXES, k / 30, 1 / 30, 100000 + k * 33, 0)
    expect(Array.from(out.centre).slice(0, 6)).toEqual([12, 0, 0, 0, 12, 0])
  })

  it('a trail follower never reacts: its lights sit on fixed cells', () => {
    const r = new SpriteReactions()
    const f = frameOf([sprite(0, 10), sprite(1, 10)], [12, 0, 0, 12, 0, 0], [9, 3])
    let out = r.step(f, at, 0, AXES, 0, 0, 0, 0)
    for (let k = 1; k <= 30; k++) { standAt(10, 0, 0, k * 33); out = r.step(f, at, 0, AXES, k / 30, 1 / 30, k * 33, 0) }
    expect(out.centre[0]).toBe(12)
    // The resident beside it, as shy, moves.
    expect(out.centre[3]).not.toBe(12)
  })

  it('the view\'s corner moving keeps a moved sprite where it was drawn in the world', () => {
    const r = new SpriteReactions()
    const f = frameOf([sprite(0, 10)], [20, 0, 0], [3])
    let out = r.step(f, at, 0, AXES, 0, 0, 0, 0)
    for (let k = 1; k <= 60; k++) { standAt(10, 0, 0, k * 33); out = r.step(f, at, 0, AXES, k / 30, 1 / 30, k * 33, 0) }
    const offset = out.centre[0] - 20
    // The corner moves 5 gibsons up x: the engine now gives the sprite at 15; you too are 5 nearer the corner.
    const moved = { ...at, x: at.x + 5n }
    const f2 = frameOf([sprite(0, 10)], [15, 0, 0], [3])
    standAt(5, 0, 0, 61 * 33)
    out = r.step(f2, moved, 0, AXES, 61 / 30, 1 / 30, 61 * 33, 0)
    expect(out.centre[0] - 15).toBeCloseTo(offset, 0)
  })

  it('another plane, or a jump too far, starts again', () => {
    const r = new SpriteReactions()
    const f = frameOf([sprite(0, 10)], [20, 0, 0], [3])
    let out = r.step(f, at, 0, AXES, 0, 0, 0, 0)
    for (let k = 1; k <= 60; k++) { standAt(10, 0, 0, k * 33); out = r.step(f, at, 0, AXES, k / 30, 1 / 30, k * 33, 0) }
    expect(out.centre[0]).toBeGreaterThan(20.5)
    avatarDrawn.stamp = 0
    out = r.step(f, at, 1, AXES, 3, 1 / 30, 3000, 0)
    expect(out.centre[0]).toBe(20)
  })

  it('the ring of your place is measured from the camera\'s distance to you, in gibsons; a body reaches past its radius by its design', () => {
    standAt(10, 0, 0, 1)
    // The camera 20 render units behind you; a render unit is 4 gibsons here (cell 4, matrix scale 1).
    const f: FieldAxes = { ...AXES, cell: 4, eye: [9.5, -0.5, 19.5] }
    expect(ringClear(f)).toBeCloseTo(RING_SHARE * 20 * 4, 6)
    expect(ringClear({ ...AXES })).toBe(0)
    expect(extentOf({ ...sprite(0, 0), kindId: undefined })).toBe(1)
  })

  it('your hops count as landing only once your chain is known: a chain that loads, or another identity, is taken note of anew', () => {
    const l = new LandedHops()
    const ev = (id: string): never => ({ id, pubkey: 'p', created_at: 1, kind: 333, tags: [], content: '', sig: '' }) as never
    expect(l.next([], at, 0, 'me')).toEqual([])
    // The chain loads: its old events never land.
    expect(l.next([ev('spawn'), ev('h1'), ev('h2')], at, 0, 'me')).toEqual([])
    // Another identity with a longer chain: none of it lands either.
    expect(l.next([ev('s2'), ev('x1'), ev('x2'), ev('x3')], at, 0, 'other')).toEqual([])
  })

  it('with the camera at your avatar (your eye), what reacts to you gathers a little ahead of it, where you see it', () => {
    standAt(10, 0, 0, 1)
    const out = { x: 0, y: 0, z: 0 }
    // The camera at your avatar, looking along +x.
    expect(meInFrame({ ...AXES, eye: [9.5, -0.5, -0.5], forward: [1, 0, 0] }, out, 1)).toBe(true)
    expect(out.x).toBeCloseTo(10 + EYE_AHEAD, 6)
    // The camera well behind you: your avatar itself.
    expect(meInFrame({ ...AXES, eye: [0, -0.5, -0.5], forward: [1, 0, 0] }, out, 1)).toBe(true)
    expect(out.x).toBeCloseTo(10, 6)
    // The camera itself, in the engine's frame.
    expect(eyeInFrame({ ...AXES, eye: [9.5, -0.5, -0.5] }, out)).toBe(true)
    expect([out.x, out.y, out.z].map((n) => Math.round(n * 1e6) / 1e6)).toEqual([10, 0, 0])
    // The ring is measured where they gather.
    expect(ringClear({ ...AXES, eye: [9.5, -0.5, -0.5], forward: [1, 0, 0] })).toBeCloseTo(RING_SHARE * EYE_AHEAD, 6)
  })
})
