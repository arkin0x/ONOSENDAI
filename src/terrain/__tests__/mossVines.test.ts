/**
 * mossVines.test.ts - a chunk's vines sent to the card: all of them with no eye known, only those in reach of the eye
 * otherwise, fewer the further off, and none past the fade.
 */
import { describe, expect, it } from 'vitest'
import type { InstancedBufferGeometry } from 'three'
import { vinesOf } from '../../lib/materials/craft/vines'
import { VINE_FLOATS } from '../../lib/materials/craft/vines'
import { chunkVines, VINE_FADE } from '../mossVines'

/** A wall's front faces looking along -z at z = 4: twenty across and three high. */
const wall = (): Float32Array => { const f: number[] = []; for (let y = 0; y < 3; y++) for (let x = 0; x < 20; x++) f.push(x + 0.5, y + 0.5, 4, 5, 1000 + 37 * x + 101 * y); return vinesOf(f) }
/** The field's own uniforms, as far as a vine reads them. */
const SHARED = { bg: { value: 0 }, shading: { value: 1 }, eyeLight: { value: 0 }, eyeReach: { value: 0 }, fogNear: { value: 0 }, fogFar: { value: 1 }, unit: { value: 1 } }
const sent = (v: ReturnType<typeof chunkVines>): number => (v.mesh.geometry as InstancedBufferGeometry).instanceCount

describe('a chunk\'s Mossweave vines', () => {
  it('draws every vine while the eye is not known', () => {
    const all = wall(), v = chunkVines(all, SHARED)
    expect(sent(v)).toBe(all.length / VINE_FLOATS)
    v.dispose()
  })
  it('makes do with what it is given: no vines, or a list cut short, never a throw', () => {
    const none = chunkVines(new Float32Array(0), SHARED)
    expect(sent(none)).toBe(0); none.cut([0, 0, 0]); expect(sent(none)).toBe(0); none.dispose()
    const all = wall(), short = chunkVines(all.subarray(0, VINE_FLOATS * 5 + 7), SHARED)
    expect(sent(short)).toBe(5); short.cut([0, 1, 3]); short.dispose()
  })
  it('draws fewer the further the eye, and none past the fade', () => {
    const all = wall(), v = chunkVines(all, SHARED), n = all.length / VINE_FLOATS
    v.cut([10, 1.5, 3]); const near = sent(v)
    v.cut([10, 1.5, -6]); const mid = sent(v)
    v.cut([10, 1.5, 4 - VINE_FADE[1] - 30]); const gone = sent(v)
    expect(near).toBeGreaterThan(n * 0.4); expect(near).toBeLessThan(n)
    expect(mid).toBeLessThan(near * 0.6); expect(mid).toBeGreaterThan(0)
    expect(gone).toBe(0)
    // Back beside it, they are all drawn again.
    v.cut([10, 1.5, 3]); expect(sent(v)).toBe(near)
    v.dispose()
  })
  it('keeps a face\'s first three from behind the wall and drops the rest', () => {
    const all = wall(), v = chunkVines(all, SHARED)
    let first = 0; for (let o = 0; o < all.length; o += VINE_FLOATS) if (all[o + 3] === 0 && Math.hypot(10 - all[o], 1.5 - all[o + 1], 9 - all[o + 2]) <= VINE_FADE[1] + 3) first++
    v.cut([10, 1.5, 9])
    expect(sent(v)).toBe(first)
    v.dispose()
  })
})
