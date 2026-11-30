/**
 * usePlaneToggle: the plane on show and the one way to flip it, shared by the
 * view menu's button and the chip under the compass (hud/PlaneChip.tsx), so the
 * two never read or flip differently. The plane on show is yours at your head
 * and the view's in a view; flipping is the store's togglePlane (the P key).
 */
import type { Plane } from 'cyberspace-core'
import { useCyberspace } from '../store/useCyberspace'

/** 0 is D-SPACE, 1 is I-SPACE. */
export function planeOnShow(s: { atHead: () => boolean; plane: Plane; anchorPlane: Plane }): Plane {
  return s.atHead() ? s.plane : s.anchorPlane
}

export function togglePlaneNow(): void {
  useCyberspace.getState().togglePlane()
}

export function usePlaneToggle(): { plane: Plane; toggle: () => void } {
  const plane = useCyberspace(planeOnShow)
  return { plane, toggle: togglePlaneNow }
}
