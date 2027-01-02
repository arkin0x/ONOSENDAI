/**
 * spriteHearing.test.ts - the sprites near you as hearing reads them (scene/sprites/spriteHearing.ts): the distance
 * from your avatar to each sprite's body in gibsons, those beyond earshot or going out left out, and the side it is on
 * as the camera faces.
 */
import { describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import { avatarInFrame, SpriteHearing, TRACK_GIBSONS } from '../spriteHearing'
import type { FieldFrame, FieldSprite } from '../spriteField'
import { HEAR_GIBSONS, HEAR_MAX, LEAD_S, hearRadius, type HeardSprite } from '../../../lib/sprites/spriteSound'

const sprite = (id: string, kindId: string): FieldSprite => ({ id, kindId } as unknown as FieldSprite)

function frame(centres: number[][], rho: number[], show?: number[], units?: number[][]): FieldFrame {
  return {
    count: centres.length,
    sprites: centres.map((_c, i) => sprite(`s${i}`, 'gyre')),
    centre: centres.flat(),
    units: (units ?? centres).flat().map((x) => x * 65536),
    rho,
    show,
  }
}
const hearSprites = (fr: FieldFrame, fa: typeof f, m: typeof me, right: number[], out: HeardSprite[]) => new SpriteHearing().hear(fr, fa, m, right, out, 0)

// The field's cells are gibsons (zoom 2^0), its axes the world's, drawn where the world is.
const f = { cell: 1, axis: [0, 1, 2], dir: [1, 1, 1], matrix: new Matrix4().elements }
const me = { x: 10, y: 10, z: 10 }

describe('hearing the sprites near you', () => {
  it('the distance is to its body, and beyond earshot or going out it is left out', () => {
    const out: HeardSprite[] = []
    hearSprites(frame([[13, 10, 10], [10, 10, 10 + HEAR_GIBSONS + 3], [10, 16, 10], [11, 10, 10]], [1, 1, 2, 0.5], [1, 1, 1, 0]), f, me, [1, 0, 0], out)
    expect(out.map((h) => h.id)).toEqual(['s0', 's2'])
    expect(out[0].d).toBeCloseTo(2, 6)
    expect(out[1].d).toBeCloseTo(4, 6)
  })

  it('a sprite to the right pans right, to the left left, ahead or round you in the middle', () => {
    const out: HeardSprite[] = []
    hearSprites(frame([[13, 10, 10], [7, 10, 10], [10, 10, 7], [10.1, 10, 10]], [0, 0, 0, 0]), f, me, [1, 0, 0], out)
    expect(out[0].pan).toBeCloseTo(1, 6)
    expect(out[1].pan).toBeCloseTo(-1, 6)
    expect(out[2].pan).toBeCloseTo(0, 6)
    expect(out[3].pan).toBe(0)
  })

  it('a flipped view axis flips the side', () => {
    const out: HeardSprite[] = []
    hearSprites(frame([[13, 10, 10]], [0]), { ...f, dir: [-1, 1, 1] }, me, [1, 0, 0], out)
    expect(out[0].pan).toBeCloseTo(-1, 6)
  })

  it('a still sprite: its radius is its size alone', () => {
    const out: HeardSprite[] = []
    hearSprites(frame([[13, 10, 10]], [1]), f, me, [1, 0, 0], out)
    expect(out[0].r).toBeCloseTo(hearRadius(1, 0), 9)
  })

  it('a fast sprite is heard from further, its speed read from its units as it moves', () => {
    const ears = new SpriteHearing()
    const out: HeardSprite[] = []
    // 60 gibsons off: out of a still sprite's reach. It comes at you at 20 gibsons a second.
    for (let k = 0; k <= 10; k++) {
      const t = k * 0.1
      const x = 80 - 20 * t
      ears.hear(frame([[x + 10, 10, 10]], [0], undefined, [[x, 0, 0]]), f, me, [1, 0, 0], out, t)
    }
    expect(ears.speedOf('s0')).toBeGreaterThan(16)
    expect(out).toHaveLength(1)
    expect(out[0].d).toBeCloseTo(60, 6)
    expect(out[0].r).toBeGreaterThan(60)
    expect(out[0].r).toBeLessThanOrEqual(HEAR_MAX)
    // The same sprite standing still there is not heard.
    hearSprites(frame([[70, 10, 10]], [0]), f, me, [1, 0, 0], out)
    expect(out).toHaveLength(0)
  })

  it('a fast traveller coming straight at you is heard about LEAD_S before it reaches you, its speed read as it comes', () => {
    // How long before it reaches you each is heard at the latest: a slow one from HEAR_GIBSONS, longer than LEAD_S; a
    // fast one LEAD_S out, give or take one look and the speed being read in; the fastest from within HEAR_MAX, its
    // speed read in as it comes into sight.
    const least: Record<number, number> = { 9: HEAR_GIBSONS / 9 - 0.15, 20: LEAD_S - 0.15, 74: 2.2 }
    for (const speed of [9, 20, 74]) {
      const ears = new SpriteHearing()
      const out: HeardSprite[] = []
      let firstLeft = -1
      // From 190 gibsons off (inside a traveller's reach), a look every tenth of a second, as scene/Sprites.tsx hears.
      for (let k = 0; k <= 300; k++) {
        const t = k * 0.1
        const x = 190 - speed * t
        if (x < 0) break
        ears.hear(frame([[x + 10, 10, 10]], [0], undefined, [[x, 0, 0]]), f, me, [1, 0, 0], out, t)
        if (out.length > 0 && firstLeft < 0) firstLeft = x / speed
      }
      expect(firstLeft, `${speed} g/s`).toBeGreaterThanOrEqual(least[speed])
      expect(firstLeft * speed).toBeLessThanOrEqual(HEAR_MAX)
    }
  })

  it('every kind near enough to follow is named, heard or not, so its file can come first', () => {
    const kinds = new Set<string>(['stale'])
    const out: HeardSprite[] = []
    // One 100 gibsons off (followed, not heard), one going out, one past TRACK_GIBSONS.
    new SpriteHearing().hear(frame([[110, 10, 10], [13, 10, 10], [10 + TRACK_GIBSONS + 5, 10, 10]], [0, 0, 0], [1, 0, 1]), f, me, [1, 0, 0], out, 0, kinds)
    expect(out).toHaveLength(0)
    expect([...kinds]).toEqual(['gyre'])
    new SpriteHearing().hear(frame([[10 + TRACK_GIBSONS + 5, 10, 10]], [0]), f, me, [1, 0, 0], out, 0, kinds)
    expect(kinds.size).toBe(0)
  })

  it('the view moving does not make a still sprite fast: speed is read from its units, not where it is drawn', () => {
    const ears = new SpriteHearing()
    const out: HeardSprite[] = []
    for (let k = 0; k <= 10; k++) ears.hear(frame([[13 + k * 5, 10, 10]], [0], undefined, [[3, 0, 0]]), f, { x: 10 + k * 5, y: 10, z: 10 }, [1, 0, 0], out, k * 0.1)
    expect(ears.speedOf('s0')).toBe(0)
    expect(out[0].r).toBe(HEAR_GIBSONS)
  })

  it('a jump (a sprite starting over elsewhere) is not a speed', () => {
    const ears = new SpriteHearing()
    const out: HeardSprite[] = []
    ears.hear(frame([[13, 10, 10]], [0], undefined, [[3, 0, 0]]), f, me, [1, 0, 0], out, 0)
    ears.hear(frame([[13, 10, 10]], [0], undefined, [[3000, 0, 0]]), f, me, [1, 0, 0], out, 0.1)
    expect(ears.speedOf('s0')).toBe(0)
  })

  it('your avatar in the frame: unknown when never drawn or stale', () => {
    const p = { x: 0, y: 0, z: 0 }
    expect(avatarInFrame(f, p, 1000, new Vector3(1, 2, 3), 0)).toBe(false)
    expect(avatarInFrame(f, p, 5000, new Vector3(1, 2, 3), 1000)).toBe(false)
    expect(avatarInFrame(f, p, 1200, new Vector3(1, 2, 3), 1000)).toBe(true)
    // A cell's middle is its gibson's middle: the field's cell 0 is gibsons 0 to 1.
    expect(p).toEqual({ x: 1.5, y: 2.5, z: 3.5 })
  })
})
