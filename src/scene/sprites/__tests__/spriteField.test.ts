import { describe, expect, it } from 'vitest'
import { HalfFloatType, Mesh, PerspectiveCamera, UnsignedByteType, Vector2 } from 'three'
import { ease, FADE_S, ONE_GLOW_CELLS, ONE_GLOW_PX, SMALL_BODY, SMALL_LEAST, smallShare, RANGE_FADE_FROM, rangeFade, SpriteField, STILL_LIGHT, type FieldFrame, type FieldSprite, type FieldView } from '../spriteField'
import {
  drawSpriteBuffer, GLOW_LIGHT, glowRadius, haloRadius, haloShare, KIND_GLOW, KIND_LIGHT, MAX_INSTANCES, MAX_LIGHTS, MAX_SPRITES, newSpriteRig, SPRITE_LAYER, spriteColour, spriteGeometry,
  MAX_TAILS, TAIL_FROM, TAIL_MAX,
} from '../spriteLights'
import { reachOf, spriteView, SPRITES_MAX_SCALE, SPRITES_NEAR_GIBSONS, SPRITES_RANGE_CELLS } from '../../Sprites'
import { classesForWidth, classReach, REACH_MIN_CELLS, REACH_RANGES, regionCount, travellerReach, viewBoxes } from '../../../lib/sprites/near'
import type { ViewAxes } from '../../../lib/space'
import { sha256 } from '@noble/hashes/sha2.js'
import { StirCells, stirHead, stirPlan } from '../../../lib/sprites/stirring'
import { STIR_LIGHT } from '../stirLook'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const out = () => ({ head: new Float32Array(MAX_INSTANCES * 3), tail: new Float32Array(MAX_INSTANCES * 4), look: new Float32Array(MAX_INSTANCES * 4), seed: new Float32Array(MAX_INSTANCES * 2) })
const view = (over: Partial<FieldView> = {}): FieldView => ({ cell: 1, axis: [0, 1, 2], dir: [1, 1, 1], matrix: IDENTITY, eye: [0, 0, 20], pxPerUnit: 800, ...over })
/** The rules below are checked with sprites coming and going at once; the fades have their own tests. */
const MOVING = { reduced: false, tails: true, fadeS: 0 }

function sprite(i: number, lights: number, side: FieldSprite['side'] = 'blue'): FieldSprite {
  const idBytes = Uint8Array.from({ length: 33 }, (_, k) => (i * 37 + k * 11) & 255)
  return { id: `s${i}`, idBytes, lights, reachQ: 200, boidSeed: Uint8Array.of(i, 2, 3, 4), side, hardness: side === 'pale' ? 2 : 6, hue: 128 }
}

/** A frame of sprites at these centres (gibsons from the view's gibson), each with a body radius. */
function frameOf(list: Array<{ s: FieldSprite; at: [number, number, number]; rho: number }>): FieldFrame & { centre: Float64Array; units: Float64Array; rho: Float32Array } {
  const n = list.length
  const f = { count: n, sprites: list.map((l) => l.s), centre: new Float64Array(n * 3), units: new Float64Array(n * 3), rho: new Float32Array(n) }
  list.forEach((l, i) => { f.centre.set(l.at, i * 3); f.units.set(l.at.map((v) => v * 65536), i * 3); f.rho[i] = l.rho })
  return f
}

