/**
 * A vehicle's seat drawn over the world with the world's see-through things behind its deck (look/seatDepth.ts; owner,
 * 2027-01-01: "black sun shines thru track in first person"): the depth clear and every part in the see-through list,
 * after the world's see-through things; a solid part drawing as it did (no blending, one pass).
 */
import { describe, expect, it } from 'vitest'
import { BoxGeometry, Mesh, MeshBasicMaterial, NoBlending, NormalBlending } from 'three'
import { COCKPIT_ORDER } from '../cockpit'
import { SEAT_SEE_THROUGH_AFTER, seatDepthClear, seatPartOrder } from '../seatDepth'

describe('the seat drawn after the world\'s see-through things', () => {
  it('clears the depth in the see-through list, first in the seat\'s order', () => {
    const clear = seatDepthClear()
    const m = clear.material as MeshBasicMaterial
    expect(m.transparent).toBe(true)
    expect(m.colorWrite).toBe(false)
    expect(clear.renderOrder).toBe(COCKPIT_ORDER - 1)
  })
  it('moves a solid part into the see-through list unblended, after the clear; a see-through part after every solid one', () => {
    const order = seatPartOrder()
    const solidMat = new MeshBasicMaterial()
    const glassMat = new MeshBasicMaterial({ transparent: true, opacity: 0.4 })
    const a = new Mesh(new BoxGeometry(), solidMat), b = new Mesh(new BoxGeometry(), solidMat), g = new Mesh(new BoxGeometry(), glassMat)
    const ra = order(a, 0), rg = order(g, 1), rb = order(b, 2)
    expect(solidMat.transparent).toBe(true)
    expect(solidMat.blending).toBe(NoBlending)
    expect(solidMat.forceSinglePass).toBe(true)
    expect(glassMat.blending).toBe(NormalBlending)
    expect(ra).toBe(COCKPIT_ORDER)
    // A second mesh of the same, already moved, material is still a solid part.
    expect(rb).toBe(COCKPIT_ORDER + 2)
    expect(rg).toBe(COCKPIT_ORDER + SEAT_SEE_THROUGH_AFTER + 1)
    expect(Math.min(ra, rb)).toBeGreaterThan(seatDepthClear().renderOrder)
  })
})
