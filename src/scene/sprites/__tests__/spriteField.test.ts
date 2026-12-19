import { describe, expect, it } from 'vitest'
import { HalfFloatType, Mesh, PerspectiveCamera, UnsignedByteType, Vector2 } from 'three'
import { ONE_GLOW_PX, SpriteField, STILL_LIGHT, type FieldFrame, type FieldSprite, type FieldView } from '../spriteField'
import {
  drawSpriteBuffer, GLOW_LIGHT, glowRadius, haloRadius, haloShare, KIND_GLOW, KIND_LIGHT, MAX_INSTANCES, MAX_LIGHTS, MAX_SPRITES, newSpriteRig, SPRITE_LAYER, spriteColour, spriteGeometry,
  MAX_TAILS, TAIL_FROM, TAIL_MAX,
} from '../spriteLights'
import { spriteView, SPRITES_MAX_SCALE } from '../../Sprites'
import type { ViewAxes } from '../../../lib/space'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const out = () => ({ head: new Float32Array(MAX_INSTANCES * 3), tail: new Float32Array(MAX_INSTANCES * 4), look: new Float32Array(MAX_INSTANCES * 4), seed: new Float32Array(MAX_INSTANCES * 2) })
const view = (over: Partial<FieldView> = {}): FieldView => ({ cell: 1, axis: [0, 1, 2], dir: [1, 1, 1], matrix: IDENTITY, eye: [0, 0, 20], pxPerUnit: 800, ...over })
const MOVING = { reduced: false, tails: true }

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
        field.fill(f, view(), i / 60, 1 / 60, { reduced: false, tails }, o)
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
    const still = { reduced: true, tails: true }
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

describe('what the engine is asked', () => {
  const axes: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }
  it('the low corner of the cell the window is centred on, and 19 cells of width', () => {
    const v = spriteView({ x: 1000n, y: 2000n, z: 3000n }, 0, axes, 2, -3, 4, 1)!
    expect(v.at).toEqual({ x: 1002n, y: 1997n, z: 2996n })
    expect(v.plane).toBe(1)
    expect(v.width).toBe(19)
    const z4 = spriteView({ x: 1003n, y: 2001n, z: 3007n }, 4, axes, 1, 0, 1, 0)!
    expect(z4.at).toEqual({ x: 992n + 16n, y: 2000n, z: 2992n - 16n })
    expect(z4.width).toBe(19 * 16)
  })

  it('nothing past the zoom where even a legend is under a quarter of the view', () => {
    expect(SPRITES_MAX_SCALE).toBe(12)
    expect(spriteView({ x: 0n, y: 0n, z: 0n }, 12, axes, 0, 0, 0, 0)).not.toBeNull()
    expect(spriteView({ x: 0n, y: 0n, z: 0n }, 13, axes, 0, 0, 0, 0)).toBeNull()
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
    // A light's halo is never wider than 1.8% of the buffer's size, however near the camera it comes.
    expect(rig.lights.uniforms.uHalfHeight.value).toBe(422)
    expect(rig.lights.uniforms.uMaxPx.value).toBeCloseTo(0.018 * Math.sqrt(390 * 844), 6)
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
