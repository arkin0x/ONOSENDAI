/**
 * spritePick.test.ts - which sprite a tap is on (scene/sprites/spritePick.ts,
 * owner 2026-12-19): the drawn light nearest the tap on screen, within a
 * fingertip of it; nothing past that; a light behind the eye or gone out
 * beside it never; the answer written into the caller's own object, with
 * nothing allocated; and each instance the field draws known by its sprite.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SpriteField, type FieldFrame, type FieldSprite, type FieldView } from '../spriteField'
import { MAX_INSTANCES } from '../spriteLights'
import { newLightPick, pickLight, pickSprite, PICK_AHEAD_S, PICK_BACK_S, PICK_HALO_MAX, PICK_LIGHT_MIN, PICK_LIGHT_MIN_MOUSE, PICK_NEAR, PICK_PAD_MOUSE, PICK_PAD_TOUCH } from '../spritePick'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** The eye at z = 20 looking down -z; 800 px a unit at a depth of one, so 40 px a unit at the lights' depth of 20. */
const EYE: [number, number, number] = [0, 0, 20]
const PX = 800
const PER_UNIT = PX / 20

/** Lights at these places (the field's cells), each with a halo radius. */
function lights(list: Array<[number, number, number, number]>): { head: Float32Array; look: Float32Array; n: number } {
  const head = new Float32Array(list.length * 3), look = new Float32Array(list.length * 4)
  list.forEach(([x, y, z, r], i) => { head.set([x, y, z], i * 3); look[i * 4 + 3] = r })
  return { head, look, n: list.length }
}

/** A tap `x`, `y` pixels right and up of the screen's middle: its ray from the eye. */
function tap(l: { head: Float32Array; look: Float32Array; n: number }, x: number, y: number, pad = PICK_PAD_TOUCH, matrix: number[] = IDENTITY) {
  const dx = x / PX, dy = y / PX, dz = -1
  const len = Math.hypot(dx, dy, dz)
  const out = newLightPick()
  const hit = pickLight(l.head, l.look, l.n, matrix, EYE[0], EYE[1], EYE[2], dx / len, dy / len, dz / len, PX, pad, out)
  return { hit, out }
}

