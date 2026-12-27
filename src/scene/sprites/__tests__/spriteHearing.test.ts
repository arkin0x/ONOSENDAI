/**
 * spriteHearing.test.ts - the sprites near you as hearing reads them (scene/sprites/spriteHearing.ts): the distance
 * from your avatar to each sprite's body in gibsons, those beyond earshot or going out left out, and the side it is on
 * as the camera faces.
 */
import { describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import { avatarInFrame, hearSprites } from '../spriteHearing'
import type { FieldFrame, FieldSprite } from '../spriteField'
import type { HeardSprite } from '../../../lib/sprites/spriteSound'

const sprite = (id: string, kindId: string): FieldSprite => ({ id, kindId } as unknown as FieldSprite)

function frame(centres: number[][], rho: number[], show?: number[]): FieldFrame {
  return {
    count: centres.length,
    sprites: centres.map((_c, i) => sprite(`s${i}`, 'gyre')),
    centre: centres.flat(),
    units: centres.flat(),
    rho,
    show,
  }
}

// The field's cells are gibsons (zoom 2^0), its axes the world's, drawn where the world is.
const f = { cell: 1, axis: [0, 1, 2], dir: [1, 1, 1], matrix: new Matrix4().elements }
const me = { x: 10, y: 10, z: 10 }

describe('hearing the sprites near you', () => {
  it('the distance is to its body, and beyond earshot or going out it is left out', () => {
    const out: HeardSprite[] = []
    hearSprites(frame([[13, 10, 10], [10, 10, 20], [10, 16, 10], [11, 10, 10]], [1, 1, 2, 0.5], [1, 1, 1, 0]), f, me, [1, 0, 0], out)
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

  it('your avatar in the frame: unknown when never drawn or stale', () => {
    const p = { x: 0, y: 0, z: 0 }
    expect(avatarInFrame(f, p, 1000, new Vector3(1, 2, 3), 0)).toBe(false)
    expect(avatarInFrame(f, p, 5000, new Vector3(1, 2, 3), 1000)).toBe(false)
    expect(avatarInFrame(f, p, 1200, new Vector3(1, 2, 3), 1000)).toBe(true)
    // A cell's middle is its gibson's middle: the field's cell 0 is gibsons 0 to 1.
    expect(p).toEqual({ x: 1.5, y: 2.5, z: 3.5 })
  })
})