describe('a frame of sprites', () => {
  it('gibsons become render cells for the zoom, along the view\'s axes, from the middle of the view\'s cell', () => {
    const f = frameOf([{ s: sprite(1, 1), at: [8, 24, 40], rho: 4 }])
    const o = out()
    const field = new SpriteField()
    // Cells of 16 gibsons; x runs out, y right (backwards), z up.
    const n = field.fill(f, view({ cell: 16, axis: [1, 2, 0], dir: [-1, 1, 1], eye: [0, 0, 6] }), 0, 0, MOVING, o)
    expect(n).toBe(1)
    expect([...o.head.subarray(0, 3)]).toEqual([-(24 / 16 - 0.5), 40 / 16 - 0.5, 8 / 16 - 0.5])
    // A gibson's own middle is its cell's middle at the closest zoom.
    field.fill(frameOf([{ s: sprite(1, 1), at: [0.5, 0.5, 0.5], rho: 1 }]), view(), 0, 0, MOVING, o)
    expect([...o.head.subarray(0, 3)]).toEqual([0, 0, 0])
  })

  it('a flock\'s lights are its body\'s radius from the centre at most, in its colour, with a halo for its size', () => {
    const s = sprite(2, 8, 'red')
    const f = frameOf([{ s, at: [0.5, 0.5, 0.5], rho: 2 }])
    const o = out()
    const field = new SpriteField()
    expect(field.fill(f, view(), 0, 0, MOVING, o)).toBe(8)
    expect([field.sprites, field.lights, field.instances]).toEqual([1, 8, 8])
    const [r, g, b] = spriteColour(1, 6, 128)
    for (let j = 0; j < 8; j++) {
      expect(Math.hypot(o.head[j * 3], o.head[j * 3 + 1], o.head[j * 3 + 2])).toBeLessThanOrEqual(2 * Math.sqrt(3) + 1e-6)
      expect(o.look[j * 4]).toBeCloseTo(r, 6)
      expect(o.look[j * 4 + 1]).toBeCloseTo(g, 6)
      expect(o.look[j * 4 + 2]).toBeCloseTo(b, 6)
      expect(o.look[j * 4 + 3]).toBeCloseTo(haloRadius(2), 6)
      expect(o.tail[j * 4 + 3]).toBe(1)
      expect(o.seed[j * 2 + 1]).toBe(KIND_LIGHT)
      // Eight lights share their halo.
      expect(o.seed[j * 2]).toBeCloseTo(haloShare(8), 6)
    }
  })

  it('one flock per sprite id, kept while the sprite stays listed and started again when it comes back', () => {
    const a = sprite(3, 5), b = sprite(4, 5)
    const field = new SpriteField()
    const o = out()
    const first = frameOf([{ s: a, at: [1, 1, 1], rho: 1 }, { s: b, at: [3, 1, 1], rho: 1 }])
    for (let i = 0; i < 90; i++) field.fill(first, view(), i / 30, 1 / 30, MOVING, o)
    expect(field.kept).toBe(2)
    const flockA = field.flockOf('s3')!
    expect(flockA.steps).toBeGreaterThan(80)
    // The engine's next answer lists the same sprite again (a new block): the same flock, still under way.
    field.fill(frameOf([{ s: { ...a }, at: [1, 1, 1], rho: 1 }]), view(), 3, 1 / 30, MOVING, o)
    expect(field.flockOf('s3')).toBe(flockA)
    expect(field.kept).toBe(1)
    expect(field.flockOf('s4')).toBeUndefined()
    // Gone from the list, then back: from its starting shape again.
    field.fill(frameOf([{ s: b, at: [3, 1, 1], rho: 1 }]), view(), 3.1, 1 / 30, MOVING, o)
    field.fill(first, view(), 3.2, 1 / 30, MOVING, o)
    expect(field.flockOf('s3')).not.toBe(flockA)
    expect(field.flockOf('s3')!.steps).toBeLessThanOrEqual(1)
  })

  it('under 4 pixels of body a sprite is one glow and its flock is not run', () => {
    expect(ONE_GLOW_PX).toBe(4)
    const s = sprite(5, 13)
    const o = out()
    const field = new SpriteField()
    // 0.5 cells of body 100 cells away at 800 px a cell: 4 px exactly is still a flock; a little further is one glow.
    const near = frameOf([{ s, at: [0.5, 0.5, 0.5], rho: 0.5 }])
    expect(field.fill(near, view({ eye: [0, 0, 100] }), 0, 0, MOVING, o)).toBe(13)
    const steps = field.flockOf('s5')!.steps
    for (let i = 0; i < 30; i++) expect(field.fill(near, view({ eye: [0, 0, 101] }), i / 30, 1 / 30, MOVING, o)).toBe(1)
    expect([field.sprites, field.lights, field.instances]).toEqual([1, 0, 1])
    expect(field.flockOf('s5')!.steps).toBe(steps)
    expect(o.seed[1]).toBe(KIND_GLOW)
    expect(o.tail[3]).toBe(GLOW_LIGHT)
    expect(o.look[3]).toBeCloseTo(glowRadius(0.5), 6)
    expect([...o.head.subarray(0, 3)]).toEqual([0, 0, 0])
  })

  it('at most 48 sprites and 256 lights, the nearest and largest first', () => {
    // 60 sprites of 8 lights in a row going away from the camera, listed farthest first.
    const list = Array.from({ length: 60 }, (_, i) => ({ s: sprite(100 + i, 8), at: [0.5, 0.5, 0.5 - (59 - i)] as [number, number, number], rho: 1 }))
    const o = out()
    const field = new SpriteField()
    const n = field.fill(frameOf(list), view({ eye: [0, 0, 5] }), 0, 0, MOVING, o)
    expect(field.sprites).toBe(MAX_SPRITES)
    expect(field.lights).toBe(MAX_LIGHTS)
    // 32 flocks of 8 are the 256 lights; the next 16 sprites are one glow each; the farthest 12 are not drawn.
    expect(n).toBe(256 + 16)
    expect(n).toBeLessThanOrEqual(MAX_INSTANCES)
    // The nearest sprite's lights come first.
    for (let j = 0; j < 8; j++) expect(Math.abs(o.head[j * 3 + 2])).toBeLessThanOrEqual(Math.sqrt(3))
    expect(o.seed[255 * 2 + 1]).toBe(KIND_LIGHT)
    for (let k = 256; k < n; k++) expect(o.seed[k * 2 + 1]).toBe(KIND_GLOW)
    // The glows are sprites 33 to 48 from the camera: 32 to 47 gibsons back.
    expect(o.head[256 * 3 + 2]).toBe(-32)
    expect(o.head[(n - 1) * 3 + 2]).toBe(-47)

    // A large body far off outranks a small one nearer when it covers more of the screen.
    const two = frameOf([{ s: sprite(1, 2), at: [0.5, 0.5, -9.5], rho: 0.4 }, { s: sprite(2, 3), at: [0.5, 0.5, -19.5], rho: 4 }])
    const f2 = new SpriteField()
    expect(f2.fill(two, view({ eye: [0, 0, 0] }), 0, 0, MOVING, o)).toBe(5)
    expect(o.look[3]).toBeCloseTo(haloRadius(4), 6)
    expect(o.look[3 * 4 + 3]).toBeCloseTo(haloRadius(0.4), 6)
  })

  it('a fast mover leaves a short tail and a slow one none; turning tails off leaves none', () => {
    const s = sprite(7, 1)
    const run = (speed: number, tails: boolean): { field: SpriteField; lag: number } => {
      const field = new SpriteField()
      const o = out()
      const f = frameOf([{ s, at: [0.5, 0.5, 0.5], rho: 1 }])
      for (let i = 0; i < 120; i++) {
        f.centre[0] = 0.5 + (speed * i) / 60
        f.units[0] = f.centre[0] * 65536
        field.fill(f, view(), i / 60, 1 / 60, { reduced: false, tails, fadeS: 0 }, o)
      }
      return { field, lag: Math.hypot(o.tail[0] - o.head[0], o.tail[1] - o.head[1], o.tail[2] - o.head[2]) }
    }
    const radius = haloRadius(1)
    const fast = run(3, true)
    expect(fast.field.tails).toBe(1)
    expect(fast.lag).toBeGreaterThan(TAIL_FROM * radius)
    expect(fast.lag).toBeLessThanOrEqual(TAIL_MAX * radius + 1e-5)
    const slow = run(0.05, true)
    expect(slow.field.tails).toBe(0)
    expect(slow.lag).toBe(0)
    const off = run(3, false)
    expect(off.field.tails).toBe(0)
    expect(off.lag).toBe(0)
  })

  it('a view that moves is not a sprite that moves: no tail from the window following the cursor', () => {
    const s = sprite(8, 1)
    const field = new SpriteField()
    const o = out()
    const f = frameOf([{ s, at: [0.5, 0.5, 0.5], rho: 1 }])
    for (let i = 0; i < 60; i++) {
      // The view's gibson steps away every few frames; the sprite's own units stay.
      f.centre[0] = 0.5 - Math.floor(i / 5) * 4
      field.fill(f, view(), i / 60, 1 / 60, MOVING, o)
      expect(field.tails).toBe(0)
      expect(o.tail[0]).toBe(o.head[0])
    }
  })

  it('with reduced motion sprites glide only: no flock, no stir, no breath, no tails, no streak', () => {
    const still = { reduced: true, tails: true, fadeS: 0 }
    const many = sprite(9, 8), one = sprite(10, 1), far = sprite(11, 5)
    const field = new SpriteField()
    const o = out()
    const f = frameOf([{ s: many, at: [0.5, 0.5, 0.5], rho: 1 }, { s: one, at: [4.5, 0.5, 0.5], rho: 0.5 }, { s: far, at: [0.5, 0.5, -3000], rho: 0.4 }])
    field.fill(f, view(), 0, 0, still, o)
    const shape = [...o.head.subarray(0, 24)]
    for (let i = 1; i <= 120; i++) {
      // Every centre glides fast along x.
      for (let k = 0; k < 3; k++) { f.centre[k * 3] += 0.1; f.units[k * 3] = f.centre[k * 3] * 65536 }
      field.fill(f, view(), i / 60, 1 / 60, still, o)
    }
    expect(field.flockOf('s9')!.steps).toBe(0)
    expect(field.tails).toBe(0)
    // The swarm keeps its starting shape, moved with its centre.
    for (let j = 0; j < 8; j++) {
      expect(o.head[j * 3]).toBeCloseTo(shape[j * 3] + 12, 4)
      expect(o.head[j * 3 + 1]).toBeCloseTo(shape[j * 3 + 1], 5)
      expect(o.tail[j * 4]).toBe(o.head[j * 3])
    }
    // The one light does not breathe, and the far glow has no streak.
    expect(o.tail[8 * 4 + 3]).toBeCloseTo(STILL_LIGHT, 6)
    expect(o.seed[9 * 2 + 1]).toBe(KIND_GLOW)
    expect([...o.tail.subarray(9 * 4, 9 * 4 + 3)]).toEqual([...o.head.subarray(9 * 3, 9 * 3 + 3)])
  })

  it('a far glow in transit is drawn out into a streak along its way, never longer than its cap', () => {
    const s = sprite(12, 5)
    const field = new SpriteField()
    const o = out()
    const f = frameOf([{ s, at: [0.5, 0.5, -3000], rho: 0.4 }])
    for (let i = 0; i < 120; i++) {
      f.centre[0] = 0.5 + i * 0.2
      f.units[0] = f.centre[0] * 65536
      field.fill(f, view(), i / 60, 1 / 60, MOVING, o)
    }
    expect(o.seed[1]).toBe(KIND_GLOW)
    // Behind it on x, level on y and z.
    expect(o.tail[0]).toBeLessThan(o.head[0] - 1)
    expect(o.head[0] - o.tail[0]).toBeLessThanOrEqual(0.8 * 9 + 1e-4)
    expect(o.tail[1]).toBe(o.head[1])
    expect(field.streaks).toBe(1)
    expect(field.tails).toBe(0)
  })

  it('at most 24 lights have a tail at once, the nearest and largest sprite\'s first', () => {
    expect(MAX_TAILS).toBe(24)
    // Three swarms of 13 in fast transit together, the first the nearest.
    const list = [0, 1, 2].map((i) => ({ s: sprite(40 + i, 13), at: [0.5, 0.5, 0.5 - i * 6] as [number, number, number], rho: 1 }))
    const f = frameOf(list)
    const field = new SpriteField()
    const o = out()
    for (let i = 0; i < 120; i++) {
      for (let k = 0; k < 3; k++) { f.centre[k * 3] = 0.5 + i * 0.1; f.units[k * 3] = f.centre[k * 3] * 65536 }
      field.fill(f, view({ eye: [6, 0, 12] }), i / 60, 1 / 60, MOVING, o)
    }
    expect(field.lights).toBe(39)
    expect(field.tails).toBe(24)
    const tailed = (j: number): boolean => o.tail[j * 4] !== o.head[j * 3]
    // Every light of the nearest swarm, 11 of the next, none of the farthest.
    expect(Array.from({ length: 13 }, (_, j) => tailed(j)).every(Boolean)).toBe(true)
    expect(Array.from({ length: 13 }, (_, j) => tailed(13 + j)).filter(Boolean).length).toBe(11)
    expect(Array.from({ length: 13 }, (_, j) => tailed(26 + j)).some(Boolean)).toBe(false)
  })
})