describe('a tap on a sprite is judged on screen, against the lights drawn', () => {
  it('takes the light nearest the tap, within its allowance', () => {
    // Two lights 2 units apart: 80 px on screen. No halo of their own.
    const l = lights([[0, 0, 0, 0], [2, 0, 0, 0]])
    const a = tap(l, 5, 3)
    expect(a.hit).toBe(true)
    expect(a.out.instance).toBe(0)
    expect(a.out.px).toBeCloseTo(Math.hypot(5, 3), 1)
    expect(a.out.distance).toBeCloseTo(20, 1)
    const b = tap(l, 2 * PER_UNIT - 6, 0)
    expect([b.hit, b.out.instance]).toEqual([true, 1])
    // Between the two, both within a finger: the nearer on screen.
    const both = lights([[0, 0, 0, 0], [0.5, 0, 0, 0]])
    expect(tap(both, 12, 0, PICK_PAD_TOUCH).out.instance).toBe(1)
    expect(tap(both, 8, 0, PICK_PAD_TOUCH).out.instance).toBe(0)
  })

  it('takes nothing past the allowance', () => {
    const l = lights([[0, 0, 0, 0]])
    expect(tap(l, PICK_PAD_TOUCH - 1, 0).hit).toBe(true)
    const miss = tap(l, PICK_PAD_TOUCH + 2, 0)
    expect([miss.hit, miss.out.instance]).toEqual([false, -1])
    expect(tap(l, 0, PICK_PAD_TOUCH + 2, PICK_PAD_TOUCH).hit).toBe(false)
    // The middle of an empty view: nothing.
    expect(tap(lights([[4, 4, 0, 0]]), 0, 0, PICK_PAD_TOUCH).hit).toBe(false)
  })

  it("a light's own halo counts as the light, up to a limit", () => {
    // A halo of 0.5 units is 20 px on screen: half of it, 10 px, is the light.
    expect(tap(lights([[0, 0, 0, 0.5]]), PICK_PAD_TOUCH + 8, 0).hit).toBe(true)
    expect(tap(lights([[0, 0, 0, 0.5]]), PICK_PAD_TOUCH + 12, 0).hit).toBe(false)
    // However wide the halo, never more than PICK_HALO_MAX beyond the allowance.
    expect(tap(lights([[0, 0, 0, 50]]), PICK_PAD_TOUCH + PICK_HALO_MAX - 1, 0).hit).toBe(true)
    expect(tap(lights([[0, 0, 0, 50]]), PICK_PAD_TOUCH + PICK_HALO_MAX + 2, 0).hit).toBe(false)
  })

  it('a light behind the eye, or gone out beside it, takes no tap; of two in line, the one in front', () => {
    expect(tap(lights([[0, 0, 30, 0]]), 0, 0).hit).toBe(false)
    expect(tap(lights([[0, 0, 20 - PICK_NEAR / 2, 0]]), 0, 0).hit).toBe(false)
    const line = tap(lights([[0, 0, -10, 0], [0, 0, 5, 0]]), 0, 0)
    expect([line.out.instance, line.out.distance]).toEqual([1, 15])
  })

  it("reads the lights through the field's own matrix (a field moved and scaled in the world)", () => {
    // Twice the size and moved 4 to the right: the light at cell (1, 0, 0) stands at world (6, 0, 0), 240 px right.
    const m = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 4, 0, 0, 1]
    const l = lights([[1, 0, 0, 0]])
    expect(tap(l, 6 * PER_UNIT + 3, 0, PICK_PAD_TOUCH, m).hit).toBe(true)
    expect(tap(l, 1 * PER_UNIT, 0, PICK_PAD_TOUCH, m).hit).toBe(false)
  })

  it('with no light drawn it does not look at all', () => {
    const none = { head: new Float32Array(0), look: new Float32Array(0), n: 0 }
    expect(tap(none, 0, 0).hit).toBe(false)
    // Arrays that would throw if read.
    const trap = new Proxy([], { get: () => { throw new Error('read') } }) as unknown as ArrayLike<number>
    expect(pickLight(trap, trap, 0, trap, 0, 0, 0, 0, 0, -1, PX, PICK_PAD_TOUCH, newLightPick())).toBe(false)
  })

  it('allocates nothing: the answer goes into the caller\'s object, and the loop makes no array, object or closure', () => {
    const l = lights([[0, 0, 0, 0], [1, 0, 0, 0]])
    const out = newLightPick()
    const before = { ...out }
    expect(pickLight(l.head, l.look, l.n, IDENTITY, 0, 0, 20, 0, 0, -1, PX, PICK_PAD_TOUCH, out)).toBe(true)
    expect(out).not.toEqual(before)
    expect(pickLight(l.head, l.look, l.n, IDENTITY, 0, 0, 20, 0.6, 0.8, 0, PX, PICK_PAD_TOUCH, out)).toBe(false)
    expect(out.instance).toBe(-1)
    // The function's own text: no `new`, no array or object literal, no arrow, no spread, no method call that returns a list.
    const src = readFileSync(join(process.cwd(), 'src/scene/sprites/spritePick.ts'), 'utf8')
    const body = src.slice(src.indexOf('export function pickLight'))
    const code = body.slice(body.indexOf('): boolean {'), body.indexOf('\n}\n')).replace(/\/\/.*$/gm, '')
    expect(code).not.toMatch(/\bnew\b|=>|\.\.\.|\[\s*\]|=\s*\{|\.map\(|\.slice\(|\.filter\(|\.push\(/)
  })
})

describe("the field knows whose light each instance is (SpriteField.spriteOf)", () => {
  const sprite = (i: number, n: number): FieldSprite => ({ id: `s${i}`, idBytes: Uint8Array.from({ length: 33 }, (_, k) => (i * 37 + k * 11) & 255), lights: n, reachQ: 200, boidSeed: Uint8Array.of(i, 2, 3, 4), side: 'blue', hardness: 6, hue: 128 })
  const frameOf = (list: Array<{ s: FieldSprite; at: [number, number, number]; rho: number }>): FieldFrame => {
    const f = { count: list.length, sprites: list.map((l) => l.s), centre: new Float64Array(list.length * 3), units: new Float64Array(list.length * 3), rho: new Float32Array(list.length) }
    list.forEach((l, i) => { f.centre.set(l.at, i * 3); f.units.set(l.at.map((v) => v * 65536), i * 3); f.rho[i] = l.rho })
    return f
  }
  const view: FieldView = { cell: 1, axis: [0, 1, 2], dir: [1, 1, 1], matrix: IDENTITY, eye: EYE, pxPerUnit: PX }
  const buffers = () => ({ head: new Float32Array(MAX_INSTANCES * 3), tail: new Float32Array(MAX_INSTANCES * 4), look: new Float32Array(MAX_INSTANCES * 4), seed: new Float32Array(MAX_INSTANCES * 2) })

  it('a swarm\'s every light is its sprite\'s, a far one\'s single glow too, and a tap on either finds it', () => {
    const swarm = sprite(1, 8), speck = sprite(2, 5), lone = sprite(3, 1)
    // The swarm near and large; the speck's body under a few pixels, so one glow; a single light off to the left.
    const f = frameOf([{ s: speck, at: [6.5, 0.5, 0.5], rho: 0.01 }, { s: swarm, at: [0.5, 0.5, 0.5], rho: 2 }, { s: lone, at: [-5.5, 0.5, 0.5], rho: 1 }])
    const o = buffers()
    const field = new SpriteField()
    const n = field.fill(f, view, 0, 0, { reduced: false, tails: true }, o)
    expect(n).toBe(8 + 1 + 1)
    const owners = Array.from({ length: n }, (_, k) => field.spriteOf(k)!.id)
    expect(owners.filter((id) => id === 's1').length).toBe(8)
    expect(owners.filter((id) => id === 's2').length).toBe(1)
    expect(owners.filter((id) => id === 's3').length).toBe(1)
    expect(field.spriteOf(n)).toBe(null)
    expect(field.spriteOf(-1)).toBe(null)
    // A tap on the speck (6 units right: 240 px), on the lone light (6 left), and on the swarm's first light.
    const at = (x: number, y: number): string | null => { const t = tap({ head: o.head, look: o.look, n }, x, y, PICK_PAD_TOUCH); return t.hit ? field.spriteOf(t.out.instance)!.id : null }
    expect(at(6 * PER_UNIT, 0)).toBe('s2')
    expect(at(-6 * PER_UNIT, 0)).toBe('s3')
    const k = owners.indexOf('s1')
    expect(at(o.head[k * 3] * PER_UNIT, o.head[k * 3 + 1] * PER_UNIT)).toBe('s1')
    // Far from all of them: nothing.
    expect(at(0, 300)).toBe(null)
  })

  it('a frame writes whose light each is into an array it keeps: nothing new per frame', () => {
    const f = frameOf([{ s: sprite(1, 8), at: [0.5, 0.5, 0.5], rho: 2 }])
    const o = buffers()
    const field = new SpriteField()
    field.fill(f, view, 0, 0, { reduced: false, tails: true }, o)
    const kept = (field as unknown as { owner: Int32Array }).owner
    expect(kept.length).toBe(MAX_INSTANCES)
    for (let i = 0; i < 5; i++) field.fill(f, view, i / 60, 1 / 60, { reduced: false, tails: true }, o)
    expect((field as unknown as { owner: Int32Array }).owner).toBe(kept)
  })

  it('a light all but out (fading, or at the edge of its reach) takes no tap, and the lit one behind it does', () => {
    const l = lights([[0, 0, 5, 0.2], [0.02, 0, 0, 0.2]])
    const tail = new Float32Array(8)
    const cast = () => { const out = newLightPick(); const hit = pickLight(l.head, l.look, l.n, IDENTITY, 0, 0, 20, 0, 0, -1, PX, PICK_PAD_TOUCH, out, PICK_HALO_MAX, tail); return hit ? out.instance : -1 }
    tail[3] = 1; tail[7] = 1
    expect(cast()).toBe(0)
    // The nearer one under the least: not there for a tap, so the one behind takes it.
    tail[3] = PICK_LIGHT_MIN * 0.9
    expect(cast()).toBe(1)
    tail[3] = 0; tail[7] = 0.004
    expect(cast()).toBe(-1)
    // At the least and over it, it counts; the smallest whole light (0.25 of itself) always does.
    tail[7] = PICK_LIGHT_MIN
    expect(cast()).toBe(1)
    expect(PICK_LIGHT_MIN).toBeLessThan(0.14)
    expect(PICK_LIGHT_MIN).toBeGreaterThan(0.004)
  })
})

describe('a mouse\'s click is judged by the whole of what is seen of a sprite', () => {
  /** Sprites, each a list of lights [x, y, z]; `tail` and `light` for all; `v` its movement in cells a second. */
  function click(sprites: Array<Array<[number, number, number]>>, x: number, y: number, o: { tail?: [number, number, number]; light?: number; v?: [number, number, number] } = {}): { whose: number; instance: number } | null {
    const all = sprites.flatMap((s, whose) => s.map((at) => ({ at, whose })))
    const head = new Float32Array(all.length * 3), look = new Float32Array(all.length * 4), tail = new Float32Array(all.length * 4)
    all.forEach(({ at }, i) => { head.set(at, i * 3); tail.set([at[0] + (o.tail?.[0] ?? 0), at[1] + (o.tail?.[1] ?? 0), at[2] + (o.tail?.[2] ?? 0), o.light ?? 1], i * 4) })
    const len = Math.hypot(x / PX, y / PX, 1), out = newLightPick()
    const hit = pickSprite({ head, look, tail, n: all.length, m: IDENTITY, spriteOf: (k) => all[k].whose, velocityOf: (_k, v) => { v.set(o.v ?? [0, 0, 0]) } }, EYE[0], EYE[1], EYE[2], x / PX / len, y / PX / len, -1 / len, PX, out)
    return hit ? { whose: all[out.instance].whose, instance: out.instance } : null
  }

  it('near a light, as near as a finger; nothing past it', () => {
    expect(click([[[0, 0, 0]]], PICK_PAD_MOUSE - 1, 0)?.whose).toBe(0)
    expect(click([[[0, 0, 0]]], PICK_PAD_MOUSE + 2, 0)).toBeNull()
    expect(click([], 0, 0)).toBeNull()
  })

  it('on its drawn tail, however long, and not beside it', () => {
    const o = { tail: [-6, 0, 0] as [number, number, number] }
    expect(click([[[0, 0, 0]]], -5 * PER_UNIT, 6, o)?.whose).toBe(0)
    expect(click([[[0, 0, 0]]], -5 * PER_UNIT, PICK_PAD_MOUSE + 8, o)).toBeNull()
    expect(click([[[0, 0, 0]]], 2 * PER_UNIT, 0, o)).toBeNull()
  })

  it('where a fast one was a moment ago, or will be in a moment, with no tail drawn (reduced motion)', () => {
    const v: [number, number, number] = [18, 0, 0]
    expect(click([[[0, 0, 0]]], -18 * PICK_BACK_S * PER_UNIT, 4, { v })?.whose).toBe(0)
    expect(click([[[0, 0, 0]]], 18 * PICK_AHEAD_S * PER_UNIT, 4, { v })?.whose).toBe(0)
    expect(click([[[0, 0, 0]]], -18 * PICK_BACK_S * PER_UNIT - PICK_PAD_MOUSE - 4, 0, { v })).toBeNull()
    expect(click([[[0, 0, 0]]], -18 * PICK_BACK_S * PER_UNIT, 4)).toBeNull()
  })

  it("near one of a swarm's lights, and never in the space between them", () => {
    const ring = (r: number): Array<[number, number, number]> => Array.from({ length: 6 }, (_, i) => [r * Math.cos(i), r * Math.sin(i), 0])
    // 40 px a unit: the middle is 80 px from every light, then 20.
    expect(click([ring(2)], 0, 0)).toBeNull()
    expect(click([ring(2)], 2 * PER_UNIT - PICK_PAD_MOUSE + 2, 0)?.whose).toBe(0)
    expect(click([ring(0.5)], 0, 0)?.whose).toBe(0)
    expect(click([ring(2), [[0.1, 0, 0]]], 0, 0)?.whose).toBe(1)
  })

  it('a light dim but plain to see counts; one all but out does not, nor one behind the eye', () => {
    expect(PICK_LIGHT_MIN_MOUSE).toBeLessThan(PICK_LIGHT_MIN)
    expect(click([[[0, 0, 0]]], 0, 0, { light: PICK_LIGHT_MIN * 0.6 })?.whose).toBe(0)
    expect(click([[[0, 0, 0]]], 0, 0, { light: PICK_LIGHT_MIN_MOUSE * 0.6 })).toBeNull()
    expect(click([[[0, 0, 30]]], 0, 0)).toBeNull()
  })
})
