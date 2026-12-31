/**
 * skullMarks.test.ts - which skulls are drawn (scene/SkullMarks.tsx placedSkulls): only in the plane looked at, none of
 * a muted player's, none past its day, and only within reach.
 */
import { describe, expect, it } from 'vitest'
import { SKULL_LIFT_GIBSONS, boneEdgePoints, placedSkulls } from '../SkullMarks'
import { SKULL_FADE_MS, type ChainSkull } from '../../lib/chainSkulls'
import { itemCentre, type ViewAxes } from '../../lib/space'

const T = 1_800_000_000_000
const axes: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as ViewAxes
const origin = { x: 1000n, y: 1000n, z: 1000n }
const s = (id: string, over: Partial<ChainSkull> = {}): ChainSkull => ({ spawnId: id, pubkey: 'a'.repeat(64), position: { x: 1003n, y: 1000n, z: 1000n }, plane: 0, at: T, why: 'step', ...over })

describe('placedSkulls', () => {
  it('draws one in reach, in the plane looked at, still within its day', () => {
    const out = placedSkulls({ a: s('a') }, origin, 0, 0, axes, 100, new Set(), T)
    expect(out).toHaveLength(1)
    expect(out[0].at[0]).toBeCloseTo(3)
    // Over its cell, clear of the cursor there.
    expect(out[0].at[1]).toBeCloseTo(SKULL_LIFT_GIBSONS)
    const zoomed = placedSkulls({ a: s('a') }, origin, 0, 2, axes, 100, new Set(), T)[0].at[1]
    expect(zoomed - itemCentre(s('a').position, origin, 2, axes)[1]).toBeCloseTo(SKULL_LIFT_GIBSONS / 4)
  })
  it('leaves out another plane, a muted player, a faded one and one past reach', () => {
    const skulls = {
      b: s('b', { plane: 1 }),
      c: s('c', { pubkey: 'c'.repeat(64) }),
      d: s('d', { at: T - SKULL_FADE_MS }),
      e: s('e', { position: { x: 9000n, y: 1000n, z: 1000n } }),
    }
    expect(placedSkulls(skulls, origin, 0, 0, axes, 100, new Set(['c'.repeat(64)]), T)).toEqual([])
  })
})

describe('the crossbones', () => {
  it('draw no line behind the face, so none shows through it as the skull fades', () => {
    const p = boneEdgePoints()
    expect(p.length).toBeGreaterThan(0)
    let behind = 0
    let beside = 0
    for (let i = 0; i < p.length; i += 6) {
      const x = (p[i] + p[i + 3]) / 2
      const y = (p[i + 1] + p[i + 4]) / 2
      // Well inside the face: the cranium and cheeks between the sockets and the jaw.
      if (Math.abs(x) < 0.2 && y > -0.25 && y < 0.3) behind++
      if (Math.abs(x) > 0.5) beside++
    }
    expect(behind).toBe(0)
    expect(beside).toBeGreaterThan(0)
  })
})