describe('coming and going (arkinox 2026-12-19: "id like to see them fade into view")', () => {
  const FADES = { reduced: false, tails: true }
  const light = (o: ReturnType<typeof out>, k = 0): number => o.tail[k * 4 + 3]

  it('the curves: an ease with no step at either end, and all of a sprite to 0.6 of its reach, none at the reach', () => {
    expect(FADE_S).toBeGreaterThanOrEqual(0.6)
    expect(FADE_S).toBeLessThanOrEqual(1)
    expect([ease(-1), ease(0), ease(0.5), ease(1), ease(2)]).toEqual([0, 0, 0.5, 1, 1])
    expect(RANGE_FADE_FROM).toBe(0.6)
    expect([rangeFade(0), rangeFade(0.6), rangeFade(1), rangeFade(3)]).toEqual([1, 1, 0, 0])
    expect(rangeFade(0.8)).toBeCloseTo(0.5, 9)
    // Never a step: no two points a hundredth of the way apart differ by more than a twentieth, and it only falls.
    for (let x = 0; x < 1.2; x += 0.01) {
      expect(rangeFade(x) - rangeFade(x + 0.01)).toBeGreaterThanOrEqual(0)
      expect(rangeFade(x) - rangeFade(x + 0.01)).toBeLessThan(0.05)
      expect(ease(x + 0.01) - ease(x)).toBeLessThan(0.02)
    }
  })

  it('a sprite that comes into the list starts from nothing and is whole after FADE_S, never brighter in one frame than the fade allows', () => {
    const f = frameOf([{ s: sprite(60, 1, 'pale'), at: [0.5, 0.5, 0.5], rho: 1 }])
    const field = new SpriteField()
    const o = out()
    const still = { ...FADES, reduced: true }
    field.fill(f, view(), 0, 0, still, o)
    expect(light(o)).toBe(0)
    let last = 0
    const frames = Math.round(FADE_S * 60)
    for (let i = 1; i <= frames + 2; i++) {
      field.fill(f, view(), i / 60, 1 / 60, still, o)
      const now = light(o) / STILL_LIGHT
      expect(now).toBeGreaterThanOrEqual(last)
      // The ease's steepest is 1.5 times a straight line's.
      expect(now - last).toBeLessThanOrEqual((1.5 / frames) * 1.01 + 1e-6)
      if (i === Math.round(frames / 2)) expect(now).toBeCloseTo(0.5, 1)
      last = now
    }
    expect(last).toBeCloseTo(1, 6)
    expect(field.fading).toBe(0)
  })

  it('a sprite fades out toward the end of its class\'s reach and back in as it nears, over time, never in a step', () => {
    const s = sprite(61, 1, 'pale')
    const f = Object.assign(frameOf([{ s, at: [0.5, 0.5, 0.5], rho: 1 }]), { cls: Uint8Array.of(3) })
    const reach = new Float64Array(16).fill(32)
    const v = view({ reach, eye: [0, 0, 40] })
    const field = new SpriteField()
    const o = out()
    const still = { ...FADES, reduced: true }
    const at = (x: number, frames: number): number => {
      f.centre[0] = 0.5 + x
      let n = 0
      for (let i = 0; i < frames; i++) n = field.fill(f, v, 0, 1 / 60, still, o)
      return n > 0 ? light(o) / STILL_LIGHT : 0
    }
    expect(at(0, 120)).toBeCloseTo(1, 6)
    // Whole to 0.6 of the reach; half its fade at 0.8; nothing at the reach and past it, and then not drawn at all.
    expect(at(0.6 * 32, 120)).toBeCloseTo(1, 6)
    expect(at(0.8 * 32, 120)).toBeCloseTo(ease(0.5), 5)
    expect(at(32, 120)).toBe(0)
    expect(field.instances).toBe(0)
    // Back inside in one jump of the view: it comes up over FADE_S, not at once.
    expect(at(0, 1)).toBeLessThan(0.01)
    expect(at(0, 23)).toBeLessThan(0.6)
    expect(at(0, 60)).toBeCloseTo(1, 6)
  })

  it('when the budget swaps one sprite for another the two cross: one fades out as the other fades in, and the light they share never drops out', () => {
    // 49 sprites of one light in a row: the budget takes the nearest 48.
    const list = Array.from({ length: 49 }, (_, i) => ({ s: sprite(100 + i, 1, 'pale'), at: [0.5 + i * 3, 0.5, 0.5] as [number, number, number], rho: 1 }))
    const f = frameOf(list)
    const field = new SpriteField()
    const o = out()
    const still = { ...FADES, reduced: true }
    const v0 = view({ eye: [0, 0, 30] })
    for (let i = 0; i < 90; i++) field.fill(f, v0, 0, 1 / 60, still, o)
    expect(field.sprites).toBe(MAX_SPRITES)
    expect(field.levelOf('s100')).toBe(1)
    expect(field.levelOf('s148')).toBe(0)
    // The eye goes to the far end of the row: the first sprite is now the farthest and the last comes into the budget.
    const v1 = view({ eye: [150, 0, 30] })
    const frames = Math.round(FADE_S * 60)
    let sawBoth = false
    for (let i = 1; i <= frames + 2; i++) {
      field.fill(f, v1, 0, 1 / 60, still, o)
      const out_ = field.levelOf('s100'), in_ = field.levelOf('s148')
      if (i <= frames) {
        // Straight lines that cross: together always one whole sprite's worth, and 49 are drawn while they do.
        expect(out_ + in_).toBeCloseTo(1, 5)
        expect(out_).toBeCloseTo(1 - i / frames, 5)
        if (i < frames) { expect(field.sprites).toBe(MAX_SPRITES + 1); expect(field.fading).toBe(2); sawBoth = true }
      }
    }
    expect(sawBoth).toBe(true)
    expect(field.levelOf('s100')).toBe(0)
    expect(field.levelOf('s148')).toBe(1)
    expect(field.sprites).toBe(MAX_SPRITES)
    expect(field.fading).toBe(0)
  })

  it('a sprite changing from its flock to one glow is both while it changes, the two adding to one sprite', () => {
    const s = sprite(62, 5)
    const f = frameOf([{ s, at: [0.5, 0.5, 0.5], rho: 0.5 }])
    const field = new SpriteField()
    const o = out()
    const still = { ...FADES, reduced: true }
    for (let i = 0; i < 90; i++) field.fill(f, view({ eye: [0, 0, 50] }), 0, 1 / 60, still, o)
    expect(field.instances).toBe(5)
    expect(light(o)).toBeCloseTo(1, 6)
    // Further off, under 4 pixels: the glow comes up as the five lights go down.
    const far = view({ eye: [0, 0, 120] })
    const frames = Math.round(FADE_S * 60)
    for (let i = 1; i < frames; i++) {
      expect(field.fill(f, far, 0, 1 / 60, still, o)).toBe(6)
      expect(o.seed[1]).toBe(KIND_GLOW)
      expect(light(o, 0) / GLOW_LIGHT + light(o, 1)).toBeCloseTo(1, 5)
    }
    for (let i = 0; i < 3; i++) field.fill(f, far, 0, 1 / 60, still, o)
    expect(field.instances).toBe(1)
    expect(light(o)).toBeCloseTo(GLOW_LIGHT, 6)
  })

  it('never more instances than there is room for, however many are going out at once', () => {
    // 60 swarms of 8: 32 flocks and 16 glows in the budget; then the eye jumps so that every one of them changes place.
    const list = Array.from({ length: 96 }, (_, i) => ({ s: sprite(100 + i, 8), at: [0.5 + i * 2, 0.5, 0.5] as [number, number, number], rho: 1 }))
    const f = frameOf(list)
    const field = new SpriteField()
    const o = out()
    for (let i = 0; i < 90; i++) field.fill(f, view({ eye: [0, 0, 6] }), i / 60, 1 / 60, FADES, o)
    for (let i = 0; i < 90; i++) {
      const n = field.fill(f, view({ eye: [190, 0, 6] }), 2 + i / 60, 1 / 60, FADES, o)
      expect(n).toBeLessThanOrEqual(MAX_INSTANCES)
    }
    expect(field.sprites).toBe(MAX_SPRITES)
    expect(field.lights).toBe(MAX_LIGHTS)
  })
})

