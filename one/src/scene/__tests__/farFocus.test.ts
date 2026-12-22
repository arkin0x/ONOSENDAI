/**
 * farFocus.test.ts - when the blocks round a far focus are read (scene/
 * FarTerrain.tsx; owner, 2026-12-11: "I'm trying to view what's at block 101
 * and nothing is loading"): only at zooms blocks are drawn at, the avatar
 * you spectate, or VIEW away from your head where your own field does not
 * draw the chunk looked at; and a focus taken up only
 * once it has stayed in one chunk a moment, so fast panning reads nothing
 * on the way.
 */
import { describe, expect, it } from 'vitest'
import { FAR_SETTLE_MS, FocusSettle, farFocus, type FocusState } from '../FarTerrain'
import { MAX_SCALE } from '../TerrainLayer'

const FAR = { x: 0x7000000n, y: 0x2000000n, z: 0x3000000n }
const state = (o: Partial<FocusState> & { head?: boolean }): FocusState => ({ spectate: null, anchor: FAR, anchorPlane: 0, scaleExp: 2, atHead: () => o.head ?? false, ...o })
const none = (): boolean => false

describe('the far focus', () => {
  it('is the spectated avatar at a zoom blocks are drawn at; zoomed out, nothing is read or meshed', () => {
    expect(farFocus(state({ spectate: { pubkey: 'b' }, scaleExp: MAX_SCALE }), none)).toEqual({ id: 'b', position: FAR, plane: 0 })
    expect(farFocus(state({ spectate: { pubkey: 'b' }, scaleExp: MAX_SCALE + 1 }), none)).toBeNull()
    expect(farFocus(state({ spectate: { pubkey: 'b' }, scaleExp: 30 }), none)).toBeNull()
  })

  it('is VIEW away from your head at a zoom blocks are drawn at', () => {
    expect(farFocus(state({}), none)).toEqual({ id: 'view', position: FAR, plane: 0 })
    expect(farFocus(state({ scaleExp: MAX_SCALE }), none)).not.toBeNull()
    // Zoomed out past the blocks: nothing read.
    expect(farFocus(state({ scaleExp: MAX_SCALE + 1 }), none)).toBeNull()
    expect(farFocus(state({ scaleExp: 34 }), none)).toBeNull()
  })

  it('is nothing at your head, or where your own field draws the chunk looked at', () => {
    expect(farFocus(state({ head: true }), none)).toBeNull()
    expect(farFocus(state({}), () => true)).toBeNull()
  })
})

describe('settling on a focus', () => {
  const at = (dx: bigint) => ({ id: 'view', position: { ...FAR, x: FAR.x + dx }, plane: 0 })

  it('takes a focus up only once it has stayed in one chunk FAR_SETTLE_MS, then follows it inside that chunk', () => {
    const s = new FocusSettle()
    expect(s.take(at(0n), 0)).toBeNull()
    expect(s.take(at(3n), FAR_SETTLE_MS - 1)).toBeNull()
    expect(s.take(at(4n), FAR_SETTLE_MS)).toEqual(at(4n))
    expect(s.take(at(9n), FAR_SETTLE_MS + 10)).toEqual(at(9n))
  })

  it('panning fast across chunks keeps the last settled focus and reads none on the way', () => {
    const s = new FocusSettle()
    s.take(at(0n), 0)
    expect(s.take(at(0n), FAR_SETTLE_MS)).toEqual(at(0n))
    let t = FAR_SETTLE_MS
    for (let i = 1n; i <= 20n; i++) { t += 100; expect(s.take(at(i * 32n), t)).toEqual(at(0n)) }
    // It stops: that chunk is taken up after a settle.
    expect(s.take(at(20n * 32n), t + FAR_SETTLE_MS)).toEqual(at(20n * 32n))
  })

  it('lets go at once with no focus', () => {
    const s = new FocusSettle()
    s.take(at(0n), 0)
    s.take(at(0n), FAR_SETTLE_MS)
    expect(s.take(null, FAR_SETTLE_MS + 1)).toBeNull()
    expect(s.take(at(0n), FAR_SETTLE_MS + 2)).toBeNull()
  })
})
