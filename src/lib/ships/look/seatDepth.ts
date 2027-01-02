/**
 * seatDepth.ts - a vehicle seen from its seat, drawn over the world with the world's see-through things kept behind its
 * deck (owner, 2027-01-01: "black sun shines thru track in first person"; UNDERTOW's round 3 fixed it for its own seat,
 * this is the same for every vehicle: the Cyber Hornet's hornet/hornetCockpit.ts, and the racers' as they come).
 *
 * A seat's parts are drawn from the eye after the world, over whatever is near the eye: the depth so far is forgotten
 * just before the first of them (a point that draws nothing). three draws every solid thing first and every see-through
 * thing after, whatever their order numbers, so a clear in the solid list came BEFORE the world's see-through things
 * (the black sun, the floating labels, a course's glass): they were then tested against a depth buffer with no track in
 * it and drew straight through the deck. So the clear goes in the see-through list (transparent, drawing nothing), after
 * the world's see-through things, and every part of the seat goes there after it: a solid part moved there draws as it
 * did, with no blending and one pass, and the see-through parts after all the solid ones.
 */

import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, NoBlending, type Material, type WebGLRenderer } from 'three'
import { COCKPIT_ORDER } from './cockpit'

/** How far after the seat's solid parts its see-through parts are ordered. */
export const SEAT_SEE_THROUGH_AFTER = 10000

/**
 * The depth cleared before the seat's first part, after the world's see-through things: one point that draws nothing,
 * first in the seat's order, in the see-through list. The depth mask is opened first, as look/cockpit.ts does.
 */
export function seatDepthClear(): Mesh {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3))
  const m = new MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false, transparent: true })
  const clear = new Mesh(g, m)
  clear.frustumCulled = false
  clear.renderOrder = COCKPIT_ORDER - 1
  clear.onBeforeRender = (renderer: WebGLRenderer) => { renderer.state.buffers.depth.setMask(true); renderer.clearDepth() }
  return clear
}

/**
 * Orders a seat's parts after the clear: `order(mesh, n)` gives the n-th part its place, a solid part's material moved
 * into the see-through list (once each) to draw exactly as it did, a see-through part after every solid one.
 */
export function seatPartOrder(): (m: Mesh, n: number) => number {
  const moved = new Set<Material>()
  return (m, n) => {
    const mat = m.material as Material | Material[] | undefined
    const solid = !!mat && !Array.isArray(mat) && !mat.transparent
    if (solid && !moved.has(mat as Material)) {
      const one = mat as Material
      moved.add(one)
      one.transparent = true
      one.blending = NoBlending
      one.forceSinglePass = true
      one.needsUpdate = true
    }
    const wasSolid = solid || (!!mat && !Array.isArray(mat) && moved.has(mat))
    return COCKPIT_ORDER + (wasSolid ? 0 : SEAT_SEE_THROUGH_AFTER) + n
  }
}