describe('what the engine is asked', () => {
  const axes: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
  it('the low corner of the cell the window is centred on, and 19 cells of width', () => {
    const v = spriteView({ x: 1000n, y: 2000n, z: 3000n }, 0, axes, 2, -3, 4, 1)!
    expect(v.at).toEqual({ x: 1002n, y: 1997n, z: 2996n })
    expect(v.plane).toBe(1)
    expect(v.width).toBe(19)
    // And out to three chunks, in gibsons at this zoom.
    expect(SPRITES_RANGE_CELLS).toBe(96)
    expect(v.range).toBe(96)
    expect(v.near).toBe(96)
    const z4 = spriteView({ x: 1003n, y: 2001n, z: 3007n }, 4, axes, 1, 0, 1, 0)!
    expect(z4.at).toEqual({ x: 992n + 16n, y: 2000n, z: 2992n - 16n })
    expect(z4.width).toBe(19 * 16)
    expect(z4.range).toBe(96 * 16)
  })

  it('each class is looked for out to four of its own ranges or three chunks, whichever is further, and no further than 96 cells', () => {
    expect([REACH_RANGES, REACH_MIN_CELLS, SPRITES_NEAR_GIBSONS]).toEqual([4, 3, 96])
    // The closest zoom: every class three chunks off.
    expect([3, 4, 5, 6, 15].map((n) => classReach(n, 19, 96, 96))).toEqual([96, 96, 96, 96, 96])
    // Without the three chunks for all: the smallest a chunk off, the next two.
    expect([3, 4, 5, 6, 15].map((n) => classReach(n, 19, 96))).toEqual([32, 64, 96, 96, 96])
    // With no range asked, §10 as written: half the view's width, and only its own classes.
    expect([3, 9, 15].map((n) => classReach(n, 19))).toEqual([10, 10, 10])
    expect([3, 4, 5].map((n) => classReach(n, 19 * 2))).toEqual([0, 19, 19])
    // Zoom 2^4: a class-7 sprite 512 gibsons off (32 cells); a legend 96 cells off.
    expect(classReach(7, 19 * 16, 96 * 16, 96)).toBe(512)
    expect(classReach(15, 19 * 16, 96 * 16, 96)).toBe(96 * 16)
  })

  it('zoomed out, a homebody within three chunks is still drawn, to the zoom where three chunks are three cells (arkinox 2026-12-19: sprites 64 times rarer)', () => {
    // §10 alone drops class 3 from zoom 2^1 and class 4 from 2^2.
    for (let e = 1; e <= 5; e++) {
      const v = spriteView({ x: 0n, y: 0n, z: 0n }, e, axes, 0, 0, 0, 0)!
      expect(2 ** 3 * 4).toBeLessThan(v.width)
      expect(classReach(3, v.width, v.range, v.near)).toBe(96)
      expect(classReach(4, v.width, v.range, v.near)).toBe(96)
      expect(viewBoxes(v.at, v.width, v.range, v.near).map((b) => b.n)).toEqual([3, 4])
    }
    // At zoom 2^6 three chunks are a cell and a half: under three cells, not drawn.
    const v6 = spriteView({ x: 0n, y: 0n, z: 0n }, 6, axes, 0, 0, 0, 0)!
    expect([3, 4].map((n) => reachOf(n, v6))).toEqual([0, 0])
    expect(viewBoxes(v6.at, v6.width, v6.range, v6.near)).toEqual([])
    // Every class §10 draws is still drawn, at least half the view off, at every zoom.
    for (let e = 0; e <= SPRITES_MAX_SCALE; e++) {
      const v = spriteView({ x: 0n, y: 0n, z: 0n }, e, axes, 0, 0, 0, 0)!
      for (const n of classesForWidth(v.width)) expect(classReach(n, v.width, v.range, v.near)).toBeGreaterThanOrEqual(v.width / 2)
    }
  })

  it('the regions asked for hold every one within reach, and stay the same set until the view leaves its chunk', () => {
    const at = { x: 5_000_000n, y: 7_000_000n, z: 9_000_016n }
    const key = (p: typeof at): string => viewBoxes(p, 19, 96, 96).map((b) => `${b.n}:${b.x0},${b.y0},${b.z0},${b.nx},${b.ny},${b.nz}`).join('|')
    // Anywhere in the chunk (32 gibsons a side): one set.
    const chunk = { x: (at.x >> 5n) << 5n, y: (at.y >> 5n) << 5n, z: (at.z >> 5n) << 5n }
    const first = key(chunk)
    for (const d of [1n, 8n, 17n, 31n]) expect(key({ x: chunk.x + d, y: chunk.y + 31n - d, z: chunk.z + d })).toBe(first)
    expect(key({ x: chunk.x + 32n, y: chunk.y, z: chunk.z })).not.toBe(first)
    // And it holds every region within the class's reach of any place in the chunk.
    for (const d of [0n, 31n]) {
      const p = { x: chunk.x + d, y: chunk.y + d, z: chunk.z + d }
      for (const b of viewBoxes(p, 19, 96, 96)) {
        const side = 1n << BigInt(b.n)
        const r = BigInt(classReach(b.n, 19, 96, 96))
        expect(b.x0).toBeLessThanOrEqual(((p.x - r) >> BigInt(b.n)) << BigInt(b.n))
        expect(b.x0 + BigInt(b.nx) * side).toBeGreaterThan(p.x + r)
        expect(b.z0 + BigInt(b.nz) * side).toBeGreaterThan(p.z + r)
      }
    }
    // The cost, in regions: bounded at every zoom.
    for (let e = 0; e <= SPRITES_MAX_SCALE; e++) {
      const v = spriteView(at, e, axes, 0, 0, 0, 0)!
      expect(viewBoxes(v.at, v.width, v.range, v.near).reduce((a, b) => a + regionCount(b), 0)).toBeLessThan(34_000)
    }
    // With no range, §10's own boxes, as before.
    expect(viewBoxes(at, 19).reduce((a, b) => a + regionCount(b), 0)).toBeLessThan(400)
  })

  it('a body smaller than any §10 draws is smaller and fainter, and one glow however near', () => {
    expect([SMALL_BODY, SMALL_LEAST, ONE_GLOW_CELLS]).toEqual([0.2, 0.25, 0.1])
    expect([smallShare(1), smallShare(0.2)]).toEqual([1, 1])
    expect(smallShare(0.1)).toBeCloseTo(Math.SQRT1_2, 9)
    expect(smallShare(0.001)).toBe(0.5)
    // A homebody of 5 lights at zoom 2^4 (cells of 16 gibsons), right in front of the camera: one glow, half size, half light.
    const s = sprite(70, 5)
    const o = out()
    const field = new SpriteField()
    expect(field.fill(frameOf([{ s, at: [8, 8, 8], rho: 0.5 }]), view({ cell: 16, eye: [0, 0, 3] }), 0, 0, MOVING, o)).toBe(1)
    expect(o.seed[1]).toBe(KIND_GLOW)
    const share = smallShare(0.5 / 16)
    expect(share).toBe(0.5)
    expect(o.tail[3]).toBeCloseTo(GLOW_LIGHT * share, 6)
    expect(o.look[3]).toBeCloseTo(glowRadius(0.5 / 16) * share, 6)
    // The same body at the closest zoom is its flock, whole.
    expect(new SpriteField().fill(frameOf([{ s, at: [0.5, 0.5, 0.5], rho: 0.5 }]), view({ eye: [0, 0, 3] }), 0, 0, MOVING, o)).toBe(5)
    expect(o.tail[3]).toBe(1)
  })

  it('travellers are looked for 192 gibsons off at every zoom, whatever their class, until that is under three cells', () => {
    for (let e = 0; e <= 6; e++) {
      const v = spriteView({ x: 0n, y: 0n, z: 0n }, e, axes, 0, 0, 0, 0)!
      expect([10, 11, 12, 13, 14, 15].map((n) => reachOf(n, v))).toEqual([192, 192, 192, 192, 192, 192])
      // Asked for from the corner of the middle cell, so the cell is added.
      expect(v.travellers).toBe(192 + 2 ** e)
    }
    expect(travellerReach(19 * 2 ** 7)).toBe(0)
  })

  it('one the engine says is not to be seen goes out over FADE_S, and comes back in the same way', () => {
    const f = Object.assign(frameOf([{ s: sprite(80, 1, 'pale'), at: [0.5, 0.5, 0.5], rho: 1 }]), { show: Uint8Array.of(1) })
    const field = new SpriteField()
    const o = out()
    const still = { reduced: true, tails: true }
    const run = (n: number): number => { for (let i = 0; i < n; i++) field.fill(f, view(), 0, 1 / 60, still, o); return field.levelOf('s80') }
    expect(run(60)).toBe(1)
    f.show[0] = 0
    expect(run(24)).toBeCloseTo(0.5, 5)
    expect(run(30)).toBe(0)
    expect(field.instances).toBe(0)
    f.show[0] = 1
    expect(run(1)).toBeLessThan(0.05)
    expect(run(60)).toBe(1)
  })

  it('a centre\'s own movement is read from where it is drawn, not from the exact steps', () => {
    // A class 15 at its fastest: a quarter of a gibson a step, so the exact centre stands still for some frames and jumps in others.
    const f = Object.assign(frameOf([{ s: sprite(81, 1), at: [0.5, 0.5, -3000], rho: 0.4 }]), { drawn: new Float64Array(3) })
    const field = new SpriteField()
    const o = out()
    const lengths: number[] = []
    for (let i = 0; i < 180; i++) {
      const x = i * 0.4
      f.drawn[0] = x * 65536
      f.units[0] = Math.floor(x * 4) / 4 * 65536
      f.centre[0] = x
      field.fill(f, view(), i / 60, 1 / 60, MOVING, o)
      if (i > 120) lengths.push(o.head[0] - o.tail[0])
    }
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThan(1e-3)
  })

  it('nothing past the zoom where a traveller\'s 192 gibsons are three cells', () => {
    expect(SPRITES_MAX_SCALE).toBe(6)
    expect(spriteView({ x: 0n, y: 0n, z: 0n }, 6, axes, 0, 0, 0, 0)).not.toBeNull()
    expect(spriteView({ x: 0n, y: 0n, z: 0n }, 7, axes, 0, 0, 0, 0)).toBeNull()
    expect(spriteView({ x: 0n, y: 0n, z: 0n }, 60, axes, 0, 0, 0, 0)).toBeNull()
    // Never a negative gibson.
    expect(spriteView({ x: 0n, y: 0n, z: 0n }, 0, axes, -5, 0, 5, 0)!.at).toEqual({ x: 0n, y: 0n, z: 0n })
  })
})

describe('drawing the buffer', () => {
  const gl = () => {
    const calls: string[] = []
    let target: unknown = 'screen'
    return {
      calls,
      autoClear: true,
      getDrawingBufferSize: (v: Vector2) => v.set(780, 1688),
      getRenderTarget: () => target,
      setRenderTarget: (t: unknown) => { target = t; calls.push(t === 'screen' ? 'target:screen' : 'target:buffer') },
      getClearColor: () => undefined,
      getClearAlpha: () => 1,
      setClearColor: () => undefined,
      clear: () => { calls.push('clear') },
      render: () => { calls.push('render') },
    }
  }

  it('with nothing to draw, draws nothing and hides the composite', () => {
    const rig = newSpriteRig(HalfFloatType)
    const lights = new Mesh(spriteGeometry()), composite = new Mesh()
    const cam = new PerspectiveCamera()
    const g = gl()
    composite.visible = true
    drawSpriteBuffer(rig, g as never, cam, lights, composite, 0, null)
    expect(g.calls).toEqual([])
    expect(composite.visible).toBe(false)
    expect(rig.target).toBeNull()
  })

  it('draws the lights into a half-size buffer on their own layer and leaves the renderer as it was', () => {
    const rig = newSpriteRig(HalfFloatType)
    const lights = new Mesh(spriteGeometry()), composite = new Mesh()
    const cam = new PerspectiveCamera()
    const g = gl()
    drawSpriteBuffer(rig, g as never, cam, lights, composite, 12, { near: 30, far: 90 })
    expect(g.calls).toEqual(['target:buffer', 'clear', 'render', 'target:screen'])
    expect(g.autoClear).toBe(true)
    expect([rig.target!.width, rig.target!.height]).toEqual([390, 844])
    expect(rig.target!.texture.type).toBe(HalfFloatType)
    expect(lights.layers.mask).toBe(1 << SPRITE_LAYER)
    expect(cam.layers.mask).toBe(1)
    expect(composite.visible).toBe(true)
    expect(composite.material).toBe(rig.composite)
    expect(rig.drawnFor).toBe(cam)
    expect((rig.lights.uniforms.uFog.value as Vector2).toArray()).toEqual([30, 90])
    // Past 1.8% of the buffer's size a light's halo grows slower (softSize): the knee, in the buffer's pixels.
    expect(rig.lights.uniforms.uHalfHeight.value).toBe(422)
    expect(rig.lights.uniforms.uKneePx.value).toBeCloseTo(0.018 * Math.sqrt(390 * 844), 6)
    // The same size again makes no new buffer.
    const target = rig.target
    drawSpriteBuffer(rig, g as never, cam, lights, composite, 12, null)
    expect(rig.target).toBe(target)
  })

  it('with no float buffer, the lights are shown to the main pass and no buffer is ever made', () => {
    const rig = newSpriteRig(UnsignedByteType)
    const lights = new Mesh(spriteGeometry()), composite = new Mesh()
    const g = gl()
    drawSpriteBuffer(rig, g as never, new PerspectiveCamera(), lights, composite, 12, null)
    expect(g.calls).toEqual([])
    expect(rig.target).toBeNull()
    expect(lights.layers.mask).toBe(1)
    expect(lights.visible).toBe(true)
    expect(composite.visible).toBe(false)
    expect(rig.lights.uniforms.uHalfHeight.value).toBe(844)
    drawSpriteBuffer(rig, g as never, new PerspectiveCamera(), lights, composite, 0, null)
    expect(lights.visible).toBe(false)
  })
})

describe('a Stirring in the field', () => {
  // A short leg (all of it crawled), 20 gibsons along x from its first hop; that hop's gibson sits at L in the view.
  const O = 1n << 40n
  const d = sha256(new TextEncoder().encode('stirring field'))
  const plan = stirPlan({ x: O, y: O, z: O }, { x: O + 20n, y: O, z: O }, d)
  const L: [number, number, number] = [-8, 2, -3]
  const stirring: FieldSprite = { ...sprite(40, 21), stir: plan, digest: d }
  /** The engine's frame at wall time `w`: its centre at the head (the first hop's gibson's low corner at L), its units the head's way from that hop. */
  function at(w: number): FieldFrame {
    const h = stirHead(plan, w)
    const f = frameOf([{ s: stirring, at: [L[0] + h[0], L[1] + h[1], L[2] + h[2]], rho: 1 }])
    f.units.set(h.map((v) => v * 65536), 0)
    return f
  }
  const tick = (g: number, ms = 0): number => g * plan.tickMs - plan.phaseMs + ms
  /** Each light drawn, "x,y,z" of where it is in the view, with its light. */
  function drawn(field: SpriteField, w: number, reduced: boolean): Map<string, number> {
    const o = out()
    const n = field.fill(at(w), view(), w / 1000, 1 / 60, { reduced, tails: true, fadeS: 0, wallMs: w }, o)
    const m = new Map<string, number>()
    for (let j = 0; j < n; j++) {
      expect(o.seed[j * 2 + 1]).toBe(KIND_LIGHT)
      m.set(`${o.head[j * 3]},${o.head[j * 3 + 1]},${o.head[j * 3 + 2]}`, o.tail[j * 4 + 3])
    }
    return m
  }
  /** Where its lit cells should be: on their gibsons, counted from the first hop's, so at L plus the cell. */
  function expected(w: number, still: boolean): Map<string, number> {
    const c = new StirCells(plan)
    const n = c.at(w, still)
    const m = new Map<string, number>()
    for (let i = 0; i < n; i++) {
      const l = c.light(i, w)
      if (l > 0) m.set(`${L[0] + c.xyz[i * 3]},${L[1] + c.xyz[i * 3 + 1]},${L[2] + c.xyz[i * 3 + 2]}`, l * STIR_LIGHT)
    }
    return m
  }

  it('draws each lit cell on its own gibson of the route, from the first hop, wherever its head is now', () => {
    const field = new SpriteField()
    let lit = 0
    for (const w of [tick(12, 30), tick(20, 90), tick(33, 150), tick(45, 5)]) {
      const got = drawn(field, w, false), want = expected(w, false)
      expect([...got.keys()].sort()).toEqual([...want.keys()].sort())
      for (const [k, l] of want) expect(got.get(k)).toBeCloseTo(l, 5)
      lit += got.size
      // On whole gibsons, within reach of the route (y and z of the first hop's), never off at the head's own distance.
      for (const k of got.keys()) {
        const [x, y, z] = k.split(',').map(Number)
        expect(Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z)).toBe(true)
        expect(x).toBeGreaterThanOrEqual(L[0] - 4)
        expect(x).toBeLessThanOrEqual(L[0] + 26)
        expect(Math.hypot(y - L[1], z - L[2])).toBeLessThan(4)
      }
    }
    expect(lit).toBeGreaterThan(10)
  })

  it('with reduced motion holds still and lit: the same lights at every moment, none fading', () => {
    const field = new SpriteField()
    const first = drawn(field, tick(5), true)
    const want = expected(tick(5), true)
    expect(first.size).toBeGreaterThan(3)
    expect([...first.keys()].sort()).toEqual([...want.keys()].sort())
    for (const l of first.values()) expect(l).toBeCloseTo(STIR_LIGHT, 6)
    for (const w of [tick(5, 60), tick(9, 130), tick(30, 10), tick(plan.cycle + 3, 77)]) {
      const now = drawn(field, w, true)
      expect([...now.keys()].sort()).toEqual([...first.keys()].sort())
      for (const l of now.values()) expect(l).toBeCloseTo(STIR_LIGHT, 6)
    }
    // Moving again, it crawls: other cells, coming and going.
    expect([...drawn(field, tick(12, 30), false).keys()].sort()).not.toEqual([...first.keys()].sort())
  })
})
